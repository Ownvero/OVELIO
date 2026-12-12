import type { User } from '@/contracts';
import { AppError } from '../config';
import type { Sql } from '../db';

type Operator = Pick<User, 'id' | 'role'>;
type RecordType = 'contact' | 'company';

export async function checkOperator(client: Sql, actor: Operator) {
  const result = await client.query(
    `SELECT 1 FROM users WHERE id = $1 AND disabled_at IS NULL AND role = $2 AND role IN ('admin','marketer') FOR SHARE`,
    [actor.id, actor.role],
  );
  if (!result.rows.length) throw new AppError(403, 'You no longer have permission to edit these records.');
}

// Lock absent owner slots too. A rep cannot take another rep's record just by
// assigning it to themselves immediately before a protected operation.
async function lockOwner(client: Sql, object: RecordType, id: number) {
  await client.query('SELECT pg_advisory_xact_lock(64337004, hashtext($1))', [object + ':' + id]);
  return (await client.query<{ owner_id: string }>(
    'SELECT owner_id FROM record_owners WHERE object = $1 AND record_id = $2 FOR SHARE', [object, id],
  )).rows[0]?.owner_id ?? null;
}

export async function ownsContact(client: Sql, actor: Operator, contactId: number) {
  const owner = await lockOwner(client, 'contact', contactId);
  return actor.role === 'admin' || !owner || owner === actor.id;
}

export async function lockEditableRecords(client: Sql, actor: Operator, object: RecordType, ids: number[]) {
  await checkOperator(client, actor);
  const owners = new Map<number, string | null>();
  for (const id of [...new Set(ids)].sort((a, b) => a - b)) {
    const owner = await lockOwner(client, object, id);
    if (owner && owner !== actor.id && actor.role !== 'admin') throw new AppError(403, 'Select only records you own or unassigned records.');
    owners.set(id, owner);
  }
  return owners;
}
