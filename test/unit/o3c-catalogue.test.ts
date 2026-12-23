import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { createPreviewQueue } from '../../src/components/studio/preview-queue';
import { allDraftTemplates, matchDraftTemplates } from '../../src/components/studio/template-filters';
import { templateBatchSize } from '../../src/contracts/studio';

process.env.OWNVERO_CRM_DEV_PREVIEW = 'true';
delete process.env.DATABASE_URL;
const { db } = await import('../../src/server/db');
const { getBrand, createBrand } = await import('../../src/server/studio/brand');
const { previewBatch, templateHtml } = await import('../../src/server/studio/template-previews');
const { allTemplates, templateSummary, factoryIndustries, factoryUseCases } = await import('../../src/templates/email');
const catalogue = { items: allTemplates.map(templateSummary), industries: factoryIndustries, useCases: factoryUseCases };
after(async () => { await db.close(); });

test('O3C-26 batch transport keeps every compiled browser element, all text, responsive CSS and example values', async t => {
  const keys = allTemplates.slice(0, templateBatchSize).map(item => item.key);
  const response = await previewBatch(keys, new AbortController().signal);
  assert.deepEqual(response.items.map(item => item.key), keys);
  let previous = 0;
  let previousGzip = 0;
  for (const sample of response.items) {
    const html = await templateHtml(sample.key);
    const json = JSON.stringify({ html });
    previous += Buffer.byteLength(json);
    previousGzip += gzipSync(json).byteLength;
    const visible = (text: string) => text.replace(/<!--[\s\S]*?-->/g, '').replace(/\s+/g, ' ');
    assert.equal(visible(sample.html), visible(html));
    assert.match(sample.html, /@media only screen/);
    assert.doesNotMatch(sample.html, /<!--\[if|\[\[brand\.|\{\{contact\.|<script/i);
    assert.doesNotMatch(sample.subject + sample.preheader, /\[\[brand\.|\{\{contact\./);
  }
  const next = Buffer.byteLength(JSON.stringify(response));
  const nextGzip = gzipSync(JSON.stringify(response)).byteLength;
  t.diagnostic(`${keys.length} previews – separate JSON ${previous} bytes (${previousGzip} gzip), batched JSON ${next} bytes (${nextGzip} gzip)`);
  assert.ok(next < previous * .8);
  assert.ok(nextGzip < previousGzip * .8);
});

test('O3C-26 a batch rejects invalid keys and excess work, coalesces duplicates and isolates concurrently requested brands', async () => {
  const controller = new AbortController();
  const key = 'newsletter-digest';
  await assert.rejects(previewBatch([], controller.signal), { status: 400 });
  await assert.rejects(previewBatch(Array(templateBatchSize + 1).fill(key), controller.signal), { status: 400 });
  await assert.rejects(previewBatch([key, 'unknown-key'], controller.signal), { status: 404 });
  const first = await getBrand();
  const second = await createBrand('Alternate identity', null, db, { name: 'Alternate identity', primary: '#163125' });
  const [original, alternate] = await Promise.all([previewBatch([key, key], controller.signal), templateHtml(key, second.id)]);
  assert.equal(original.items.length, 1);
  assert.ok(original.items[0].subject.includes(first.name));
  assert.match(alternate, /Alternate identity/);
  assert.doesNotMatch(original.items[0].html, /Alternate identity/);
  assert.doesNotMatch(await templateHtml(key), /Alternate identity/);
  controller.abort();
  assert.deepEqual((await previewBatch([key], controller.signal)).items, []);
});

test('O3C-27 rapid scrolling, duplicates and reopening a cached preview cost no extra requests', async () => {
  const batches: string[][] = [];
  const queue = createPreviewQueue(async keys => {
    batches.push(keys);
    return { items: keys.map(key => ({ key, subject: key, preheader: '', html: '<p>Example</p>' })) };
  });
  queue.subscribe('passed-by', () => assert.fail('unmounted'))();
  const keys = allTemplates.slice(0, 32).map(item => item.key);
  const stop = queue.subscribe(keys[0], () => undefined);
  await Promise.all(keys.map(key => new Promise<void>(resolve => {
    const release = queue.subscribe(key, () => { release(); resolve(); });
  })));
  stop();
  assert.ok(batches.every(batch => batch.length <= templateBatchSize));
  assert.deepEqual(batches.flat(), keys);
  assert.equal(queue.read(keys[1]), undefined, 'old off-screen documents evicted');
  const last = keys.at(-1)!;
  assert.ok(queue.read(last), 'latest rows retained');
  const release = queue.subscribe(last, () => assert.fail('already cached'), true);
  release();
  assert.equal(batches.length, 4);
});

test('O3C-27 stale work aborts and a failed preview can be retried', async () => {
  let attempts = 0;
  const started = Promise.withResolvers<void>();
  let aborted = false;
  const queue = createPreviewQueue(async (keys, signal) => {
    attempts++;
    if (attempts === 1) {
      started.resolve();
      await new Promise<void>(resolve => signal.addEventListener('abort', () => { aborted = true; resolve(); }));
    } else if (attempts === 2) throw new Error('Temporary error');
    return { items: keys.map(key => ({ key, subject: '', preheader: '', html: 'ok' })) };
  });
  const stop = queue.subscribe('stale', () => assert.fail('stale response'), true);
  await started.promise;
  stop();
  assert.ok(aborted);
  await new Promise<void>(resolve => {
    const unsubscribe = queue.subscribe('current', () => {
      const state = queue.read('current');
      if (state && 'error' in state) queue.retry('current');
      else if (state && 'data' in state) { unsubscribe(); resolve(); }
    }, true);
  });
  assert.equal(attempts, 3);
  assert.equal(queue.read('stale'), undefined);
});

test('O3C-28 industry and campaign goal combine with favourites and category, and counts reflect the other filters', () => {
  const filters = { ...allDraftTemplates, useCase: 'event', industry: 'retail' };
  const matches = matchDraftTemplates(catalogue, filters, []);
  assert.equal(matches.templates.length, 3);
  assert.ok(matches.templates.every(item => item.industry === 'retail' && item.useCase === 'event' && item.marketing));
  assert.ok(matches.goals.every(option => option.value !== 'transactional'));
  const favourite = matches.templates[0];
  const narrowed = matchDraftTemplates(catalogue, { ...filters, category: 'Event', favouritesOnly: true }, [favourite.key, 'tx-receipt']);
  assert.deepEqual(narrowed.templates, [favourite]);
  assert.equal(narrowed.favouriteCount, 1);
  assert.deepEqual(narrowed.goals.find(option => option.value === 'event'), {
    value: 'event', label: 'Promote an event', description: '1 template', disabled: false,
  });
  const incompatible = narrowed.goals.find(option => option.value === 'offer');
  assert.ok(incompatible && 'disabled' in incompatible && incompatible.disabled);
});
