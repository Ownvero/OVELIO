import { rateLimit } from '@/server/auth';
import { AppError, assertOrigin } from '@/server/config';
import { isDevPreviewMode } from '@/server/dev-preview';
import { json, readBody, respondError } from '@/server/http';
import { acceptInvite, joinInput } from '@/server/workspace-admin';

export async function POST(request: Request) {
  try {
    if (isDevPreviewMode()) throw new AppError(403, 'Install Ownvero CRM to accept an invitation.');
    assertOrigin(request);
    await rateLimit('join:global', 60, 900);
    return json(await acceptInvite(await readBody(request, joinInput, 4096)), 201);
  } catch (error) { return respondError('join', error); }
}
