import { createHmac } from 'node:crypto';
import { rateLimit } from '@/server/auth';
import { AppError, secretsEqual } from '@/server/config';
import { applyEmailReceipt, receiptBody, receiptSecret } from '@/server/email-receipts';
import { json, readBodyBytes, respondError } from '@/server/http';

/** A trusted adapter verifies its provider's native signature before signing the normalized event.
 * MAC = HMAC-SHA256(secret, ASCII(unixSeconds + ".") || rawBody), encoded as lowercase hex. */
export async function POST(request: Request) {
  try {
    const secret = receiptSecret();
    if (!secret) throw new AppError(503, 'Signed delivery receipts are disabled.');
    const timestamp = request.headers.get('x-ownvero-crm-timestamp') ?? '';
    const signature = request.headers.get('x-ownvero-crm-signature') ?? '';
    if (!/^\d{10}$/.test(timestamp) || Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > 300) {
      throw new AppError(401, 'Invalid delivery timestamp.');
    }
    const body = await readBodyBytes(request, 4096);
    const digest = createHmac('sha256', secret).update(timestamp + '.').update(body).digest('hex');
    if (!secretsEqual('sha256=' + digest, signature)) throw new AppError(401, 'Invalid delivery signature.');
    await rateLimit('verified-signed-email-receipts', 6000, 60);
    let payload: unknown;
    try { payload = JSON.parse(body.toString('utf8')); }
    catch { throw new AppError(400, 'Invalid receipt body.'); }
    const duplicate = await applyEmailReceipt(receiptBody.parse(payload));
    return json({ accepted: true, duplicate }, duplicate ? 200 : 202);
  } catch (error) {
    return respondError('email-receipt', error);
  }
}
