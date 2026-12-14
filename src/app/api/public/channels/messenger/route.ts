import { rateLimit } from '@/server/auth';
import { messengerWebhook } from '@/server/channels/messenger';
import { respondError } from '@/server/http';
import { clientIp, hashIp } from '@/server/sites/public';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

async function handle(request: Request) {
  try {
    await rateLimit('public:messenger:' + request.method + ':' + hashIp(clientIp(request)), request.method === 'GET' ? 30 : 600, 60);
    return await messengerWebhook(request);
  } catch (error) {
    return respondError('messenger-webhook', error);
  }
}

export { handle as GET, handle as POST };
