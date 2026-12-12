import { rateLimit } from '@/server/auth';
import { assertOrigin } from '@/server/config';
import { assertPreviewOrigin, isDevPreviewMode } from '@/server/dev-preview';
import { readBodyBytes, respondError } from '@/server/http';
import { clientIp, hashIp } from '@/server/sites/public';
import { memberPage, memberAction } from '@/server/revenue/portal';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    return await memberPage(request);
  } catch (error) {
    return respondError('member-portal', error);
  }
}

export async function POST(request: Request) {
  try {
    if (isDevPreviewMode()) assertPreviewOrigin(request);
    else assertOrigin(request);
    await rateLimit('public:member:' + hashIp(clientIp(request)), 60, 60);
    const body = await readBodyBytes(request, 8192);
    return await memberAction(request, Object.fromEntries(new URLSearchParams(body.toString('utf8'))));
  } catch (error) {
    return respondError('member-action', error);
  }
}
