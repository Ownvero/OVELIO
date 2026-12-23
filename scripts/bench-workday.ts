// PERF-02. Only an ephemeral preview, never an operator's database.
// Run with node --import tsx scripts/bench-workday.ts on each revision.
import { performance } from 'node:perf_hooks';

delete process.env.DATABASE_URL;
process.env.OWNVERO_CRM_DEV_PREVIEW = 'true';
process.env.OWNVERO_CRM_PREVIEW_DB = 'embedded';
const { db, usesEmbeddedDatabase } = await import('../src/server/db');
if (!usesEmbeddedDatabase()) throw new Error('This benchmark requires the embedded preview.');
const { myWork } = await import('../src/server/crm/my-work');
const user = { id: '00000000-0000-4000-8000-000000000001', name: 'Developer Test' };

async function measure(addedDeals: number) {
  const times = [];
  for (let i = 0; i < 18; i++) {
    const start = performance.now();
    const data = await myWork(user);
    if (data.kpis.openDeals < addedDeals) throw new Error('Incomplete fixture');
    if (i >= 3) times.push(Math.round((performance.now() - start) * 100) / 100);
  }
  const sorted = [...times].sort((a, b) => a - b);
  return { addedDeals, medianMs: sorted[7], samplesMs: times };
}

try {
  const { pipeline } = await myWork(user);
  if (!pipeline) throw new Error('Missing preview pipeline');
  const sample = await measure(0);
  await db.query(`INSERT INTO deals (owner_id, pipeline_id, stage_id, name, created_at, amount, currency, expected_close_date)
    SELECT $1, $2, $3, 'Benchmark ' || n, now() - (n % 25) * interval '1 day', n, 'GBP', CURRENT_DATE + (n % 14) - 3
    FROM generate_series(1, 2000) n`, [user.id, pipeline.id, pipeline.stages[0].stageId]);
  await db.query(`INSERT INTO tasks (deal_id, title, assignee_id)
    SELECT id, 'Benchmark follow-up', owner_id FROM deals WHERE name LIKE 'Benchmark %' AND mod(amount, 2) = 0`);
  await db.query(`INSERT INTO activities (deal_id, type, occurred_at)
    SELECT id, 'call', created_at + n * interval '2 hours' FROM deals CROSS JOIN generate_series(1, 3) n
    WHERE name LIKE 'Benchmark %'`);
  for (const name of ['deals', 'activities', 'tasks']) await db.query('ANALYZE ' + name);
  console.log(JSON.stringify([sample, await measure(2000)]));
} finally {
  await db.close();
}
