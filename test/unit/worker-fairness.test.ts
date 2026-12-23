import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { db } from '../../src/server/db';
import { claimJob, enqueue, finishJob, renewLease } from '../../src/server/jobs';

process.env.OWNVERO_CRM_EMBEDDED_DB = 'true';
delete process.env.DATABASE_URL;
delete process.env.OWNVERO_CRM_DEV_PREVIEW;
delete process.env.VERCEL;
beforeEach(async () => { await db.query('DELETE FROM jobs'); });
after(() => db.close());

test('C28-01 imports have independent capacity and all due classes advance behind reconciliation', async () => {
  await db.query(`INSERT INTO jobs (kind, dedupe_key, payload, run_at)
    SELECT 'contact_sync', 'bulk:'||n, jsonb_build_object('contactId', n), now() - interval '1 hour'
    FROM generate_series(1,1000) n`);
  await enqueue('contact_import', '1', { importId: '1' });
  await enqueue('suppress', '1', { contactId: 1, reason: 'complaint' });
  await enqueue('segment_sync', '1', { segmentId: 1, page: 1 });
  await enqueue('campaign_refresh', '1', { campaignId: 1, runId: '1' });
  await enqueue('platform', '1', { handler: 'test', data: null });
  const bulk = await claimJob('import');
  assert.equal(bulk?.kind, 'contact_import');
  assert.equal(await claimJob('import'), undefined);
  const seen = new Set();
  for (let slot = 0; slot < 8; slot++) {
    const job = await claimJob(slot);
    assert.ok(job);
    seen.add(job.kind);
    await finishJob(job);
  }
  assert.deepEqual(seen, new Set(['suppress','contact_sync','segment_sync','campaign_refresh','platform']));
});

test('C28-02 a stale worker cannot renew or finish a reclaimed job, and future work stays queued', async () => {
  await enqueue('contact_sync', '1', { contactId: 1 });
  const job = await claimJob(0);
  assert.ok(job);
  assert.equal(await renewLease(job), true);
  await db.query("UPDATE jobs SET locked_at = now() - interval '11 minutes'");
  const next = await claimJob(0);
  assert.ok(next);
  assert.notEqual(next.lease_id, job.lease_id);
  assert.equal(await renewLease(job), false);
  await finishJob(job);
  assert.equal(await renewLease(next), true);
  await finishJob(next, new Error('retry'));
  assert.equal(await claimJob(0), undefined);
  await enqueue('contact_import', '1', { importId: '1' });
  assert.equal(await claimJob(0), undefined);
});

test('C28-03 both import lanes prefer their own oldest work, steal idle capacity and preserve the general queue', async () => {
  await db.query(`INSERT INTO jobs (kind,dedupe_key,payload,run_at)
      SELECT 'contact_import','batch:'||n, jsonb_build_object('importId',n::text,'lane','bulk'), now() - interval '1 hour'
      FROM generate_series(1,1000) n`);
  await enqueue('contact_import', 'small', { importId: 'short', lane: 'interactive' });
  await enqueue('suppress', '3', { contactId: 3, reason: 'manual' });
  const first = await claimJob('interactive');
  assert.ok(first?.kind === 'contact_import');
  assert.equal(first.payload.importId, 'short');
  const bulk = await claimJob('bulk');
  assert.ok(bulk?.kind === 'contact_import');
  assert.equal(bulk.payload.importId, '1');
  const stolen = await claimJob('interactive');
  assert.ok(stolen?.kind === 'contact_import');
  assert.equal(stolen.payload.importId, '2');
  assert.equal((await claimJob(0))?.kind, 'suppress');
});
