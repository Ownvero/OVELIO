#!/usr/bin/env python3
"""Reconcile native Trivy reports, preserving multiplicity and missing scans. No network or scanner."""
import argparse, csv, hashlib, io, json, os, re, tempfile
from collections import Counter, defaultdict
from pathlib import Path

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--reports',type=Path,default=Path('/workspace/reports'))
parser.add_argument('--baseline',type=Path,default=Path('/workspace/OVELIO/docs/release/evidence/completion'))
parser.add_argument('--evidence',type=Path,default=Path('/workspace/runs'),help='assembled-ARCH.json sidecars and cache directory')
parser.add_argument('--out',type=Path,default=Path(__file__).resolve().parent)
args=parser.parse_args()
out=args.out
out.mkdir(parents=True,exist_ok=True)
cache=args.evidence/'.priority-cache'
cache.mkdir(parents=True,exist_ok=True)
def require(ok,msg):
    if not ok: raise ValueError(msg)
def sha(data): return hashlib.sha256(data).hexdigest()
def save(path,data):
    with tempfile.NamedTemporaryFile(dir=path.parent,delete=False) as t: t.write(data)
    os.replace(t.name,path)
def tsv(name,fields,rows):
    def line(row):
        s=io.StringIO()
        csv.writer(s,delimiter='\t',lineterminator='\n').writerow(row)
        text=s.getvalue()
        if text.endswith('\t\n'): text=text[:-1]+'""\n'
        return text.encode()
    header=line(fields.split())
    parts=[header]
    for row in rows:
        require(len(row)==len(fields.split()),name+' column count')
        r=line(row)
        if len(parts[-1])+len(r)>148000: parts.append(header)
        parts[-1]+=r
    keep=[]
    for n,part in enumerate(parts,1):
        require(len(part)<160000,'large output file')
        fn=name+(f'-part{n}' if len(parts)>1 else '')+'.tsv'
        keep.append(fn)
        save(out/fn,part)
    for old in [out/(name+'.tsv'),*out.glob(name+'-part[0-9]*.tsv')]:
        if old.exists() and old.name not in keep: old.unlink()
    return keep
levels=['CRITICAL','HIGH','MEDIUM','LOW','UNKNOWN']
priority=set(levels[:2])
base=args.baseline/'priority.tsv'
require(sha(base.read_bytes())=='2ab47cff18627666af62d2e972261715bcf698c540ab6bec9a4aad9768022e09','Historical priority ledger checksum mismatch')
original=list(csv.DictReader(base.open(),delimiter='\t'))
require(len(original)==1866,'Expected the 12 December 2026 ledger, 1,866 rows')
baseline=defaultdict(list)
for line,r in enumerate(original,2):
    baseline[r['image']].append(dict(r,line=line))
for arch in ['amd64','arm64']:
    require(Counter(r['rating'] for r in original if r['image'].endswith(arch))=={'CRITICAL':26,'HIGH':907},'Incorrect baseline severity totals')
totals=json.loads((args.baseline/'image-totals.json').read_text())['counts']
pins={}
for line in (args.baseline/'pins.tsv').read_text().splitlines():
    name,repo,index,arch,manifest=line.split()
    pins[name+'-'+arch]=(repo,manifest)
for line in (args.baseline/'app-pins.txt').read_text().splitlines():
    arch,manifest,*_=line.split()
    pins['ovelio-'+arch]=('ovelio',manifest)
require(set(pins)==set(baseline)==set(totals),'Unexpected baseline images')
version_text=(args.reports/'version.txt').read_text()
scanner=re.search(r'^Version:\s*(\S+)',version_text,re.M).group(1)
db_time=re.search(r'UpdatedAt:\s*([\d-]+ [\d:]+)',version_text).group(1)
require(scanner=='0.77.0' and db_time.startswith('2026-12-14'),'Check tool and DB date before using a different scan batch')
def group(kind,pkg,vid):
    if pkg=='linux-libc-dev': return 'HEADERS'
    if pkg=='zlib1g' and vid=='CVE-2023-45853': return 'MINIZIP'
    if kind=='gobinary':
        if pkg=='stdlib': return 'GO_RUNTIME'
        return 'GO_LIBRARY'
    if kind=='node-pkg': return 'NODE'
    if kind in ('composer','composer-vendor'): return 'PHP'
    if pkg.startswith('apache2'): return 'APACHE'
    if pkg in ('libxml2','libsqlite3-0','libaom3'): return 'PARSER'
    if pkg in ('libssl3','libssl3t64','libcrypto3','openssl','libcurl','curl','brotli-libs'): return 'TRANSPORT'
    return 'OS' if kind in ('alpine','ubuntu','debian') else 'DEPENDENCY'
