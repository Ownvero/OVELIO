import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const evidence = (name: string) => readFileSync(`docs/release/evidence/v31/remediation/${name}.tsv`, 'utf8')
  .trimEnd().split('\n').slice(1).map(row => row.split('\t'));

test('C19 all Compose service images match reviewed indexes and both Linux platforms', () => {
  const pins = evidence('pins');
  const compose = readFileSync('compose.yaml', 'utf8');
  const images = Array.from(compose.matchAll(/^ *(?:image:|x-listmonk-image: &listmonk-image) (\S+)$/gm), match => match[1])
    .filter(image => !image.startsWith('ownvero-crm-local:') && !image.startsWith('*'));
  const derivative = readFileSync('Dockerfile.mautic', 'utf8');
  const mautic = images.findIndex(image => image.startsWith('ownvero-crm-mautic-local:'));
  assert.ok(mautic >= 0);
  assert.match(compose, /mautic-init:\s+<<: \*mautic\s+build:\s+context: \.\s+dockerfile: Dockerfile\.mautic/);
  const base = derivative.match(/^FROM (mautic\/mautic:\S+)$/m);
  assert.ok(base);
  images[mautic] = base[1];
  const digest = /^sha256:[a-f0-9]{64}$/;
  assert.equal(images.length, 7);
  assert.equal(pins.length, 2 * images.length);
  for (const image of images) {
    const rows = pins.filter(([, name, index]) => image === `${name}@${index}`);
    assert.deepEqual(rows.map(row => row[3]).sort(), ['amd64', 'arm64'], image);
    for (const [, , index, , manifest, config] of rows) {
      for (const value of [index, manifest, config]) assert.match(value, digest);
    }
  }
  assert.equal(new Set(pins.map(row => row[4])).size, pins.length);
  assert.equal(new Set(pins.map(row => row[5])).size, pins.length);
});

test('C19 deployed engine versions agree with reference tags, notices and licence evidence', () => {
  const refs = readFileSync('scripts/fetch-refs.sh', 'utf8');
  const notices = readFileSync('NOTICE.md', 'utf8');
  const licenses = evidence('licenses');
  for (const [service, image, , arch] of evidence('pins')) {
    if (arch !== 'amd64') continue;
    const version = image.split(':')[1].replace(/^v/, '').split('-')[0];
    assert.ok(notices.includes(`| ${version} |`), image);
    const published = licenses.find(row => row[0] === service && row[1] === image);
    assert.ok(published, image);
    if (['umami', 'mautic', 'listmonk'].includes(service)) {
      const tag = service === 'mautic' ? version : 'v' + version;
      assert.ok(refs.split('\n').some(line => line.startsWith(`fetch ${service} `) && line.endsWith(' ' + tag)), image);
      const name = service[0].toUpperCase() + service.slice(1);
      const license = readFileSync(`deploy/licenses/${name}.txt`);
      assert.equal(createHash('sha256').update(license).digest('hex'), published[4]);
    }
  }
});

test('C19 one local image supplies all Mautic roles with the reviewed Apache packages', () => {
  const compose = readFileSync('compose.yaml', 'utf8');
  const tag = compose.match(/x-mautic: &mautic\s+image: (ownvero-crm-mautic-local:\S+)\s+pull_policy: never/);
  assert.ok(tag);
  for (const role of ['mautic-init', 'mautic', 'mautic-worker', 'mautic-cron']) {
    assert.match(compose, new RegExp(`  ${role}:\\s+<<: \\*mautic`));
  }
  const install = readFileSync('distribution/install-local.sh', 'utf8');
  assert.ok(install.includes(`mautic_tag=${tag[1]}\n`));
  assert.match(install, /compose build mautic-init[\s\S]+compose up --no-build/);
  const lock = readFileSync('distribution/mautic/apache2.sha256', 'utf8').trim().split('\n');
  const expected = new Set<string>();
  const script = readFileSync('distribution/mautic/patch.sh', 'utf8');
  for (const arch of ['amd64', 'arm64']) {
    const rows = evidence('debian-availability').filter(row => row[0] === arch && row[1].startsWith('apache2'));
    assert.equal(rows.length, 4);
    for (const [, pkg, , , version, platform, hash] of rows) {
      assert.match(hash, /^[0-9a-f]{64}$/);
      assert.ok(script.includes(`version=${version}\n`));
      expected.add(`${hash}  ${pkg}_${version}_${platform}.deb`);
    }
  }
  assert.equal(expected.size, 7);
  assert.deepEqual(lock.sort(), [...expected].sort());
});
