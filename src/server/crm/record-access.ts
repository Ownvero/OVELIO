import type { User } from '@/contracts';
import { AppError } from '../config';
import { atomic, db, type Sql } from '../db';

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

type RecordColumns = Partial<Record<'ownerId' | 'contactId' | 'companyId' | 'dealId' | 'taskId', string>>;

/** All arguments are SQL column expressions or binding placeholders supplied by server code. */
export function recordVisible(viewer: string, columns: RecordColumns) {
  const { ownerId = 'NULL', contactId = 'NULL', companyId = 'NULL', dealId = 'NULL', taskId = 'NULL' } = columns;
  return `crm_record_visible(${viewer}, ${ownerId}, ${contactId}, ${companyId}, ${dealId}, ${taskId})`;
}

export const activityColumns = { contactId: 'a.contact_id', companyId: 'a.company_id', dealId: 'a.deal_id' };

export async function assertCanRead(actor: Operator, scope: EditScope = {}) {
  const contacts = [...(scope.contacts ?? []), ...(scope.contactId ? [scope.contactId] : [])];
  const found = await db.query(
    `SELECT 1 FROM users u WHERE u.id=$1 AND u.role=$2 AND u.disabled_at IS NULL
      AND ${recordVisible('$1', { companyId: '$3', dealId: '$4' })}
      AND NOT EXISTS (SELECT 1 FROM unnest($5::bigint[]) c(id) WHERE NOT ${recordVisible('$1', { contactId: 'c.id' })})
      AND NOT EXISTS (SELECT 1 FROM unnest($6::uuid[]) t(id) WHERE NOT ${recordVisible('$1', { taskId: 't.id' })})`,
    [actor.id, actor.role, scope.companyId ?? null, scope.dealId ?? null, contacts, scope.tasks ?? []],
  );
  if (!found.rows.length) throw new AppError(403, actor.role === 'admin' ? 'An active administrator is required.' : 'You do not have access to these records.');
}

export async function hiddenRecordIds(actor: Operator, object: RecordType): Promise<Set<number>> {
  await assertCanRead(actor);
  const rows = await db.query<{ record_id: string }>(
    `SELECT r.record_id FROM public.record_owners r WHERE r.object=$2 AND NOT ${recordVisible('$1', { ownerId: 'r.owner_id' })}`,
    [actor.id, object]);
  return new Set(rows.rows.map(row => Number(row.record_id)));
}

export async function visibleRecordIds(actor: Operator, object: RecordType, ids: number[]): Promise<number[]> {
  const result = await db.query<{ id: string }>(
    `SELECT r.id FROM unnest($1::bigint[]) WITH ORDINALITY r(id, ord)
      JOIN users u ON u.id=$2 AND u.role=$3 AND u.disabled_at IS NULL
      WHERE ${recordVisible('$2', object === 'contact' ? { contactId: 'r.id' } : { companyId: 'r.id' })} ORDER BY r.ord`,
    [ids, actor.id, actor.role]);
  return result.rows.map(row => Number(row.id));
}

export async function hiddenEntityIds(actor: Operator, object: 'deal' | 'task'): Promise<Set<string>> {
  await assertCanRead(actor);
  const table = object === 'deal' ? 'deals' : 'tasks';
  const result = await db.query<{ id: string }>(
    `SELECT r.id FROM ${table} r WHERE NOT ${recordVisible('$1', object === 'deal' ? { dealId: 'r.id' } : { taskId: 'r.id' })}`,
    [actor.id]);
  return new Set(result.rows.map(row => row.id));
}

export async function lockEditScope(client: Sql, actor: Operator, scope: EditScope) {
  await checkOperator(client, actor);
  const contacts = new Set(scope.contacts);
  const companies = new Set<number>();
  const deals = new Set<string>();
  if (scope.contactId) contacts.add(scope.contactId);
  if (scope.companyId) companies.add(scope.companyId);
  if (scope.dealId) deals.add(scope.dealId);
  type Party = { contact_id: string | null; company_id: string | null };
  const collect = (row: Party) => {
    if (row.contact_id) contacts.add(Number(row.contact_id));
    if (row.company_id) companies.add(Number(row.company_id));
  };

  // Lock the old relationships as well as proposed ones. A caller cannot detach
  // someone else's contact, clear a hidden deal, or complete its assigned task.
  if (scope.tasks?.length) {
    const ids = [...new Set(scope.tasks)];
    const rows = await client.query<Party & { assignee_id: string | null; deal_id: string | null }>(
      'SELECT assignee_id, contact_id, company_id, deal_id FROM tasks WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE', [ids]);
    if (rows.rows.length !== ids.length) throw new AppError(404, 'That task was not found.');
    for (const row of rows.rows) {
      if (actor.role !== 'admin' && row.assignee_id && row.assignee_id !== actor.id) {
        throw new AppError(403, 'You can only change tasks assigned to you or unassigned tasks.');
      }
      collect(row);
      if (row.deal_id) deals.add(row.deal_id);
    }
  }
  if (deals.size) {
    const rows = await client.query<Party & { owner_id: string | null }>(
      'SELECT owner_id, contact_id, company_id FROM deals WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE', [[...deals]]);
    if (rows.rows.length !== deals.size) throw new AppError(404, 'That deal was not found.');
    for (const row of rows.rows) {
      if (actor.role !== 'admin' && row.owner_id && row.owner_id !== actor.id) {
        throw new AppError(403, 'You can only change deals you own or unassigned deals.');
      }
      collect(row);
    }
    const linked = await client.query<{ contact_id: string }>(
      'SELECT contact_id FROM deal_contacts WHERE deal_id=ANY($1::uuid[]) ORDER BY contact_id FOR SHARE', [[...deals]]);
    for (const row of linked.rows) contacts.add(Number(row.contact_id));
  }
  if (contacts.size) await lockEditableRecords(client, actor, 'contact', [...contacts]);
  if (companies.size) await lockEditableRecords(client, actor, 'company', [...companies]);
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