def action(r):
    if not r: return 'VERIFY'
    if r['group']=='MINIZIP': return 'REVIEW_MINIZIP'
    if r['group']=='HEADERS': return 'REVIEW_HEADERS'
    if not r['fixed']: return 'SUPPLIER_REVIEW'
    return 'REBUILD' if r['group'] in ('GO_RUNTIME','GO_LIBRARY','NODE','PHP','DEPENDENCY') else 'PATCH_IMAGE'

def read_report(image,path):
    raw=path.read_bytes()
    digest=sha(raw)
    side=cache/('v4-'+digest+'.json')
    if side.exists(): return json.loads(side.read_text())
    j=json.loads(raw)
    m=j['Metadata']
    a=m['ImageConfig']
    result=dict(digest=digest,created=j['CreatedAt'],trivy=j['Trivy']['Version'],arch=a['architecture'],os=a['os'],
                kind=j['ArtifactType'],name=j['ArtifactName'],repo=m.get('RepoDigests',[]),config=m['ImageID'],
                distro=m['OS']['Family']+' '+m['OS']['Name'],diffids=m.get('DiffIDs',[]),
                entry=' '.join(a.get('config',{}).get('Entrypoint') or []),components=0,minizip_packages=[],
                counts=Counter(),findings=[])
    relevant={(r['ecosystem'],r['package'],r['id']) for r in baseline[image]}
    for i,section in enumerate(j['Results']):
        packages=section.get('Packages',[])
        result['components']+=len(packages)
        pkgs={x.get('Identifier',{}).get('UID'):x for x in packages if x.get('Identifier',{}).get('UID')}
        for p in packages:
            if re.search('mini[-_]?(zip|unz)',p['Name'],re.I): result['minizip_packages'].append(p['Name'])
        for n,v in enumerate(section.get('Vulnerabilities',[])):
            kind=section['Type']
            name=v['PkgName']
            vid=v['VulnerabilityID']
            rating=v['Severity']
            require(rating in levels,'Unknown severity')
            result['counts'][rating]+=1
            if rating not in priority and (kind,name,vid) not in relevant: continue
            ident=v.get('PkgIdentifier',{})
            p=pkgs.get(ident.get('UID'),{})
            filepath=v.get('PkgPath') or p.get('FilePath') or ''
            if kind in ('gobinary','composer','composer-vendor'): filepath=section['Target']
            if filepath: filepath='/'+filepath.lstrip('/')
            scope=filepath or (p.get('SrcName') or name)+' (OS package)'
            result['findings'].append(dict(ecosystem=kind,package=name,id=vid,rating=rating,installed=v['InstalledVersion'],
                  fixed=v.get('FixedVersion',''),status=v.get('Status',''),advisory=v.get('PrimaryURL',''),group=group(kind,name,vid),
                  source=p.get('SrcName',''),path=scope,uid=ident.get('UID',''),layer=v.get('Layer',{}).get('Digest',''),
                  purl=ident.get('PURL',''),position=f'{i}/{n}',severity_source=v.get('SeveritySource',''),
                  title=v.get('Title',''),feed=v.get('DataSource',{}).get('ID','')))
    require(result['components'] and result['counts'],'Report lacks full package inventory or findings')
    save(side,json.dumps(result,separators=(',',':')).encode())
    return result

def cdx_report(path,r):
    if not path.is_file(): return ('PENDING','','','')
    raw=path.read_bytes()
    digest=sha(raw)
    side=cache/('cdx2-'+digest+'.json')
    if side.exists(): d=json.loads(side.read_text())
    else:
        j=json.loads(raw)
        m=j['metadata']
        d=dict(format=j['bomFormat'],config=next((item['value'] for item in m['component'].get('properties',[]) if item['name']=='aquasecurity:trivy:ImageID'),None),
               version=m['tools']['components'][0]['version'],packages=len(j.get('components',[])),vulns=len(j.get('vulnerabilities',[])))
        save(side,json.dumps(d).encode())
    ok=d['format']=='CycloneDX' and d['version']==scanner and d['config']==r['config'] and d['vulns']>0
    return ('MATCH' if ok else 'VERIFY',digest,d['packages'],d['vulns'])

