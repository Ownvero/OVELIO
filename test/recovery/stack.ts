// C17 / C29. Test-only probes for a disposable, loopback-bound Compose installation.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

type Credentials = { email: string; password: string };
export type Login = Credentials & { id: string };
export type Marker = { id: string; name: string };
export type Deployment = {
  images: Record<string, string>;
  volumes: string[];
  networks: string[];
  clusters: string[];
  mauticRoles: string;
  categoryReferences: number;
};

const running = ['app', 'gateway', 'worker', 'smtp-policy', 'mailpit', 'mautic', 'mautic-cron', 'mautic-worker',
  'listmonk', 'umami', 'mautic-db', 'listmonk-db', 'ownvero-crm-db', 'umami-db'];
const initializers = ['mautic-init', 'listmonk-init', 'umami-init', 'migrate'];
const stores = ['ownvero-crm-data', 'mautic-data', 'mautic-config', 'mautic-media', 'mautic-files', 'mautic-images',
  'listmonk-data', 'listmonk-access', 'listmonk-uploads', 'umami-data', 'caddy-data', 'caddy-config', 'mailpit-data'];

type Environment = Record<string, string | undefined>;
type Fixture = Environment & Record<'APP_ORIGIN' | 'OWNVERO_CRM_PORT' | 'MAILPIT_PORT' | 'OWNVERO_CRM_ADMIN_EMAIL' | 'OWNVERO_CRM_ADMIN_PASSWORD', string>;

export function checkLocal(values: Environment): asserts values is Fixture {
  assert.ok(values.APP_ORIGIN && values.MAILPIT_PORT && values.OWNVERO_CRM_ADMIN_PASSWORD, 'Missing local fixture settings');
  assert.ok(['http://localhost:3100', 'http://127.0.0.1:3101'].includes(values.APP_ORIGIN), 'Unexpected fixture origin');
  assert.equal(values.OWNVERO_CRM_BIND, '127.0.0.1');
  assert.equal(new URL(values.APP_ORIGIN).port, values.OWNVERO_CRM_PORT);
  assert.ok(['8025', '8026'].includes(values.MAILPIT_PORT));
  assert.equal(values.OWNVERO_CRM_ADMIN_EMAIL, 'admin@ownvero-crm.test');
  assert.ok(values.SMTP_RELAY_HOST === 'mailpit' && values.SMTP_RELAY_PORT === '1025' &&
    values.SMTP_RELAY_TLS === 'local' && !values.SMTP_RELAY_USERNAME && !values.SMTP_RELAY_PASSWORD, 'Require local Mailpit');
}

export function distinctSecrets(first: Environment, second: Environment) {
  for (const name of ['OWNVERO_CRM_ADMIN_PASSWORD', 'CONTACT_HMAC_KEY', 'SUPPRESSION_WEBHOOK_SECRET', 'MAILBOX_ENCRYPTION_KEY',
    'UMAMI_APP_SECRET', 'UMAMI_2FA_KEY', 'OWNVERO_CRM_DB_PASSWORD', 'LISTMONK_DB_PASSWORD', 'MAUTIC_DB_PASSWORD',
    'MAUTIC_DB_ROOT_PASSWORD', 'UMAMI_DB_PASSWORD', 'LISTMONK_ADMIN_PASSWORD', 'MAUTIC_PASSWORD', 'UMAMI_PASSWORD',
    'SMTP_MAUTIC_PASSWORD', 'SMTP_LISTMONK_PASSWORD', 'SMTP_OWNVERO_CRM_PASSWORD']) {
    // Never include either secret as an assertion argument.
    assert.ok(first[name] && second[name] && first[name] !== second[name], 'Missing or shared fixture secret for ' + name);
  }
}

export function distinctStorage(a: Deployment, b: Deployment) {
  for (const field of ['volumes', 'networks', 'clusters'] as const) {
    assert.ok(a[field].length && b[field].length && a[field].every(id => !b[field].includes(id)), 'Shared ' + field);
  }
}

export function migrationLedger(directory: string) {
  const migrations = join(directory, 'migrations');
  return readdirSync(migrations).filter(file => /^\d+_\w+\.sql$/.test(file)).sort().map(file =>
    file + '|' + createHash('sha256').update(readFileSync(join(migrations, file))).digest('hex'));
}

// Restrict inspect output to non-secret fields even if Docker returns malformed output.
const inspectFields = [
  'index .Config.Labels "com.docker.compose.project"', 'index .Config.Labels "com.docker.compose.service"',
  '.State.Status', '.State.ExitCode', 'if .State.Health}}{{.State.Health.Status}}{{end', '.Image',
  'json .Mounts', 'json .NetworkSettings.Networks', 'json .HostConfig.PortBindings',
].map(field => '{{' + field + '}}').join('|');

