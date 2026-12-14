// Console documents inherit both their recorded customer and the current deal.
// Standalone documents without either have the creator as their owner.
import { AppError } from '../config';
import { lockEditScope, recordVisible } from '../crm/record-access';
import { recordViewer, viewerSQL } from '../crm/record-route';
import { atomic, type Sql } from '../db';
import type { RecordViewer } from '../record-viewer';

const tables = { quote: 'rev_quotes', invoice: 'rev_invoices', subscription: 'rev_subscriptions' };
type DocumentKind = keyof typeof tables;

export function documentVisible(kind: DocumentKind, alias: string, viewerId = recordViewer()?.id): string {
  if (viewerId === undefined) return 'TRUE'; // trusted jobs or authenticated public-token services
  const viewer = viewerSQL(viewerId);
  const checks = [recordVisible(viewer, {
    contactId: alias + '.contact_id', dealId: alias + '.deal_id',
    ownerId: kind === 'subscription' ? undefined :
      `CASE WHEN ${alias}.deal_id IS NULL AND ${alias}.contact_id IS NULL THEN ${alias}.created_by END`,
  })];
  if (kind !== 'quote') {
    checks.push(`(${alias}.quote_id IS NULL OR EXISTS (SELECT 1 FROM rev_quotes original
      WHERE original.id=${alias}.quote_id AND ${documentVisible('quote', 'original', viewerId)}))`);
  }
  // The order book, checkout links and order payment controls are admin-only.
  if (kind === 'invoice') {
    checks.push(`(NOT EXISTS (SELECT 1 FROM rev_orders o WHERE o.invoice_id=${alias}.id)
      OR EXISTS (SELECT 1 FROM users operator WHERE operator.id=${viewer} AND operator.disabled_at IS NULL AND operator.role='admin'))`);
  }
  return '(' + checks.join(' AND ') + ')';
}

export async function lockDocument(client: Sql, actor: RecordViewer, kind: DocumentKind, id: string, newContactId?: number | null) {
  const row = (await client.query<{ contact_id: string | null; deal_id: string | null; quote_id: string | null; allowed: boolean }>(
    `SELECT x.contact_id, x.deal_id, ${kind === 'quote' ? 'NULL::uuid' : 'x.quote_id'} AS quote_id,
       ${documentVisible(kind, 'x', actor.id)} AS allowed FROM ${tables[kind]} x WHERE x.id=$1 FOR UPDATE`, [id])).rows[0];
  if (!row) throw new AppError(404, 'That sales document was not found.');
  if (!row.allowed) throw new AppError(403, 'You cannot change this sales document.');
  if (row.quote_id) await lockDocument(client, actor, 'quote', row.quote_id);
  await lockEditScope(client, actor, {
    contacts: row.contact_id ? [Number(row.contact_id)] : [], contactId: newContactId, dealId: row.deal_id,
  });
}

export function editDocument<T>(actor: RecordViewer, kind: DocumentKind, id: string, work: () => Promise<T>, newContactId?: number | null) {
  return atomic(async client => {
    await lockDocument(client, actor, kind, id, newContactId);
    return work();
  });
}
