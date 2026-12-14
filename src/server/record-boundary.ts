import { AppError } from './config';
import { db, preparePreviewForViewer } from './db';
import { withRecordViewer, type RecordViewer } from './record-viewer';
import { assertCanRead } from './crm/record-access';

// These engines work with whole mailing lists, segments or submissions.
// A post-filter on an aggregate, export or side effect cannot protect a
// cross-owner record. Fail closed until a scoped engine API is available.
const workspaceAudience = /^(?:overview|suppressions|campaigns|bounces|tx|forms|workflows|lists|segments|segment-options|reports|websites|links|pixels|point-triggers|point-actions|studio\/(?:newsletters|audience|deliverability)|sites\/forms\/[^/]+\/(?:results|submissions(?:\.csv)?))(?:\/|$)/i;

async function checkpoint(actor: RecordViewer, path: string) {
  const row = (await db.query<{ revision: string; restricted: boolean }>(
    `SELECT revision, $3::boolean AND EXISTS (
       SELECT 1 FROM public.record_owners WHERE owner_id<>u.id
     ) AS restricted
     FROM public.users u CROSS JOIN public.record_access_epoch
     WHERE u.id=$1 AND u.role=$2 AND u.disabled_at IS NULL`,
    [actor.id, actor.role, workspaceAudience.test(path)],
  )).rows[0];
  if (!row || row.restricted) throw new AppError(403, 'This operation requires access to the entire audience.');
  return row.revision;
}

export async function recordBoundary<T>(actor: RecordViewer, method: string, path: string, work: () => Promise<T>) {
  await preparePreviewForViewer();
  return withRecordViewer(actor, async () => {
    const revision = actor.role === 'admin' ? undefined : await checkpoint(actor, path);
    const match = /^(contacts|companies)\/(\d+)(?:\/|$)/i.exec(path);
    const scope = match && (match[1].toLowerCase() === 'contacts' ? { contactId: Number(match[2]) } : { companyId: Number(match[2]) });
    if (scope) await assertCanRead(actor, scope);
    const result = await work();
    if (method === 'GET' && revision !== undefined && revision !== await checkpoint(actor, path)) {
      throw new AppError(403, 'Record assignments changed while loading. Refresh and try again.');
    }
    return result;
  });
}
