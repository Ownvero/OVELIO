# OVELIO application images · CVE-2023-45853 · 12 December 2026

**Package review supports non-applicability to the shipped Debian zlib1g binaries.** [Debian’s tracker](https://security-tracker.debian.org/tracker/CVE-2023-45853) flags the Bookworm zlib source version and explains that it does not build the affected `contrib/minizip` component. Debian tracks the separate `minizip` source independently. Keep both critical scanner rows and require independent sign-off. This inventory cannot exclude embedded or renamed copies in unrelated binaries. It covers neither Mautic nor any other image.

Both Linux OCI archives identify runtime revision `c0de032a07d4b2e20b16d18c93f6b7f2c2331d5b`. Each contained six layers and eight final-layer whiteouts. Both report Debian 12 Bookworm and installed package `zlib1g` from source `zlib`, version `1:1.2.13.dfsg-1`. No MiniZip package, file-list entry, final pathname or link target matched on either platform.

| Platform | OCI manifest SHA-256 | Library in the final filesystem | Bytes | Library SHA-256 |
|---|---|---|---:|---|
| amd64 | `01538a383effd6151d6fbd1ec1e0ddb6fb0c44f135b3645080eb3e652b6fc920` | `/usr/lib/x86_64-linux-gnu/libz.so.1.2.13` | 121280 | `7e2a72b4c4b38c61e6962de6e3f4a5e9ae692e732c68deead10a7ce2135a7f68` |
| arm64 | `10726a3a3d7e3db0b79be411347525f756c727b9a265f9b5983f1c36588f3443` | `/usr/lib/aarch64-linux-gnu/libz.so.1.2.13` | 133520 | `ffb1ab496e6eced03ab679075f9f2c415c7728a145cc7f63d614497102d73822` |

Each library and its adjacent `libz.so.1 → libz.so.1.2.13` link map uniquely to `zlib1g:<arch>.list` among 88 dpkg file lists after resolving `/lib → usr/lib`. The library matches the package’s MD5 record on both platforms. MD5 establishes consistency with bundled metadata only. The package copyright survives under `/usr/share/doc/zlib1g/`. Both changelogs listed by dpkg are absent.

<details>
<summary>Repeat the file and owner checks from the archive directory with Python 3.11+</summary>

The check reads tar members in manifest order and applies whiteouts to lower layers in memory. It executes no image code. Use only the two identified application archives.

```sh
grep 'ovelio-linux-.*\.oci\.tar$' SHA256SUMS | sha256sum -c -
python3 - <<'PY'
import glob, hashlib, json, posixpath as pp, re, tarfile
for path in sorted(glob.glob('ovelio-linux-*.oci.tar')):
    fs = {}
    with tarfile.open(path) as image:
        def blob(d):
            return image.extractfile('blobs/' + d['digest'].replace(':','/'))
        desc, = json.load(image.extractfile('index.json'))['manifests']
        print(path, desc['digest'])
        arch = desc['platform']['architecture']
        for layer in json.load(blob(desc))['layers']:
            new = {}
            with tarfile.open(fileobj=blob(layer), mode='r|gz', bufsize=131072) as t:
                for m in t:
                    p = pp.normpath(m.name).lstrip('/')
                    d, b = pp.split(p)
                    assert b != '.wh..wh..opq'  # no opaque directories in these tars
                    if b.startswith('.wh.'):
                        q = pp.join(d,b[4:])
                        fs = {k:v for k,v in fs.items() if k != q and not k.startswith(q+'/')}
                        continue
                    keep = p.startswith('var/lib/dpkg/') or '/libz.so' in p
                    data = t.extractfile(m).read() if m.isfile() and keep else b''
                    new[p] = (m.linkname,data)
            fs.update(new)
    assert fs['lib'][0] == 'usr/lib'
    assert not any(re.search('mini[-_]?(zip|unz)',p+' '+v[0],re.I) for p,v in fs.items())
    status = fs['var/lib/dpkg/status'][1]
    assert not re.search(rb'^(Package|Source): .*mini[-_]?zip',status,re.M|re.I)
    print(next(s[:255] for s in status.split(b'\n\n') if s.startswith(b'Package: zlib1g\n')))
    owner = 'var/lib/dpkg/info/zlib1g:' + arch
    lists = {p:v[1] for p,v in fs.items() if p.startswith('var/lib/dpkg/info/') and p.endswith('.list')}
    assert not any(re.search(rb'mini[-_]?zip',s,re.I) for s in lists.values())
    for p, (link,data) in fs.items():
        if pp.basename(p).startswith('libz.so'):
            key = p.removeprefix('usr').encode()
            assert [k for k,v in lists.items() if key in v.splitlines()] == [owner+'.list']
            if data:
                assert hashlib.md5(data).hexdigest().encode()+b'  '+key[1:] in fs[owner+'.md5sums'][1].splitlines()
            print(len(lists),p,link or (len(data),hashlib.sha256(data).hexdigest()))
PY
```

</details>
