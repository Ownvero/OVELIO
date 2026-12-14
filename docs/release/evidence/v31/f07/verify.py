"""Check that independent source and destination receipts describe the same payload."""
from hashlib import sha256
import json
from pathlib import Path
import sys

directory = Path(sys.argv[1])
source, destination = (json.loads((directory / f'{phase}.json').read_text()) for phase in ('source', 'destination'))
assert source['phase'] == 'source' and destination['phase'] == 'destination'
assert source['ok'] and destination['ok']
assert source['operatorHash'] != destination['operatorHash']
for key in ('srcTree', 'migrationTree', 'migrations', 'node', 'snapshotSha256'):
    assert source[key] == destination[key], key
payload = (directory / 'portable.json').read_bytes()
assert sha256(payload).hexdigest() == source['snapshotSha256']
assert len(payload) == source['bytes']
assert len(json.loads(payload)['assets']) == 7
assert sum(destination['manifestCounts'].values()) == 14
print('F07 passed across two databases with distinct operators and matching portable JSON SHA-256', source['snapshotSha256'])