def signature(v): return (v['ecosystem'],v['package'],v['id'],v['installed'])
def reconcile(image,report):
    previous=baseline[image]
    by_key=defaultdict(list)
    if report:
        for f in report['findings']: by_key[signature(f)].append(f)
    matched={}
    for prior in previous:
        choices=by_key[signature(prior)]
        if choices:
            pick=min(choices,key=lambda f:(f['rating']!=prior['rating'],f['status']!=prior['status'],f['fixed']!=prior['upstream_fixed'],f['path'],f['position']))
            matched[prior['line']]=pick
            choices.remove(pick)
    for prior in previous:
        f=matched.get(prior['line'])
        state='PENDING' if report is None else 'NOT_REPORTED'
        if f:
            changes=[]
            for old,cur,label in [('rating','rating','RATING'),('status','status','STATUS'),('upstream_fixed','fixed','FIX'),('advisory','advisory','LINK')]:
                if prior[old]!=f[cur]: changes.append(label)
            state='+'.join(changes) if changes else 'REPEATED'
        yield prior,f,state
    for rows in by_key.values():
        for f in rows:
            if f['rating'] in priority: yield None,f,'NEW'

def get(image):
    name,arch=image.rsplit('-',1)
    repo,manifest=pins[image]
    paths=[args.reports/(image+'.json')]
    if name=='ovelio':
        paths+=[args.reports/('app-'+arch+'.json')]
    existing=[p for p in paths if p.exists() and p.stat().st_size]
    require(len(existing)<=1,'Ambiguous report filenames for '+image)
    path=existing[0] if existing else paths[0]
    if not existing: return None,'PENDING','',('PENDING','','','')
    try: r=read_report(image,path)
    except json.JSONDecodeError: return None,'INCOMPLETE','',('PENDING','','','')
    require(r['arch']==arch and r['os']=='linux' and r['trivy']==scanner and r['kind']=='container_image','Wrong image type, platform or scanner for '+image)
    require(r['created'][:10]>='2026-12-14','Stale report for '+image)
    if name!='ovelio':
        tag=repo.rsplit(':',1)[0]+'@'+manifest
        require(tag in r['repo'] and r['name']==tag,'Wrong digest in report '+image)
        verification='PIN_MATCH'
    else:
        manifest=''
        verification='CONFIG_PENDING'
        ev=args.evidence/('assembled-'+arch+'.json')
        if ev.exists():
            app=json.loads(ev.read_text())
            require(app['platform']['architecture']==arch and r['config']==app['applicationConfig'] and r['diffids']==app['diffIDs'],'Application rootfs or config mismatch')
            verification='CONFIG_MATCH'
            manifest=app['applicationManifest']
    try: cdx=cdx_report(path.with_suffix('.cdx.json'),r)
    except json.JSONDecodeError: cdx=('INCOMPLETE','','','')
    r['filename']=path.name
    return r,verification,manifest,cdx