export function checkContainers(lines: string[], appPort: string, mailPort: string) {
  const images: Deployment['images'] = {};
  const volumes = new Set<string>();
  const networks = new Set<string>();
  let project = '';
  for (const line of lines) {
    const [name, service, status, exit, health, image, mounts, members, bindings] = line.split('|');
    project ||= name;
    assert.ok(project && name === project && !Object.hasOwn(images, service), 'Missing, duplicate or unrelated service');
    assert.match(image, /^sha256:[0-9a-f]{64}$/);
    images[service] = image;
    if (initializers.includes(service)) {
      assert.deepEqual([status, exit], ['exited', '0'], service + ' did not complete');
    } else {
      assert.deepEqual([status, health], ['running', 'healthy'], service + ' is not healthy');
      for (const network of Object.keys(JSON.parse(members))) {
        assert.ok(network.startsWith(project + '_'), 'Network outside project');
        networks.add(network);
      }
    }
    for (const mount of JSON.parse(mounts) as { Type: string; Name: string; RW: boolean }[]) {
      if (mount.Type === 'volume') volumes.add(mount.Name);
      else assert.ok(mount.Type === 'bind' && !mount.RW, 'Unreviewed shared mount on ' + service);
    }
    const ports = JSON.parse(bindings) ?? {};
    if (service === 'gateway' || service === 'mailpit') {
      const gateway = service === 'gateway';
      assert.deepEqual(ports, { [gateway ? '80/tcp' : '8025/tcp']: [{ HostIp: '127.0.0.1', HostPort: gateway ? appPort : mailPort }] });
    } else assert.deepEqual(ports, {}, 'Unexpected host port on ' + service);
  }
  assert.deepEqual(Object.keys(images).sort(), [...running, ...initializers].sort());
  for (const service of ['worker', 'smtp-policy', 'migrate', 'umami-init']) assert.equal(images[service], images.app);
  for (const service of ['mautic-init', 'mautic-cron', 'mautic-worker']) assert.equal(images[service], images.mautic);
  for (const store of stores) assert.ok(volumes.has(project + '_' + store), 'Missing private volume ' + store);
  assert.equal(networks.size, 7);
  return { images, volumes: [...volumes].sort(), networks: [...networks].sort() };
}

