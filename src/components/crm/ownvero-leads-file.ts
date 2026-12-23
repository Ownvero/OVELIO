// Browser-only boundary for Ownvero/Ownvero-Leads a483a7dfce6726a2a875d9ad92e3fa1f608a91af.
// contact_data.py:25–29,437–454 specifies the shortlist. workspace.py:319–322,550–553
// describes shortlist eligibility and the dated source receipts. No provider code is used.
import Papa from 'papaparse';

export type OwnveroLeadsCompany = { name: string; domain: string; industry: string; reference: string };
export type OwnveroLeadsReview = { items: OwnveroLeadsCompany[]; skipped: number };

const required = ['lead_id', 'company', 'name', 'role', 'website', 'sector', 'source_url', 'record_sources_json'];
const known = new Set([...required, 'location', 'registry_number', 'company_email', 'company_phone', 'company_phone_offices',
  'named_work_email', 'direct_business_phone', 'unconfirmed_phone', 'business_form', 'linkedin', 'contact_evidence_json',
  'role_claims_json', 'source_ids_json', 'role_status', 'unconfirmed_business_email', 'predicted_work_email',
  'email_confidence', 'mobile_phone', 'tps_status']);

function site(value: string) {
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port) return;
    const domain = url.hostname.replace(/^www\./, '');
    if (!/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) return;
    if (/\.(local|localhost|internal|home|lan)$/.test(domain)) return;
    return { domain, origin: url.origin };
  } catch { return; }
}

function sourceReference(data: string) {
  let sources: unknown;
  try { sources = JSON.parse(data); } catch { return; }
  if (!Array.isArray(sources)) return;
  for (const item of sources) {
    if (!item || typeof item.url !== 'string' || typeof item.date !== 'string') continue;
    const source = site(item.url);
    if (!source || !/^\d{4}-\d{2}-\d{2}$/.test(item.date)) continue;
    const time = Date.parse(item.date);
    if (!Number.isFinite(time) || time > Date.now() || new Date(time).toISOString().slice(0, 10) !== item.date) continue;
    // Never forward original paths, fragments, queries, person identifiers or role evidence.
    const reference = `${source.origin} · observed ${item.date}`;
    if (reference.length <= 200) return reference;
  }
}

export function parseOwnveroLeads(csv: string): OwnveroLeadsReview {
  const invalid = () => new Error('Choose an unmodified Ownvero Leads shortlist CSV. Outreach and project exports are unsupported.');
  if (csv.length > 2_000_000) throw new Error('Choose a shortlist up to 2 MB.');
  const result = Papa.parse<string[]>(csv, { delimiter: ',', skipEmptyLines: 'greedy', preview: 252 });
  const [headers, ...rows] = result.data;
  if (result.errors.length || !headers || !rows.length || required.some(field => !headers.includes(field)) ||
      headers.some(field => !known.has(field)) || new Set(headers).size !== headers.length) throw invalid();
  if (rows.length > 250) throw new Error('Choose a shortlist with up to 250 rows.');
  const items: OwnveroLeadsCompany[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (row.length !== headers.length) throw invalid();
    const get = (key: string) => row[headers.indexOf(key)].trim();
    if (get('name') || get('role')) continue;
    const website = site(get('website'));
    if (!website || seen.has(website.domain)) continue;
    const name = get('company');
    const industry = get('sector');
    if (!name || name.length > 120 || industry.length > 100 || [name, industry].some(text => /^['=+-]|[@<>]|\p{Cc}|\+?\d[\d ()-]{7,}\d/u.test(text))) continue;
    const reference = sourceReference(get('record_sources_json'));
    if (!reference) continue;
    seen.add(website.domain);
    items.push({ name, domain: website.domain, industry, reference });
  }
  return { items, skipped: rows.length - items.length };
}
