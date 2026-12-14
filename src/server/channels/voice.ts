// Twilio IncomingPhoneNumbers and inbound TwiML. An existing number is provisioned
// in place. Buying a number or changing SMS configuration is never implicit.
import { z } from 'zod';
import { AppError } from '../config';
import { transaction } from '../db';
import { audit } from '../events';
import { readBodyBytes } from '../http';
import { connected, type For, providerJson } from './connections';
import { publicOrigin } from './providers';
import { verifyTwilioSignature } from './webhooks';

const callback = (step: string) => publicOrigin() + '/api/public/channels/voice/' + step;

export async function provisionVoice(config: For<'voice'>) {
  const { accountSid, numberSid, phone, authToken } = config;
  const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/IncomingPhoneNumbers/${numberSid}.json`;
  const authorization = 'Basic ' + Buffer.from(accountSid + ':' + authToken).toString('base64');
  const number = z.object({
    sid: z.literal(numberSid), phone_number: z.literal(phone), account_sid: z.literal(accountSid),
    capabilities: z.object({ voice: z.literal(true) }), voice_application_sid: z.string().nullish(),
    trunk_sid: z.string().nullish(), voice_fallback_url: z.string().nullish(),
  });
  const current = number.safeParse(await providerJson(endpoint, { headers: { authorization } }));
  if (!current.success || current.data.voice_application_sid || current.data.trunk_sid || current.data.voice_fallback_url) {
    throw new AppError(409, 'Select a voice-capable number in this account without a trunk, fallback URL or TwiML application.');
  }
  const form = new URLSearchParams({
    VoiceUrl: callback('start'), VoiceMethod: 'POST', StatusCallback: callback('status'), StatusCallbackMethod: 'POST',
  });
  const installed = number.extend({ voice_url: z.literal(callback('start')), status_callback: z.literal(callback('status')) })
    .safeParse(await providerJson(endpoint, { method: 'POST', headers: { authorization, 'content-type': 'application/x-www-form-urlencoded' }, body: form.toString() }));
  if (!installed.success) throw new AppError(502, 'Check voice routing in Twilio. The provider did not confirm both URLs.');
}

const twiml = (body: string) => new Response('<?xml version="1.0" encoding="UTF-8"?><Response>' + body + '</Response>',
  { headers: { 'content-type': 'text/xml; charset=utf-8', 'cache-control': 'no-store' } });
const hangup = () => twiml('<Hangup/>');
const startPrompt = '<Gather input="dtmf" numDigits="1" timeout="8" action="/api/public/channels/voice/consent" method="POST">' +
  '<Say>To leave a voicemail stored by Twilio for this business, press 1 to consent to recording. Otherwise hang up.</Say>' +
  '</Gather><Hangup/>';
const recordPrompt = '<Say>Leave a message after the beep. Press pound when finished.</Say>' +
  '<Record method="POST" action="/api/public/channels/voice/end" maxLength="120" finishOnKey="#" playBeep="true" ' +
  'recordingStatusCallback="/api/public/channels/voice/recording" recordingStatusCallbackMethod="POST"/><Hangup/>';

export async function voiceWebhook(step: string, request: Request) {
  if (!['start', 'consent', 'end', 'recording', 'status'].includes(step) || new URL(request.url).search) {
    throw new AppError(404, 'Invalid voice callback.');
  }
  const link = await connected('voice');
  const params = new URLSearchParams((await readBodyBytes(request, 32_768)).toString('utf8'));
  if (new Set(params.keys()).size !== params.size ||
    !verifyTwilioSignature(link.config.authToken, callback(step), params, request.headers.get('x-twilio-signature'))) {
    throw new AppError(403, 'The Twilio signature does not match.');
  }
  const sid = params.get('CallSid') ?? '';
  const caller = params.get('From') ?? '';
  // RecordingStatusCallback contains account and call IDs but may omit To and From.
  if (!/^CA[a-f0-9]{32}$/i.test(sid) || params.get('AccountSid') !== link.config.accountSid ||
    ((step !== 'recording' || params.has('To')) && params.get('To') !== link.config.phone)) {
    throw new AppError(403, 'The call does not match the connected number.');
  }
  return transaction(async sql => {
    await connected('voice', link.owner, sql, link.revision);
    if (step === 'start') {
      if (params.get('Direction') !== 'inbound' || !caller || caller.length > 100) throw new AppError(400, 'Expected an incoming call.');
      await sql.query(`INSERT INTO inbox_calls(connection_id,call_id,caller) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [link.id, sid, caller]);
      const open = await sql.query(
        `SELECT 1 FROM inbox_calls WHERE connection_id=$1 AND call_id=$2 AND caller=$3
          AND consent IS NULL AND final_status IS NULL AND started_at > now()-interval '2 minutes'`, [link.id, sid, caller]);
      return open.rowCount ? twiml(startPrompt) : hangup();
    }
    if (step === 'consent') {
      const accept = params.get('Digits') === '1';
      const decision = await sql.query(
        `UPDATE inbox_calls SET consent=$4,decided_at=now()
         WHERE connection_id=$1 AND call_id=$2 AND caller=$3 AND consent IS NULL AND final_status IS NULL
           AND started_at > now()-interval '2 minutes'`, [link.id, sid, caller, accept]);
      if (!decision.rowCount) return hangup();
      await audit(null, 'voice.consent', 'voice_call', sid, accept ? 'DTMF 1 after voicemail notice v1' : 'Recording declined', sql);
      return accept ? twiml(recordPrompt) : hangup();
    }
    if (step === 'recording') {
      if (params.get('RecordingStatus') !== 'completed') return new Response(null, { status: 204 });
      const recording = z.string().regex(/^RE[a-f0-9]{32}$/i).parse(params.get('RecordingSid'));
      const duration = z.coerce.number().int().min(0).max(125).parse(params.get('RecordingDuration') ?? '');
      const recorded = await sql.query(
        `UPDATE inbox_calls SET recording_id=$3,recording_seconds=$4 WHERE connection_id=$1 AND call_id=$2
         AND consent IS TRUE AND (recording_id IS NULL OR recording_id=$3)`, [link.id, sid, recording, duration]);
      if (!recorded.rowCount) throw new AppError(409, 'This call has no matching recording consent.');
      return new Response(null, { status: 204 });
    }
    if (step === 'status') {
      const status = z.enum(['completed', 'failed', 'no-answer', 'busy', 'canceled']).parse(params.get('CallStatus'));
      const duration = z.coerce.number().int().min(0).max(86400).parse(params.get('CallDuration') ?? '0');
      await sql.query(
        `UPDATE inbox_calls SET final_status=$3,duration_seconds=$4
         WHERE connection_id=$1 AND call_id=$2 AND final_status IS NULL`, [link.id, sid, status, duration]);
      return new Response(null, { status: 204 });
    }
    return hangup();
  });
}