function docker(...args: string[]) {
  return execFileSync('docker', args, { encoding: 'utf8', timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

export function installation(file: string, project?: string) {
  const parsed = parseEnv(readFileSync(file, 'utf8'));
  checkLocal(parsed);
  const env = parsed;
  const origin = env.APP_ORIGIN;
  const compose = (...args: string[]) => docker('compose', '--env-file', file, ...(project ? ['-p', project] : []), ...args);
  const pg = (database: string, query: string) => compose('exec', '-T', database.replaceAll('_', '-') + '-db', 'psql',
    '-XqAt', '-v', 'ON_ERROR_STOP=1', '-U', database, '-d', database, '-c', query);
  const sql = (query: string) => pg('ownvero_crm', query);

  async function inspect(commit: string, directory: string): Promise<Deployment> {
    assert.match(commit, /^[a-f0-9]{40}$/);
    const response = await fetch(origin + '/api/health', { redirect: 'error', signal: AbortSignal.timeout(15000) });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'ready', commit, mode: 'deployment', storage: 'postgresql' });
    const ids = compose('ps', '--all', '--quiet').split(/\s+/);
    assert.ok(ids.length && ids.every(id => /^[0-9a-f]{12,64}$/.test(id)));
    const lines = docker('inspect', '--format', inspectFields, ...ids).split('\n');
    const state = checkContainers(lines, env.OWNVERO_CRM_PORT, env.MAILPIT_PORT);
    const images = [...new Set(Object.values(state.images))];
    const arch = docker('image', 'inspect', '--format', '{{.Architecture}}', ...images).split('\n');
    const host = process.arch === 'x64' ? 'amd64' : process.arch;
    assert.ok(['amd64', 'arm64'].includes(host) && arch.length === images.length && arch.every(item => item === host));
    compose('exec', '-T', 'smtp-policy', 'sh', '-ec',
      'test "$SMTP_RELAY_HOST:$SMTP_RELAY_PORT:$SMTP_RELAY_TLS" = mailpit:1025:local && test -z "$SMTP_RELAY_USERNAME$SMTP_RELAY_PASSWORD"');
    const ledger = migrationLedger(directory);
    assert.ok(ledger.length >= 75);
    assert.deepEqual(sql('SELECT name,sha256 FROM schema_migrations ORDER BY name COLLATE "C"').split('\n'), ledger);
    const clusters = ['ownvero_crm', 'listmonk', 'umami'].map(database => {
      const result = pg(database, "SELECT current_database(),current_setting('server_version_num'),system_identifier FROM pg_control_system()");
      const [db, version, id] = result.split('|');
      assert.equal(db, database);
      assert.match(version, /^17\d{4}$/);
      assert.match(id, /^\d+$/);
      return id;
    });
    assert.equal(new Set(clusters).size, 3);
    const mysql = (query: string) => compose('exec', '-T', 'mautic-db', 'sh', '-ec',
      'export MYSQL_PWD="$MARIADB_ROOT_PASSWORD"; exec mariadb -u root "$MARIADB_DATABASE" -sNe "$1"', 'verify', query);
    const maria = mysql('SELECT DATABASE(),VERSION(),COUNT(*) FROM leads');
    assert.match(maria, /^mautic\t11\.8\.\d+[^\t]*\t\d+$/);
    // Fresh deployment uses the empty table prefix. Both migrations changed in 7.2.4.
    const roles = mysql("SELECT id,is_admin,SHA2(COALESCE(readable_permissions,''),256) FROM roles ORDER BY id");
    assert.ok(roles.split('\n').some(row => row.split('\t')[1] === '1'), 'Missing Mautic administrator role');
    const mauticRoles = createHash('sha256').update(roles).digest('hex');
    const categoryReferences = Number(mysql("SELECT COUNT(*) FROM information_schema.KEY_COLUMN_USAGE " +
      "WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='point_insights' AND COLUMN_NAME='category_id' " +
      "AND REFERENCED_TABLE_NAME='categories' AND REFERENCED_COLUMN_NAME='id'"));
    assert.equal(mysql('SELECT COUNT(*) FROM point_insights pi LEFT JOIN categories c ON c.id=pi.category_id ' +
      'WHERE pi.category_id IS NOT NULL AND c.id IS NULL'), '0', 'Orphaned Mautic points category');
    if (!categoryReferences) console.warn('Review the missing Mautic point_insights category reference.');
    console.log('Healthy ' + host + ' deployment ' + commit + ', ' + ledger.length + ' migration checksums, four databases, private ports and Mailpit.');
    return { ...state, clusters, mauticRoles, categoryReferences };
  }

  // No cookies or credential-bearing response bodies in assertion failures.
  async function signIn(account: Credentials, expected: 200 | 401) {
    assert.ok(account.email.endsWith('.test') && account.password);
    const result = await fetch(origin + '/api/auth/login', {
      method: 'POST', headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ email: account.email, password: account.password }), redirect: 'error',
    });
    assert.equal(result.status, expected);
    const cookie = result.headers.getSetCookie().find(item => item.startsWith('ownvero_crm_session='))?.split(';')[0];
    if (expected === 401) {
      assert.ok(!cookie);
      return '';
    }
    assert.ok(cookie);
    return cookie;
  }

  async function consoleRequest(cookie: string, path: string, expected: number, input?: object) {
    const response = await fetch(origin + '/api/console/' + path, {
      headers: { origin, cookie, 'content-type': 'application/json' }, redirect: 'error',
      method: input ? 'POST' : 'GET', body: input ? JSON.stringify(input) : undefined,
    });
    assert.equal(response.status, expected, 'Unexpected response for ' + path.split('/')[0]);
    return response;
  }

  async function writeMarker(cookie: string): Promise<Marker> {
    const name = 'Recovery ' + randomUUID();
    const result = await consoleRequest(cookie, 'sales/deals', 201, { name, amount: 23 });
    const deal = await result.json() as Marker;
    assert.equal(deal.name, name);
    assert.match(deal.id, /^[0-9a-f-]{36}$/);
    return { id: deal.id, name };
  }

  async function readMarker(cookie: string, marker: Marker, present: boolean) {
    assert.match(marker.id, /^[0-9a-f-]{36}$/);
    assert.equal(sql("SELECT count(*) FROM deals WHERE id='" + marker.id + "'"), present ? '1' : '0');
    const data = await consoleRequest(cookie, 'sales/deals/' + marker.id, present ? 200 : 404);
    if (present) assert.equal((await data.json()).deal.name, marker.name);
  }

  function media(token: string, create: boolean) {
    assert.match(token, /^[a-f0-9]{32}$/);
    for (const service of ['mautic', 'listmonk']) {
      const mautic = service === 'mautic';
      const folders = mautic ? ['/var/www/html/docroot/media/files', '/var/www/html/docroot/media/images'] : ['/listmonk/uploads'];
      compose('exec', '-T', '-u', mautic ? 'www-data' : '1000', service, 'sh', '-ec',
        'for dir in "$@"; do file="$dir/c17-proof.txt"; ' +
        (create ? 'test ! -e "$file"; printf "%s" "$0" > "$file"; ' : '') +
        'test "$(cat "$file")" = "$0"; test "$(stat -c %u "$file")" = "$(id -u)"; done', token, ...folders);
    }
  }

  return { env, inspect, sql, signIn, consoleRequest, media, writeMarker, readMarker };
}
