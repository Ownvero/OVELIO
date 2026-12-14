import { AsyncLocalStorage } from 'node:async_hooks';
import type { User } from '@/contracts';
import { AppError } from './config';

export type RecordViewer = Pick<User, 'id' | 'role'>;
const principal = new AsyncLocalStorage<RecordViewer>();
export const recordViewer = () => principal.getStore();

// Context is scoped to a single authenticated request, never serialized into jobs.
// A nested operation must not substitute a different principal or a stronger role.
export async function withRecordViewer<T>(actor: RecordViewer, work: () => Promise<T>): Promise<T> {
  const active = recordViewer();
  if (active && (active.id !== actor.id || active.role !== actor.role)) {
    throw new AppError(403, 'Your record access changed. Refresh and try again.');
  }
  return active ? work() : principal.run({ id: actor.id, role: actor.role }, work);
}
