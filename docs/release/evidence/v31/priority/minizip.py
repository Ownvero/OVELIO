#!/usr/bin/env python3
"""Read-only, offline MiniZip inventory of assembled OVELIO OCI archives. Python 3.11+."""
import argparse, base64, gzip, hashlib, json, os, posixpath, re, tarfile, tempfile
from pathlib import Path

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('arch',choices=('amd64','arm64'))
parser.add_argument('--delivery',type=Path,default=Path('/workspace/delivery'))
parser.add_argument('--evidence',type=Path,default=Path('/workspace/runs'))
parser.add_argument('--out',type=Path,default=Path(__file__).resolve().parent)
parser.add_argument('--prepare',action='store_true',help='Cache available layer evidence before assembly. Produces no final assessment.')
args=parser.parse_args()
arch=args.arch
work=args.evidence/'image-cache'
cache=args.evidence/'.priority-cache'
cache.mkdir(parents=True,exist_ok=True)
name_pattern=re.compile(r'mini[-_]?(?:zip|unz)',re.I)
binary_pattern=re.compile(rb'mini[-_]?(?:zip|unz)',re.I)
dpkg='var/lib/dpkg/'
def verify(condition,message):
    if not condition: raise ValueError(message)
def save(path,obj):
    with tempfile.NamedTemporaryFile(dir=path.parent,delete=False) as t:
        t.write((json.dumps(obj,indent=2,sort_keys=True)+'\n').encode())
    os.replace(t.name,path)
def sha(stream): return 'sha256:'+hashlib.file_digest(stream,'sha256').hexdigest()
class Reader:
    def __init__(self,stream):
        self.stream=stream
        self.digest=hashlib.sha256()
    def read(self,n):
        b=self.stream.read(n)
        self.digest.update(b)
        return b
def layer(stream,desc,diffid):
    digest=desc['digest']
    verify(re.fullmatch(r'sha256:[a-f0-9]{64}',digest),'Invalid layer digest')
    verify(sha(stream)==digest,'Layer digest mismatch')
    stream.seek(0)
    target=cache/('layer-v1-'+digest[7:]+'.json')
    if target.is_file():
        evidence=json.loads(target.read_text())
        verify(evidence['digest']==digest and evidence['diff_id']==diffid,'Cache metadata mismatch')
        return evidence
    records={}
    removes=[]
    n=0
    with gzip.GzipFile(fileobj=stream,mode='rb') as g:
        raw=Reader(g)
        with tarfile.open(fileobj=raw,mode='r|',bufsize=131072) as tf:
            while (member:=tf.next()) is not None:
                n+=1
                name=posixpath.normpath(member.name).lstrip('/')
                verify(name!='..' and not name.startswith('../'),'Unexpected OCI layer path')
                d,b=posixpath.split(name)
                verify(b!='.wh..wh..opq','Opaque whiteout requires manual inspection')
                if b.startswith('.wh.'):
                    removes.append(posixpath.join(d,b[4:]))
                elif (name=='lib' or b.startswith('libz.so') or name==dpkg+'status' or
                      (name.startswith(dpkg+'info/') and (name.endswith('.list') or b.startswith('zlib1g:'))) or
                      name_pattern.search(name) or name_pattern.search(member.linkname)):
                    data=b''
                    if member.isfile():
                        verify(member.size<16*1024**2,'Large match requires manual inspection')
                        data=tf.extractfile(member).read()
                    records[name]=[member.linkname,base64.b64encode(data).decode()]
                # Release completed entries promptly on large Node dependency layers.
                tf.members.clear()
        while raw.read(1048576): pass
        verify('sha256:'+raw.digest.hexdigest()==diffid,'Uncompressed layer hash mismatch')
    evidence=dict(digest=digest,diff_id=diffid,entries=n,removes=removes,records=records)
    save(target,evidence)
    print('Checked',n,'tar records',digest,flush=True)
    return evidence
if args.prepare:
    base=work/(arch+'.base.json')
    if base.exists():
        j=json.loads(base.read_text())
        for desc,diffid in zip(j['manifest']['layers'],j['config']['rootfs']['diff_ids'],strict=True):
            file=work/'blobs'/desc['digest'][7:]
            if file.exists():
                with file.open('rb') as f: layer(f,desc,diffid)
    for name in ['whiteouts','deps-'+arch,'app']:
        item=work/(name+'.json')
        if item.exists():
            details=json.loads(item.read_text())
            with (work/details['name']).open('rb') as f:
                layer(f,details['descriptor'],details['diffID'])
    raise SystemExit(0)
