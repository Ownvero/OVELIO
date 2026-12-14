import { rateLimit } from '@/server/auth';
import { voiceWebhook } from '@/server/channels/voice';
import { respondError } from '@/server/http';
import { clientIp, hashIp } from '@/server/sites/public';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request, { params }: { params: Promise<{ step: string }> }) {
  try {
    await rateLimit('public:voice:' + hashIp(clientIp(request)), 600, 60);
    return await voiceWebhook((await params).step, request);
  } catch (error) {
    return respondError('voice-webhook', error);
  }
}