evidence=[]; critical=[]; provenance=[]; groups=defaultdict(Counter); summary={}; all_reconciled=[]; components={}
for image in sorted(baseline):
    r,verified,manifest,cdx=get(image)
    if r: print(image,verified,r['counts'],'SBOM',cdx[0],flush=True)
    ledger=[]; seen=set()
    counts=Counter(); current=Counter(); status=Counter()
    for prior,f,state in reconcile(image,r):
        row=f or prior
        if prior: counts[state]+=1
        else: counts['NEW']+=1
        all_reconciled.append((image,prior,f,state))
        key=''
        if f:
            require(f['position'] not in seen,'Duplicate current finding index')
            seen.add(f['position'])
            component=(image,f['ecosystem'],f['package'],f['installed'],f['source'],f['path'],f['purl'],f['uid'],f['layer'])
            if component not in components:
                code=image+'-'+str(1+sum(k[0]==image for k in components))
                components[component]=code
                evidence.append((code,*component))
            key=components[component]
            if f['rating'] in priority:
                current[f['rating']]+=1
                status[f['status']]+=1
                g=groups[(image,f['group'])]
                g[f['rating']]+=1
                g['supplier_fix']+=bool(f['fixed'])
                if f['rating']=='CRITICAL': critical.append([image,f['id'],f['package'],f['installed'],f['fixed'],f['status'],f['path'],action(f),f['advisory'],f['title']])
        group_id=group(row['ecosystem'],row['package'],row['id'])
        ledger.append([image,prior['line'] if prior else '',state,row['id'],row['ecosystem'],row['package'],row['installed'],
                       prior['rating'] if prior else '',prior['upstream_fixed'] if prior else '',prior['status'] if prior else '',
                       f['rating'] if f else '',f['fixed'] if f else '',f['status'] if f else '',key,
                       f['position'] if f else '',f['feed'] if f else '',f['severity_source'] if f else '',
                       group_id,action(f),'OPEN',row['advisory']])
    if r: require(all(current[k]==r['counts'].get(k,0) for k in priority),'Priority mismatch')
    require(len(ledger)==len(baseline[image])+counts['NEW'],'Baseline loss')
    files=tsv('findings-'+image,'image original_line comparison advisory_id ecosystem package installed original_rating original_fix original_status current_rating current_fix current_status component report_index feed severity_source review_group next_action decision advisory',ledger)
    summary[image]=dict(scan=verified,sbom=cdx[0],baseline=totals[image],current=r['counts'] if r else None,reconciliation=counts,status=status,files=files)
    provenance.append([image,verified,pins[image][1],manifest,r['config'] if r else '',r['distro'] if r else '',r['entry'] if r else '',r['created'] if r else '',
                       scanner if r else '',db_time if r else '',r['filename'] if r else '',r['digest'] if r else '',r['components'] if r else '',
                       *cdx,*([r['counts'].get(k,0) for k in levels] if r else ['']*len(levels)),','.join(r['minizip_packages']) if r else ''])
require(sorted(p['line'] for _,p,_,_ in all_reconciled if p)==list(range(2,1868)),'Historical rows not covered exactly once')
tsv('reports','image scan_check previous_manifest current_manifest image_config distro entrypoint scan_utc scanner db_updated_utc native_file native_sha256 packages sbom_check sbom_sha256 sbom_components sbom_vulnerabilities critical high medium low unknown minizip_named_packages',provenance)
tsv('components','component image ecosystem package version source_package path_or_package purl trivy_uid layer_digest',evidence)
tsv('critical','image id package installed supplier_fix status path_or_package next_action advisory title',critical)
tsv('scope','image group critical high with_supplier_fix',[(img,g,c['CRITICAL'],c['HIGH'],c['supplier_fix']) for (img,g),c in sorted(groups.items())])
save(out/'summary.json',(json.dumps(dict(scanner=scanner,database_updated_utc=db_time,baseline_sha256=sha(base.read_bytes()),images=summary),indent=2,sort_keys=True)+'\n').encode())

