import { lookup } from 'node:dns';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import http from 'node:http';
import https from 'node:https';

export class UnsafeTarget extends Error {}

const blocked = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
  ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) blocked.addSubnet(network, prefix, 'ipv4');
for (const [network, prefix] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96], ['2001:db8::', 32], ['2001::', 23], ['2002::', 16], ['3fff::', 20]] as const) {
  blocked.addSubnet(network, prefix, 'ipv6');
}

const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (!family) return false;
  // IPv4-mapped IPv6 (::ffff:10.0.0.1) is judged by its IPv4 address.
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return isPublicAddress(mapped[1]);
  if (family === 6 && !globalV6.check(address, 'ipv6')) return false;
  return !blocked.check(address, family === 4 ? 'ipv4' : 'ipv6');
}

export const guardedLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, '', 4);
    const list = addresses as { address: string; family: number }[];
    if (!list.length || list.some(item => !isPublicAddress(item.address))) return callback(new UnsafeTarget('resolves to a private or reserved address'), '', 4);
    if ((options as { all?: boolean }).all) return (callback as unknown as (error: null, addresses: { address: string; family: number }[]) => void)(null, list);
    callback(null, list[0].address, list[0].family);
  });
};

/** Avoid a DNS preflight followed by an independent connection. Net uses the answers
 * returned by the guarded lookup itself. Literal IPs bypass lookup, so check them here. */
export function webhookPolicy(url: URL): { allowLocal: boolean } {
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash) {
    throw new UnsafeTarget('Use an HTTP(S) destination without credentials or a fragment.');
  }
  const production = process.env.OWNVERO_CRM_ENV === 'production';
  const origins = (process.env.OWNVERO_CRM_WEBHOOK_ORIGINS ?? '').split(',').map(entry => entry.trim()).filter(Boolean);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const allowLocal = !production && process.env.OWNVERO_CRM_WEBHOOK_ALLOW_PRIVATE === 'true'
    && ['127.0.0.1', '::1'].includes(host);
  if (!allowLocal && isIP(host) && !isPublicAddress(host)) {
    throw new UnsafeTarget('Webhooks cannot be sent to private or internal network addresses.');
  }
  if ((production || origins.length) && (url.protocol !== 'https:' || !origins.includes(url.origin))) {
    throw new UnsafeTarget('The operator must approve this HTTPS origin in OWNVERO_CRM_WEBHOOK_ORIGINS.');
  }
  return { allowLocal };
}

export async function postWebhook(url: URL, body: string, headers: Record<string, string>): Promise<number> {
  webhookPolicy(url);
  const transport = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const request = transport.request(url, {
      method: 'POST', headers, agent: false, lookup: guardedLookup, signal: AbortSignal.timeout(10_000),
    }, response => {
      // Never follow redirects, retain an arbitrary response body, or reuse this socket.
      resolve(response.statusCode ?? 0);
      response.destroy();
    });
    request.once('error', reject);
    request.end(body);
  });
}
