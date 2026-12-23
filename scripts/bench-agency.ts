// Run against an empty disposable PostgreSQL cluster after scripts/migrate.ts. See docs/release/AGENCY.md.
import assert from 'node:assert/strict';
import { db, transaction } from '../src/server/db';
import { changeClient, clientBoard, portfolio } from '../src/server/agency';

const url = new URL(process.env.DATABASE_URL || '');
assert.equal(url.pathname, '/agency_bench');
assert.match(url.searchParams.get('host') ?? '', /^\/tmp\/ov-agency\.[a-zA-Z0-9]+$/);
assert.equal(process.env.OWNVERO_CRM_AGENCY_BENCH, 'synthetic');
const samples = new Map<string,number[]>();
const timings = (values: number[]) => {
  values.sort((a,b) => a-b);
  const at = (pct: number) => +values[Math.ceil(values.length*pct)-1].toFixed(1);
  return { n: values.length, p50: at(.5), p95: at(.95), max: at(1) };
};
async function time<T>(key: string, task: () => Promise<T>) {
  const then = performance.now();
  const result = await task();
  const data = samples.get(key) ?? [];
  data.push(performance.now()-then);
  samples.set(key,data);
  return result;
}

try {
  const { rows: [setup] } = await db.query(`SELECT current_database() AS name, version(),inet_server_addr() AS ip,
    (SELECT count(*) FROM schema_migrations) AS migrations, (SELECT count(*) FROM users) AS people`);
  assert.equal(setup.name,'agency_bench');
  assert.equal(setup.ip,null);
  assert.equal(Number(setup.people),1);
  const admin: string = (await db.query("SELECT id FROM users WHERE role='admin' AND email='owner@agency.example.test'")).rows[0].id;
  const user = await transaction(async sql => {
    assert.equal((await sql.query('SELECT 1 FROM agency_clients LIMIT 1')).rows.length,0);
    const people = (await sql.query<{ id: string }>(`INSERT INTO users(name,email,role,password_hash)
      SELECT 'Member '||n,'member-'||n||'@agency.example.test','marketer','invalid' FROM generate_series(1,25) n RETURNING id`)).rows;
    await sql.query(`INSERT INTO agency_clients(name,owner_id,stage,currency)
      SELECT 'Client '||lpad(n::text,3,'0'),$1,'Active','GBP' FROM generate_series(1,500) n`, [admin]);
    await sql.query(`INSERT INTO agency_members(client_id,user_id,access,hourly)
      SELECT id,($1::uuid[])[1+((row_number() OVER (ORDER BY name)-1)%25)],'contractor',60 FROM agency_clients`,
    [people.map(p => p.id)]);
    await sql.query(`INSERT INTO agency_tasks(client_id,assignee,project,title,kind,due,estimate)
      SELECT client_id,CASE WHEN n=1 THEN $1 ELSE user_id END,'Delivery','Task '||n,
      CASE WHEN n=1 THEN 'Campaign' ELSE 'Task' END,current_date+n-3,60 FROM agency_members CROSS JOIN generate_series(1,10) n`, [admin]);
    await sql.query(`INSERT INTO agency_time(task_id,user_id,minutes,hourly)
      SELECT id,assignee,15,60 FROM agency_tasks`);
    await sql.query(`INSERT INTO agency_costs(client_id,category,note,amount) SELECT id,'advertising','Campaign',100 FROM agency_clients`);
    await sql.query(`WITH invoices AS (INSERT INTO rev_invoices(number,currency,subtotal,total,amount_paid,status,created_by)
      SELECT 'INV-'||name,currency,1000,1200,1200,'paid',owner_id FROM agency_clients RETURNING id,number)
      INSERT INTO agency_invoices(client_id,invoice_id) SELECT c.id,i.id FROM agency_clients c JOIN invoices i ON i.number='INV-'||c.name`);
    return people[0].id;
  });
  await db.query('ANALYZE');
  const baseline = await portfolio(admin);
  assert.equal(baseline.clients.length,500);
  assert.equal(baseline.workload.length,26);
  assert.equal(baseline.clients.every(c => c.finances?.profit===750 && c.open===10 && c.overdue===2),true);
  const expected = new Set((await db.query('SELECT client_id FROM agency_members WHERE user_id=$1',[user])).rows.map(r => r.client_id));
  assert.equal(expected.size,20);
  const then = performance.now();
  const iterations = 20;
  const run = async (fn: (i: number) => Promise<void>) => { for (let i=0;i<iterations;i++) await fn(i); };
  await Promise.all([
    ...[1,2].map(() => run(async () => {
      const view = await time('ownerPortfolio', () => portfolio(admin));
      assert.equal(view.clients.length,500);
      assert.ok(view.clients.every(c => c.open===10 && c.finances?.profit===750));
    })),
    run(async () => {
      const view = await time('contractorPortfolio', () => portfolio(user));
      assert.equal(view.clients.length,20);
      assert.ok(view.clients.every(c => expected.has(c.id) && c.open===9 && c.finances===null));
    }),
    run(async i => {
      const board = await time('clientBoard', () => clientBoard(admin,baseline.clients[i].id));
      assert.equal(board.tasks.length,10);
    }),
    run(async i => {
      const result = await time('profileWrite', () => changeClient(admin,baseline.clients[i].id,{
        revision: 1, op: { kind: 'profile', stage: 'Active', health: 'Healthy', renewal: null, objective: 'Delivery', hourly: 60 },
      }));
      assert.equal(result.revision,2);
    }),
  ]);
  console.log(JSON.stringify({ scope: 'One synthetic agency database, no independently deployed client stacks or HTTP requests',
    server: setup.version, migrations: Number(setup.migrations), clients: 500, staff: 25, tasks: 5000, timeEntries: 5000,
    invoices: 500, expenses: 500, parallelLoops: 5, elapsedMs: +(performance.now()-then).toFixed(1),
    operationsMs: Object.fromEntries([...samples].map(([key,values]) => [key,timings(values)])) }, null, 2));
} finally {
  await db.close();
}
