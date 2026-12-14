import type { ImportMapping, User } from '../contracts';
import type { Sql } from './db';
import type { Job } from './jobs';
import { AppError } from './config';

export type ImportJob = Extract<Job, { kind: 'contact_import' }>;
export type ImportTurn = { id: string; runId: string | null; job?: ImportJob };
type Row = Record<string, string>;
type Duplicate = { outcome: 'skipped'; email: string; message: string };
export type Page = { rows: Row[]; malformed: Set<number>; duplicates: Map<number, Duplicate> };
const pageSize = 200;

// One parse per submission. Persist compact arrays rather than duplicating a
// potentially large header for every row. Duplicates refer to original lines.
export async function storePages(client: Sql, id: string, data: Page, mapping: ImportMapping) {
  const columns = Object.keys(mapping).filter(k => mapping[k] !== 'skip');
  const starts: number[] = [];
  const bodies: string[] = [];
  for (let at = 0; at < data.rows.length; at += pageSize) {
    const rows = data.rows.slice(at, at + pageSize).map((row, offset) => [
      data.malformed.has(at + offset), data.duplicates.get(at + offset)?.message ?? null,
      columns.map(key => row[key] ?? ''),
    ]);
    starts.push(at);
    bodies.push(JSON.stringify({ columns, rows }));
    if (starts.length === 20 || at + pageSize >= data.rows.length) {
      await client.query(`INSERT INTO contact_import_pages(import_id, first_index, body)
        SELECT $1, first_index, body FROM unnest($2::int[], $3::text[]) AS p(first_index, body)`, [id, starts, bodies]);
      starts.length = 0;
      bodies.length = 0;
    }
  }
}

export async function loadPage(client: Sql, turn: ImportTurn, cursor: number, mapping: ImportMapping) {
  const start = cursor - cursor % pageSize;
  const entry = (await client.query<{ body: string }>(
    `SELECT p.body FROM contact_import_pages p JOIN contact_imports i ON p.import_id=i.id
     WHERE p.import_id=$1 AND p.first_index=$2 AND i.run_id=$3`, [turn.id, start, turn.runId],
  )).rows[0];
  if (!entry) throw new AppError(409, 'The upload page is no longer available.');
  const stored: { columns: string[]; rows: [boolean, string | null, string[]][] } = JSON.parse(entry.body);
  const email = stored.columns.find(name => mapping[name] === 'email')!;
  const page: Page = { rows: [], malformed: new Set(), duplicates: new Map() };
  stored.rows.forEach(([bad, message, values], offset) => {
    const row = Object.fromEntries(stored.columns.map((key, j) => [key, values[j]]));
    page.rows.push(row);
    if (bad) page.malformed.add(offset);
    if (message) page.duplicates.set(offset, { email: row[email].trim().toLowerCase(), outcome: 'skipped', message });
  });
  return { ...page, start };
}

// Lock the claimed generation across remote dispatch or a checkpoint. Once
// another worker reclaims an expired job the displaced worker can do neither.
export async function holdsImportLease(client: Sql, turn: ImportTurn) {
  const job = turn.job;
  if (!job) return true;
  if (job.payload.importId !== turn.id || (job.payload.runId ?? null) !== turn.runId) return false;
  const held = await client.query(`SELECT 1 FROM jobs WHERE id=$1 AND lease_id=$2 AND generation=$3
    AND status='working' AND kind='contact_import' AND payload->>'importId'=$4 FOR SHARE`,
  [job.id, job.lease_id, job.generation, turn.id]);
  return held.rows.length === 1;
}

export async function importOperator(client: Sql, turn: ImportTurn) {
  return (await client.query<Pick<User, 'id' | 'role'>>(
    `SELECT u.id, u.role FROM users u JOIN contact_imports i ON i.started_by=u.id
     WHERE i.id=$1 AND i.run_id=$2 AND i.status IN ('running','queued') AND u.disabled_at IS NULL
       AND i.started_access_version=u.access_version
       AND (u.role='admin' OR (u.role='marketer' AND i.created_by=u.id)) FOR SHARE OF u`, [turn.id, turn.runId],
  )).rows[0];
}

export async function failImport(client: Sql, id: string, runId: string | null) {
  const changed = await client.query(
    `UPDATE contact_imports i SET status='failed', finished_at=now(), csv='',
       created=CASE WHEN dry_run THEN created ELSE greatest(created, (SELECT count(*) FROM contact_import_changes c
         WHERE c.import_id=i.id AND c.was_created AND c.applied_at IS NOT NULL)) END,
       updated=CASE WHEN dry_run THEN updated ELSE greatest(updated, (SELECT count(*) FROM contact_import_changes c
         WHERE c.import_id=i.id AND NOT c.was_created AND c.applied_at IS NOT NULL)) END
     WHERE i.id=$1 AND i.run_id IS NOT DISTINCT FROM $2 AND i.status IN ('queued','running') RETURNING id`,
    [id, runId],
  );
  if (changed.rows.length) {
    await client.query('DELETE FROM contact_import_pages WHERE import_id=$1', [id]);
    await client.query('UPDATE contact_imports SET processed=created+updated+errors+skipped WHERE id=$1', [id]);
  }
}
