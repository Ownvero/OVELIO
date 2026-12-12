// PERF-03. Compare two production builds on loopback with fresh browser caches, alternating order.
// node --import tsx scripts/bench-navigation.ts 3218 3226
import { chromium } from 'playwright';
import { signInForAudit } from './preview-audit';

const ports = process.argv.slice(2);
if (ports.length !== 2 || ports[0] === ports[1] || ports.some(port => !/^\d{2,5}$/.test(port))) {
  throw new Error('Provide two different local preview ports.');
}

const routes = [
  { path: '/my-work', selector: '.ov-day-metrics strong' },
  { path: '/crm', selector: 'table a[href^="/crm/contacts/"]' },
  { path: '/marketing/templates', selector: '.ov-studio-card iframe', count: 8 },
];
const browser = await chromium.launch();
try {
  const versions = [];
  for (const port of ports) {
    const base = 'http://127.0.0.1:' + port;
    const context = await browser.newContext();
    await signInForAudit(context, base);
    const { commit } = await (await context.request.get(base + '/api/health')).json();
    versions.push({ base, commit, storageState: await context.storageState() });
    await context.close();
  }
  const profile = { offline: false, latency: 40, downloadThroughput: 1_250_000, uploadThroughput: 625_000 };
  console.log(JSON.stringify({ chromium: browser.version(), profile }));
  for (let run = 0; run <= 6; run++) {
    for (const route of routes) {
      for (const version of (run % 2 === 0 ? versions : [...versions].reverse())) {
        const context = await browser.newContext({
          viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', storageState: version.storageState,
        });
        try {
          const page = await context.newPage();
          const cdp = await context.newCDPSession(page);
          await cdp.send('Network.enable');
          await cdp.send('Network.emulateNetworkConditions', profile);
          const errors: string[] = [];
          page.on('pageerror', error => errors.push(error.message));
          page.on('response', res => { if (res.status() >= 400) errors.push('HTTP ' + res.status()); });
          const res = await page.goto(version.base + route.path, { waitUntil: 'domcontentloaded' });
          if (!res?.ok() || new URL(page.url()).pathname !== route.path) throw new Error('Route unavailable');
          // The first rendering frame with the target DOM present. Includes network and client work.
          const ready = await page.waitForFunction(({ selector, count }) => {
            const nodes = document.querySelectorAll<HTMLElement>(selector);
            return nodes.length >= (count ?? 1) && nodes[0].getBoundingClientRect().height > 0 ? performance.now() : 0;
          }, route, { timeout: 20_000 });
          const readyMs = Math.round(await ready.jsonValue());
          await page.waitForLoadState('networkidle');
          const resources = await page.evaluate(() => {
            const all = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
            return {
              requests: all.length,
              jsBytes: all.filter(r => r.name.includes('.js')).reduce((n, r) => n + r.encodedBodySize, 0),
              apiBytes: all.filter(r => r.name.includes('/api/')).reduce((n, r) => n + r.encodedBodySize, 0),
              prefetch: all.filter(r => r.name.includes('_rsc=')).length,
            };
          });
          if (errors.length) throw new Error(errors.join(', '));
          console.log(JSON.stringify({ run, path: route.path, commit: version.commit, readyMs, ...resources }));
        } finally {
          await context.close();
        }
      }
    }
  }
} finally {
  await browser.close();
}
