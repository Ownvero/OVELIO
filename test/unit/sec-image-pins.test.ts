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
    .filter(image => !image.startsWith('ovelio-local:') && !image.startsWith('*'));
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
