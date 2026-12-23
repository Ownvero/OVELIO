// Ownvero CRM 3.0 accessibility sweep (O3F-). Runs axe-core (WCAG 2.0/2.1/2.2 A and AA rules) on every navigation route of a
// running developer preview and writes the violations to JSON. Automated checks find a subset of WCAG issues; manual
// keyboard and screen-reader review is still required and is recorded separately.
//   node --import tsx scripts/axe-sweep.ts --out docs/release/evidence/ownvero-crm-3/after/axe.json [--base http://localhost:3206] [--viewport 1440x900]
import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { scanConsole, signInForAudit, visitForAudit } from './preview-audit';
import { workspaces } from '../src/components/nav';

const args = new Map<string, string>();
for (let index = 2; index < process.argv.length; index += 2) args.set(process.argv[index].replace(/^--/, ''), process.argv[index + 1]);
const base = args.get('base') ?? 'http://localhost:3206';
const out = args.get('out') ?? 'docs/release/evidence/ownvero-crm-3/axe.json';
const [width, height] = (args.get('viewport') ?? '1440x900').split('x').map(Number);
const routes = [...new Set([...workspaces.flatMap(space => space.items.map(item => item.href)), ...(args.get('routes') ?? '').split(',').filter(Boolean)])];

async function main() {
  const browser = await chromium.launch(existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {});
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
  await signInForAudit(context, base);
  const page = await context.newPage();
  const results: { route: string; violations: { id: string; impact: string | null; help: string; nodes: number; targets: string[] }[] }[] = [];
  for (const route of routes) {
    await visitForAudit(page, base, route);
    const violations = await scanConsole(page);
    results.push({ route, violations });
    await mkdir(path.dirname(out), { recursive: true });
    await writeFile(out, JSON.stringify({ base, viewport: `${width}x${height}`, at: new Date().toISOString(), partial: true, results }, null, 1));
    process.stdout.write(`${route} ${violations.map(item => `${item.id}(${item.impact}:${item.nodes})`).join(' ') || 'clean'}\n`);
  }
  await browser.close();
  if (results.some(item => item.violations.length)) process.exitCode = 1;
  await mkdir(path.dirname(out), { recursive: true });
  await writeFile(out, JSON.stringify({ base, viewport: `${width}x${height}`, at: new Date().toISOString(), results }, null, 1));
}
void main().catch(error => { console.error(error); process.exit(1); });
