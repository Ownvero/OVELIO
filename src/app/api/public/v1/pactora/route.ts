import { json, readBodyBytes, respondError } from '@/server/http';
import { acceptCompletion } from '@/server/ownvero';

export async function POST(request: Request) {
  try {
    return json(await acceptCompletion(request.headers,await readBodyBytes(request,250_000)));
  } catch (error) { return respondError('signing-receipt',error); }
}
