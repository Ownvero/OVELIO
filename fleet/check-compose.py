"""Exercise the real Compose renderer on two throwaway configurations, with no daemon changes."""
from pathlib import Path
import importlib.util
import json
import os
import subprocess
import tempfile

spec = importlib.util.spec_from_file_location('local', Path(__file__).with_name('local.py'))
fleet = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fleet)


def render(label, port, mail):
    state = fleet.main(['prepare', label, '--port', str(port), '--mail', str(mail), '--confirm', 'prepare:'+label])
    folder = fleet.ROOT / label
    data = subprocess.run(['docker', 'compose', '-p', state['project'], '--env-file', '.env',
                           '-f', 'compose.yaml', 'config', '--format', 'json'],
                          check=True, cwd=folder, capture_output=True, timeout=60,
                          env={k: os.environ[k] for k in ('HOME', 'PATH')})
    config = json.loads(data.stdout)
    services = config['services']
    assert config['name'] == state['project']
    assert services['app']['environment']['APP_ORIGIN'] == state['origin']
    bindings = {(p['host_ip'], int(p['published'])) for s in services.values() for p in s.get('ports', [])}
    assert bindings == {('127.0.0.1', port), ('127.0.0.1', mail)}
    secrets = {value for key, value in (line.split('=', 1) for line in (folder / '.env').read_text().splitlines())
               if value and key.endswith(('_PASSWORD', '_SECRET', '_KEY'))}
    names = {v['name'] for group in ('networks', 'volumes') for v in config[group].values()}
    assert len(secrets) >= 17 and names
    return secrets, names, set(services)


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('Assertions must be enabled.')
    os.umask(0o077)
    with tempfile.TemporaryDirectory() as tmp:
        fleet.ROOT = Path(tmp) / 'clients'
        a, b = render('north', 3410, 8410), render('south', 3411, 8411)
        assert a[0].isdisjoint(b[0]) and a[1].isdisjoint(b[1]) and a[2] == b[2]
        print(f'PASS. Two isolated temporary configs. Each declares {len(a[2])} services, '
              f'{len(a[1])} distinct networks and volumes and {len(a[0])} unique credentials. '
              'Only local app and Mailpit ports published. No services started.')
