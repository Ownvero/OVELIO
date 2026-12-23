import { SMTPServer } from 'smtp-server';
import type { SMTPServerSession } from 'smtp-server';
import { checkRecipient, receiveSuppression } from '../src/server/audience';
import { logError, requiredEnv, secretsEqual } from '../src/server/config';
import { relayEngineEmail } from '../src/server/engine-email';
import { createRelay } from '../src/server/delivery';

const relay = createRelay();
const accounts = Object.fromEntries([
  [requiredEnv('SMTP_LISTMONK_USERNAME'), requiredEnv('SMTP_LISTMONK_PASSWORD')],
  [requiredEnv('SMTP_MAUTIC_USERNAME'), requiredEnv('SMTP_MAUTIC_PASSWORD')],
  // Ownvero CRM's own sends; optional so an .env from before Ownvero CRM 2.0 still starts.
  ...(process.env.SMTP_OWNVERO_CRM_PASSWORD ? [[process.env.SMTP_OWNVERO_CRM_USERNAME || 'console', process.env.SMTP_OWNVERO_CRM_PASSWORD]] : []),
]) as Record<string, string>;
const from = requiredEnv('SMTP_FROM_EMAIL').toLowerCase();
const smtpError = (responseCode: number, message: string) => Object.assign(new Error(message), { responseCode });

async function dataRecipients(session: SMTPServerSession) {
  const addresses = session.envelope.rcptTo.map(entry => entry.address.toLowerCase());
  const results = await Promise.all(addresses.map(checkRecipient));
  return results.every(Boolean) ? addresses : null;
}

// Single policy process per installation. Pace before RCPT/DATA, so validation runs after any delay.
const rate = Number(process.env.SMTP_GATEWAY_RATE || 0);
if (!Number.isInteger(rate) || rate < 0 || rate > 10000) throw new Error('Invalid SMTP_GATEWAY_RATE.');
let nextSlot = 0;

const server = new SMTPServer({
  banner: 'Ownvero CRM email policy',
  authMethods: ['PLAIN', 'LOGIN'],
  allowInsecureAuth: true,
  disabledCommands: ['STARTTLS'],
  authOptional: false,
  size: 2 * 1024 * 1024,
  socketTimeout: 45000,
  disableReverseLookup: true,
  onAuth(auth, _session, callback) {
    const password = auth.username && Object.hasOwn(accounts, auth.username) ? accounts[auth.username] : '';
    if (!password || !auth.password || !secretsEqual(password, auth.password)) return callback(smtpError(535, 'Authentication rejected.'));
    callback(null, { user: auth.username });
  },
  onMailFrom(address, _session, callback) {
    if (address.address.toLowerCase() !== from) return callback(smtpError(553, 'Sender is not approved.'));
    if (!rate) return callback(null);
    const now = performance.now();
    const slot = Math.max(now, nextSlot);
    if (slot - now > 15000) return callback(smtpError(451, 'Relay capacity exceeded before submission.'));
    nextSlot = slot + 1000 / rate;
    setTimeout(() => callback(null), Math.ceil(slot - now));
  },
  onRcptTo(address, _session, callback) {
    void checkRecipient(address.address)
      .then(allowed => callback(allowed ? null : smtpError(550, 'Recipient has no active email consent.')))
      .catch(error => {
        logError('smtp-policy', error);
        callback(smtpError(451, 'Email policy temporarily unavailable.'));
      });
  },
  onData(stream, session, callback) {
    void (async () => {
      const chunks: Uint8Array[] = [];
      let bytes = 0;
      const limit = 2 * 1024 * 1024;
      for await (const chunk of stream) {
        const buffer = Buffer.from(chunk);
        bytes += buffer.length;
        if (bytes <= limit) chunks.push(buffer);
      }
      if (bytes > limit || stream.sizeExceeded) return callback(smtpError(552, 'Message exceeds the size limit.'));
      const recipients = await dataRecipients(session);
      if (!recipients?.length) return callback(smtpError(550, 'Recipient has no active email consent.'));
      try {
        const send = (raw: Buffer) => relay.sendMail({ envelope: { from, to: recipients }, raw });
        const raw = Buffer.concat(chunks);
        if (session.user === process.env.SMTP_LISTMONK_USERNAME) await relayEngineEmail('listmonk', recipients, raw, send);
        else if (session.user === process.env.SMTP_MAUTIC_USERNAME) await relayEngineEmail('mautic', recipients, raw, send);
        else await send(raw);
      } catch (error) {
        const failure = error as { responseCode?: number; response?: string };
        if (recipients.length === 1 && failure.responseCode === 550 && /\b5\.1\.[01]\b/.test(failure.response ?? '')) {
          await receiveSuppression(recipients[0], 'bounce', 'Permanent recipient rejection');
          return callback(smtpError(550, 'Provider reported a permanent recipient rejection.'));
        }
        if (failure.responseCode && failure.responseCode >= 500 && failure.responseCode < 600) {
          return callback(smtpError(554, 'Message rejected by relay.'));
        }
        throw error;
      }
      callback(null, 'Accepted for delivery');
    })().catch(error => {
      logError('smtp-relay', error);
      callback(smtpError(451, 'Delivery temporarily unavailable.'));
    });
  },
});

server.on('error', error => {
  logError('smtp-listener', error);
  process.exit(1);
});
server.listen(Number(process.env.SMTP_GATEWAY_PORT) || 2525, '0.0.0.0', () => console.info('Email policy gateway ready.'));
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => server.close(() => process.exit(0)));
}
