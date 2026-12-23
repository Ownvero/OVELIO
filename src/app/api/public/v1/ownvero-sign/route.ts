import { rateLimit } from '@/server/auth';
import { clientIp, hashIp } from '@/server/sites/public';
import { json, readBodyBytes, respondError } from '@/server/http';
import { acceptCompletion } from '@/server/ownvero';

export async function POST(request: Request) {
  try {
    await rateLimit('public:ownvero-sign-ip:' + hashIp(clientIp(request)), 120, 60);
    return json(await acceptCompletion(request.headers,await readBodyBytes(request,250_000)));
  } catch (error) { return respondError('signing-receipt',error); }
}
