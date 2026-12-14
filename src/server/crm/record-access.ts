import type { User } from '@/contracts';
import { AppError } from '../config';
import { atomic, type Sql } from '../db';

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
export async function lockOwner(client: Sql, object: RecordType, id: number) {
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

export type EditScope = {
  contacts?: number[];
  contactId?: number | null;
  companyId?: number | null;
  dealId?: string | null;
  tasks?: string[];
};

export async function lockEditScope(client: Sql, actor: Operator, scope: EditScope) {
  const contacts = scope.contacts ?? (scope.contactId ? [scope.contactId] : []);
  await lockEditableRecords(client, actor, 'contact', contacts);
  if (scope.companyId) await lockEditableRecords(client, actor, 'company', [scope.companyId]);
  if (scope.dealId) {
    const deal = (await client.query<{ owner_id: string | null }>('SELECT owner_id FROM deals WHERE id=$1 FOR UPDATE', [scope.dealId])).rows[0];
    if (!deal) throw new AppError(404, 'That deal was not found.');
    if (actor.role !== 'admin' && deal.owner_id && deal.owner_id !== actor.id) {
      throw new AppError(403, 'You can only change deals you own or unassigned deals.');
    }
  }
  if (scope.tasks?.length) {
    const ids = [...new Set(scope.tasks)];
    const rows = await client.query<{ assignee_id: string | null }>(
      'SELECT assignee_id FROM tasks WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE', [ids]);
    if (rows.rows.length !== ids.length) throw new AppError(404, 'That task was not found.');
    if (actor.role !== 'admin' && rows.rows.some(row => row.assignee_id && row.assignee_id !== actor.id)) {
      throw new AppError(403, 'You can only change tasks assigned to you or unassigned tasks.');
    }
  }
}

// Both nested record services and their audit, event and job writes share the
// transaction that holds the owner and user locks, on PostgreSQL and PGlite.
export function editRecords<T>(actor: Operator, scope: EditScope, work: () => Promise<T>) {
  return atomic(async client => {
    await lockEditScope(client, actor, scope);
    return work();
  });
}

// Check before fetching private details. Delivery services must retain their
// own durable reservation and perform a final check before handing off.
export function assertCanEdit(actor: Operator, scope: EditScope) {
  return atomic(client => lockEditScope(client, actor, scope));
}

export async function canStillEdit(actor: Operator, scope: EditScope) {
  try {
    await assertCanEdit(actor, scope);
    return true;
  } catch (error) {
    if (error instanceof AppError && (error.status === 403 || error.status === 404)) return false;
    throw error;
  }
}
