import { db } from '../db';
import { recordViewer, withRecordViewer as asViewer } from '../record-viewer';
import type { User } from '@/contracts';
import { AppError } from '../config';
import { route as consoleRoute } from '../routes/shared';
import { assertCanRead, recordVisible } from './record-access';

// The same services serve console requests and trusted internal jobs. Bind the
// authenticated principal to the whole console call, including nested reads.
export { recordViewer };

export const route: typeof consoleRoute = (method, path, handler, role = 'analyst') =>
  consoleRoute(method, path, async context => {
    const actor = context.user;
    if (actor.role !== 'admin' && role !== 'analyst' && role !== actor.role) {
      throw new AppError(403, 'You do not have access to this operation.');
    }
    await assertCanRead(actor);
    return asViewer(actor, () => handler(context));
  }, role);

// A few profile readers also serve trusted server callers with an explicit ID.
// Preserve the same viewer for nested queries even outside a route handler.
export async function withRecordViewer<T>(id: string, read: () => Promise<T>) {
  const current = recordViewer();
  if (current && current.id !== id) throw new AppError(403, 'Record viewer mismatch.');
  if (current) return read();
  const actor = (await db.query<User>('SELECT id, name, email, role FROM users WHERE id=$1 AND disabled_at IS NULL', [id])).rows[0];
  if (!actor) throw new AppError(403, 'Invalid record viewer.');
  return asViewer(actor, read);
}

// Shared SELECT fragments can appear multiple times in one statement, with
// caller-specific parameter positions. Only a canonical UUID may be embedded.
export function viewerSQL(viewerId: string) {
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(viewerId)) throw new AppError(403, 'Invalid record viewer.');
  return `'${viewerId}'::uuid`;
}

export function requestVisible(columns: Parameters<typeof recordVisible>[1], viewerId = recordViewer()?.id) {
  if (viewerId === undefined) return 'TRUE'; // internal services outside the console
  return recordVisible(viewerSQL(viewerId), columns);
}
