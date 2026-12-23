import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { checkContainers, checkLocal, distinctSecrets, distinctStorage, migrationLedger } from '../recovery/stack';

const localhost = {
  APP_ORIGIN: 'http://localhost:3100', OWNVERO_CRM_PORT: '3100', MAILPIT_PORT: '8025', OWNVERO_CRM_BIND: '127.0.0.1',
  OWNVERO_CRM_ADMIN_EMAIL: 'admin@ownvero-crm.test', OWNVERO_CRM_ADMIN_PASSWORD: 'synthetic-test-only',
  SMTP_RELAY_HOST: 'mailpit', SMTP_RELAY_PORT: '1025', SMTP_RELAY_TLS: 'local',
};

test('rehearsal rejects public origins, remote relays and missing or reused secrets without printing their values', () => {
  checkLocal(localhost);
  for (const changed of [
    { OWNVERO_CRM_BIND: '0.0.0.0' }, { APP_ORIGIN: 'https://example.test' }, { SMTP_RELAY_HOST: 'example.test' },
    { SMTP_RELAY_PASSWORD: 'unexpected' }, { SMTP_RELAY_PORT: '25' }, { MAILPIT_PORT: '3100' },
  ]) assert.throws(() => checkLocal({ ...localhost, ...changed }));
  assert.throws(() => distinctSecrets(localhost, localhost), error => {
    assert.match(String(error), /OWNVERO_CRM_ADMIN_PASSWORD/);
    assert.doesNotMatch(String(error), /synthetic-test-only/);
    return true;
  });
  assert.throws(() => distinctSecrets(localhost, { ...localhost, OWNVERO_CRM_ADMIN_PASSWORD: 'another' }), /CONTACT_HMAC_KEY/);
});

function inventory(project: string) {
  const init = ['mautic-init', 'listmonk-init', 'migrate', 'umami-init'];
  const services = ['app', 'worker', 'gateway', 'mautic', 'mautic-cron', 'mautic-worker', 'listmonk', 'umami', 'mailpit',
    'smtp-policy', 'mautic-db', 'listmonk-db', 'umami-db', 'ownvero-crm-db', ...init];
  const names = ['ownvero-crm-data', 'mautic-data', 'mautic-config', 'mautic-media', 'mautic-files', 'mautic-images',
    'listmonk-data', 'listmonk-access', 'listmonk-uploads', 'umami-data', 'caddy-data', 'caddy-config', 'mailpit-data'];
  const volumes = names.map(key => ({ Type: 'volume', Name: project + '_' + key, RW: true }));
  const networks = Object.fromEntries(['appdata', 'mauticdata', 'listmonkdata', 'umamidata', 'outbound', 'edge', 'integration']
    .map(key => [project + '_' + key, {}]));
  return services.map(service => {
    const gateway = service === 'gateway';
    const ports = gateway || service === 'mailpit' ? {
      [gateway ? '80/tcp' : '8025/tcp']: [{ HostIp: '127.0.0.1', HostPort: gateway ? '3100' : '8025' }],
    } : null;
    return [project, service, init.includes(service) ? 'exited|0|' : 'running|0|healthy', 'sha256:' + 'a'.repeat(64),
      JSON.stringify(service === 'app' ? volumes : []), JSON.stringify(networks), JSON.stringify(ports)].join('|');
  });
}

test('rehearsal checks every service, initializer, private mount and host binding', () => {
  const lines = inventory('first');
  const check = (rows: string[]) => checkContainers(rows, '3100', '8025');
  assert.equal(Object.keys(check(lines).images).length, 18);
  assert.throws(() => check(lines.slice(1)));
  assert.throws(() => check([...lines, lines[0]]));
  for (const [from, to] of [
    ['|healthy|', '|starting|'], ['|exited|0|', '|exited|1|'], ['127.0.0.1', '0.0.0.0'],
    ['first_mautic-images', 'other_mautic-images'], ['first_appdata', 'global'], ['"volume"', '"bind"'],
  ]) assert.throws(() => check(lines.map(line => line.replace(from, to))));
});

test('rehearsal rejects reused storage even when the Compose project name changes', () => {
  const instance = (name: string) => ({ ...checkContainers(inventory(name), '3100', '8025'),
    clusters: [name], mauticRoles: '', categoryReferences: 1 });
  const first = instance('first');
  const second = instance('second');
  distinctStorage(first, second);
  for (const key of ['volumes', 'networks', 'clusters'] as const) {
    assert.throws(() => distinctStorage(first, { ...second, [key]: [...second[key], first[key][0]] }), /Shared/);
  }
});

test('rehearsal computes the sorted applied migration ledger from each checkout', () => {
  const ledger = migrationLedger('.');
  assert.ok(ledger.length >= 75);
  assert.equal(ledger[0], '001_core.sql|' + createHash('sha256').update(readFileSync('migrations/001_core.sql')).digest('hex'));
});