side=json.loads((args.evidence/('assembled-'+arch+'.json')).read_text())
archive=args.delivery/side['artifact']
with archive.open('rb') as f: verify(sha(f)==side['sha256'],'Archive SHA-256 mismatch')
fs={}; counts=[]; removed=[]
with tarfile.open(archive,mode='r:') as tar:
    def blob(desc):
        verify(re.fullmatch(r'sha256:[a-f0-9]{64}',desc['digest']),'Invalid OCI digest')
        member=tar.getmember('blobs/sha256/'+desc['digest'][7:])
        verify(member.isfile() and member.size==desc['size'],'Invalid OCI blob')
        return tar.extractfile(member)
    def load(desc):
        with blob(desc) as f:
            data=f.read()
        verify('sha256:'+hashlib.sha256(data).hexdigest()==desc['digest'],'Descriptor mismatch')
        return json.loads(data)
    md,=json.load(tar.extractfile('index.json'))['manifests']
    verify(md['digest']==side['applicationManifest'] and md['platform']['architecture']==arch,'Wrong manifest or platform')
    manifest=load(md)
    config=load(manifest['config'])
    verify(manifest['config']['digest']==side['applicationConfig'] and config['architecture']==arch and config['os']=='linux','Wrong config')
    verify(config['config']['Labels']['org.opencontainers.image.revision']==side['revision'],'Wrong revision')
    for desc,diffid in zip(manifest['layers'],config['rootfs']['diff_ids'],strict=True):
        with blob(desc) as f: evidence=layer(f,desc,diffid)
        counts.append(evidence['entries'])
        for path in evidence['removes']:
            removed.append(path)
            fs={p:r for p,r in fs.items() if p!=path and not p.startswith(path+'/')}
        fs.update({p:(link,base64.b64decode(data)) for p,(link,data) in evidence['records'].items()})
verify(fs['lib'][0]=='usr/lib','Expected Debian merged /usr')
status=fs[dpkg+'status'][1]
records=status.split(b'\n\n')
package,=[r for r in records if r.startswith(b'Package: zlib1g\n')]
pkg=dict(line.decode().split(': ',1) for line in package.splitlines() if b': ' in line and not line.startswith(b' '))
verify(pkg['Status']=='install ok installed' and pkg['Architecture']==arch,'Wrong package state')
lists={p:v[1] for p,v in fs.items() if p.startswith(dpkg+'info/') and p.endswith('.list')}
hits=set()
for p,(link,_) in fs.items():
    if name_pattern.search(p) or name_pattern.search(link): hits.add(p)
for p,b in lists.items():
    if binary_pattern.search(b): hits.add(p)
for line in status.splitlines():
    if line.startswith((b'Package: ',b'Source: ')) and binary_pattern.search(line): hits.add(line.decode())
owner=dpkg+'info/zlib1g:'+arch
libraries=[]
for p,(link,data) in sorted(fs.items()):
    if not posixpath.basename(p).startswith('libz.so'): continue
    k=p.removeprefix('usr').encode()
    verify([p2 for p2,v in lists.items() if k in v.splitlines()]==[owner+'.list'],'Unexpected library ownership')
    row={'path':'/'+p,'owner':'/'+owner+'.list'}
    if link: row['link']=link
    else:
        verify(hashlib.md5(data,usedforsecurity=False).hexdigest().encode()+b'  '+k[1:] in fs[owner+'.md5sums'][1].splitlines(),'Package file metadata mismatch')
        row.update(bytes=len(data),sha256=hashlib.sha256(data).hexdigest(),matches_dpkg_md5=True)
    libraries.append(row)
verify(any(r.get('sha256') for r in libraries),'Missing library')
result=dict(architecture=arch,archive=archive.name,archive_sha256=side['sha256'],revision=side['revision'],manifest=md['digest'],
            image_config=manifest['config']['digest'],node_base=side['nodeManifest'],package=pkg['Package'],source=pkg['Source'],
            version=pkg['Version'],dpkg_lists=len(lists),libraries=libraries,entries_per_layer=counts,whiteouts=len(removed),
            minizip_hits=sorted(hits),decision='OPEN',scope='Final path and link names, dpkg names, sources, file lists and zlib1g library ownership. Embedded or renamed copies require separate review.')
save(args.out/('minizip-'+arch+'.json'),result)
print(json.dumps(result,indent=2))