def render():
    done=sum(bool(x['current']) for x in summary.values())
    sboms=sum(x['sbom']=='MATCH' for x in summary.values())
    now=[f for _,_,f,_ in all_reconciled if f and f['rating'] in priority]
    check=Counter(state for _,_,_,state in all_reconciled)
    fixed=sum(bool(f['fixed']) for f in now)
    md=['# Container findings · 14 December 2026','',
        '**Distribution remains blocked.** Every ledger decision stays open. Trivy '+scanner+' used the database updated '+db_time+' UTC. '+
        f'{done}/16 image reports are available and {sboms}/16 CycloneDX files match their Trivy version and image config. '+
        f'{len(now):,} current high or critical package matches span {len(set(f["id"] for f in now)):,} advisory IDs. '+
        f'The feeds list versions containing fixes for {fixed:,} matches and leave {len(now)-fixed:,} without a listed fix.','',
        'The historical ledger had 26 critical and 907 high matches per architecture. All 1,866 occurrences are retained. '+
        f'Of these, {check["REPEATED"]:,} repeat unchanged and {sum(n for k,n in check.items() if k not in ("REPEATED","NEW","PENDING","NOT_REPORTED")):,} changed in the feed. Current reports omit {check["NOT_REPORTED"]:,} historical matches. '+
        (f'Pending scans cover {check["PENDING"]:,} more. ' if check["PENDING"] else '')+
        f'{check["NEW"]:,} additional priority matches appear in the current reports. Missing or reclassified rows need review.','',
        '| Image | AMD64 critical / high | ARM64 critical / high | Scope and next check |','|---|---:|---:|---|']
    checks={
        'mautic':'Patch the Apache family together. Check PHP and XML handling, bundled Node packages, form submissions, suppression and queues.',
        'caddy':'Replace the edge image and verify TLS, routes, proxy headers and body limits.',
        'listmonk':'Require a patched Go build, including Echo. Repeat send, unsubscribe and duplicate prevention checks.',
        'postgres':'Verify the Go helper and distro packages. Retest both upgrade paths and logical restore.',
        'mariadb':'Check the helper, TLS stack and rsync. Repeat engine migrations and restore.',
        'mailpit':'Isolate the development inbox. Replace affected runtime and TLS packages and verify SMTP and MIME handling.',
        'umami':'Review each bundled cross-spawn copy separately. Rebuild and verify tracking, redirects and exports.',
        'ovelio':'Verify the rebuilt config and layers. Patch the runtime base and retest both architectures.'}
    def numbers(image):
        counts=summary[image]['current']
        return f'{counts.get("CRITICAL",0)} / {counts.get("HIGH",0)}' if counts else 'Pending'
    for item,scope in checks.items():
        md.append(f'| {item} | {numbers(item+"-amd64")} | {numbers(item+"-arm64")} | {scope} |')
    for arch in ('amd64','arm64'):
        selected=[x for k,x in summary.items() if k.endswith(arch) and x['current']]
        count=sum((Counter(x['current']) for x in selected),Counter())
        md.append(f'\n**{arch}** covers {len(selected)}/8 images with '+', '.join(f'{count[k]:,} {k.lower()}' for k in levels)+'.')
    md+=['','| Platform | Rating | Supplier fix listed | Affected | Fix deferred | Will not fix | Other |','|---|---|---:|---:|---:|---:|---:|']
    for arch in ('amd64','arm64'):
        for level in levels[:2]:
            statuses=Counter(f['status'] for image,_,f,_ in all_reconciled if image.endswith(arch) and f and f['rating']==level)
            names=('fixed','affected','fix_deferred','will_not_fix')
            counts=[statuses[n] for n in names]
            counts.append(sum(statuses.values())-sum(counts))
            md.append(f'| {arch} | {level.lower()} | '+' | '.join(map(str,counts))+' |')
    md+=['','## Evidence for review','']
    duplicate_rows=sum((n-1) for n in Counter((r['image'],signature(r)) for r in original).values())
    md.append(f'- The historical identity fields repeat on {duplicate_rows} additional rows. The ledger counts each occurrence separately, including multiple Node package locations.')
    changes=defaultdict(list)
    for image,p,f,state in all_reconciled:
        if f and p and f['rating']!=p['rating']:
            changes[(f['id'],f['package'],p['rating'],f['rating'])].append(image)
    for (vid,pkg,before,after),images in sorted(changes.items()):
        md.append(f'- {vid} for `{pkg}` changed from {before} to {after} in '+', '.join(images)+'.')
    deltas=defaultdict(set)
    for image,p,f,state in all_reconciled:
        if state in ('PENDING','REPEATED','RATING'): continue
        row=p or f
        deltas[(state,row['id'],row['package'])].add(image)
    for (state,vid,pkg),images in sorted(deltas.items()):
        md.append(f'- {vid} for `{pkg}` in '+', '.join(sorted(images))+' — '+{'FIX':'the listed fix versions changed','NEW':'a new priority match','NOT_REPORTED':'absent from the current report, with no inference of remediation'}.get(state,state)+'.')
    go=defaultdict(set)
    headers=defaultdict(Counter)
    for image,_,f,_ in all_reconciled:
        if not f or f['rating'] not in priority: continue
        if f['group']=='GO_RUNTIME': go[(image.split('-')[0],f['path'],f['installed'])].add(image.split('-')[-1])
        if f['group']=='HEADERS': headers[(image,f['installed'],f['source'])][f['rating']]+=1
    for (name,path,version),arches in sorted(go.items()):
        md.append(f'- {name} carries Go {version} in `{path}` on '+', '.join(sorted(arches))+'.')
    if go:
        md.append('- CVE-2025-68121 concerns Go TLS. Check whether each affected executable uses the relevant TLS functions, including any user-switching helper. Require a vendor rebuild and test the resulting binary.')
    split=defaultdict(list)
    for (image,version,source),count in sorted(headers.items()):
        split[(version,source,count['CRITICAL'],count['HIGH'])].append(image)
    for (version,source,c,h),images in split.items():
        md.append('- '+', '.join(images)+f' each have {c} critical and {h} high matches on `linux-libc-dev` {version} from source `{source}`. This package supplies userspace build headers. Verify dependent builds and assess the host kernel separately.')
    if headers:
        tar_counts=Counter((image,f['path']) for image,_,f,_ in all_reconciled if f and image.startswith('mautic-') and f['package']=='tar' and f['installed']=='7.5.22' and f['rating']=='HIGH')
        if len(tar_counts)>=2 and set(tar_counts.values())=={22}:
            md.append('- Mautic carries tar 7.5.22 under both the system npm directory and the web application. Review both copies. Each contributes 22 high matches per scanned architecture.')
        md.append('- Mautic ships simple-git, argv-parser and cross-spawn under `/var/www/html/node_modules`. Check production entry points and remove unused tools from the vendor build. Apache CVE-2026-137827 maps to four packages sharing one source. Verify the patched HTTP server and enabled modules.')
    umami_versions=sorted({f['installed'] for image,_,f,_ in all_reconciled if f and image.startswith('umami-') and f['package']=='cross-spawn' and f['id']=='CVE-2026-137199'})
    if umami_versions:
        md.append('- Umami bundles separate cross-spawn versions '+', '.join(umami_versions)+' in the application. Trivy also identifies tar and undici under the pnpm distribution. Check package-manager tools separately from application code.')
    md+=['- [Debian distinguishes MiniZip](https://security-tracker.debian.org/tracker/CVE-2023-45853) from its Bookworm zlib build. Keep CVE-2023-45853 open for independent component review. Check other zlib advisories separately. Never transfer evidence between images.']
    for arch in ('amd64','arm64'):
        side=out/('minizip-'+arch+'.json')
        if not side.exists(): continue
        report=json.loads(side.read_text())
        row=next(p for p in provenance if p[0]=='ovelio-'+arch)
        state='matches the current report' if row[3] and row[3]==report['manifest'] else 'needs a matching current scan'
        md.append(f'- The [OVELIO {arch} archive inventory]({side.name}) {state}. It records {len(report["minizip_hits"])} MiniZip name matches and checks {report["dpkg_lists"]} package lists. Static or renamed copies remain unverified.')
    md+=['','## How to reproduce and read the ledger','',
         'For each available OVELIO tar, run `python3 minizip.py ARCH --delivery DELIVERY --evidence EVIDENCE` with its assembled image sidecar. The check verifies the archive, descriptors and compressed layer identities. It follows whiteouts, checks package lists, and verifies library hashes and ownership without executing image code.','',
         'Run `python3 refresh.py --reports REPORTS --baseline BASELINE --evidence EVIDENCE` with the native reports and matching CycloneDX files, the 12 December completion directory and the directory with the assembled image sidecars. The script reads local evidence only. It checks platform, scanner version and upstream platform digest. Application checks use the image config and ordered uncompressed layer IDs. The database time comes from the batch version file.','',
         'Each `findings-*.tsv` row identifies its original line in `priority.tsv` and the current zero-based `Results/Vulnerabilities` index pair. Pairing uses image, architecture, ecosystem, advisory, package and installed version. Duplicate occurrences prefer matching severity, fix and status, then path and index. The earlier ledger lacked path identifiers. Version changes therefore yield separate prior and current rows.','',
         'Use [reports.tsv](reports.tsv) for report hashes and counts, [critical.tsv](critical.tsv) for current critical advisories, [components.tsv](components.tsv) for package sources, layers and paths, and [scope.tsv](scope.tsv) for review groups. Trivy’s `fixed` status means the feed lists a fix. Verify the supplier build, replace the affected image, repeat its functional checks and rescan the released digest. Require vendor evidence and independent approval for any exception.','']
    save(out/'README.md','\n'.join(md).encode())
render()
