import https from 'node:https';
import { z } from 'zod';
import { AppError } from '../config';
import { isDevPreviewMode } from '../dev-preview';
import { guardedLookup } from '../outbound';

const identifier = z.string().regex(/^[1-9]\d{0,29}$/);
const token = z.string().min(16).max(4096).regex(/^[\x21-\x7e]+$/);
const credentials = z.record(z.uuid(), z.strictObject({
  page: identifier.optional(), pageToken: token.optional(),
  account: identifier.optional(), adsToken: token.optional(),
}));

// Installation-local secret binding. Never select credentials via a browser-supplied provider id.
export function binding(client: string) {
  if (isDevPreviewMode() || !process.env.OWNVERO_CRM_AGENCY_META) return {};
  try {
    const all = credentials.parse(JSON.parse(process.env.OWNVERO_CRM_AGENCY_META));
    const seen = new Set<string>();
    for (const entry of Object.values(all)) {
      for (const key of ['page','account'] as const) {
        if (!entry[key]) continue;
        const id = key + entry[key];
        if (seen.has(id)) throw new Error();
        seen.add(id);
      }
    }
    return all[client] ?? {};
  } catch {
    throw new AppError(503, 'Check the client identifiers and unique Meta account bindings on this installation.');
  }
}

export type Graph = (path: string, token: string, message?: string) => Promise<unknown>;
export const graph: Graph = async (path, secret, message) => {
  if (isDevPreviewMode()) throw new AppError(403,'Provider access is disabled in preview.');
  const body = message ? new URLSearchParams({ message }).toString() : undefined;
  return new Promise((resolve,reject) => {
    const fail = () => reject(new AppError(502, 'Meta did not return a confirmed result. Check the account and permissions.'));
    const req = https.request({
      hostname: 'graph.facebook.com', path: '/v27.0/' + path, method: body ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + secret, ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
      lookup: guardedLookup, agent: false, signal: AbortSignal.timeout(12000),
    }, res => {
      if (res.statusCode !== 200) { res.destroy(); fail(); return; }
      const chunks: Buffer[] = [];
      let length = 0;
      res.on('data', (chunk: Buffer) => {
        length += chunk.length;
        if (length > 128 * 1024) { res.destroy(); fail(); return; }
        chunks.push(chunk);
      });
      res.once('error', fail);
      res.once('aborted', fail);
      res.once('end', () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { fail(); }
      });
    });
    req.once('error', fail);
    req.end(body);
  });
};
