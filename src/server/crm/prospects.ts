// F18. A directory of sourced companies, without contact data, automated enrichment
// or outreach. A domain is an identity key, never a URL to retrieve on the server.
import { z } from 'zod';
import { lockOwner } from './record-access';
import type { Prospect, ProspectEvidence, ProspectPage } from '@/contracts/prospects';
import { AppError } from '../config';
import { transaction, type Sql } from '../db';
import { createCompany } from '../directory';
import { audit } from '../events';
import { readBody } from '../http';
import { page, type Entry } from '../routes/shared';
import { route } from './record-route';
import { engineCompanies } from './engine';
import { uuid } from './shared';

const companyText = (max: number) => z.string().trim().max(max).refine(
  value => !/[@<>]|\p{Cc}|\+?\d[\d ()-]{7,}\d/u.test(value),
  'Use company information only. Omit personal addresses and telephone numbers.',
);
const domain = z.string().trim().toLowerCase().max(253)
  .regex(/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/, 'Enter a domain without a protocol or path.')
  .transform(value => value.replace(/^www\./, ''))
  .refine(value => value.includes('.') && !/\.(local|localhost|internal|lan|home)$/.test(value), 'Use the company’s public domain.');
// Preserve a genuine dated source receipt. The general phone-number guard also
// matches ISO dates, so validate the date and the origin as distinct values.
const sourceReceipt = z.string().max(200).refine(value => {
  const match = /^(https?:\/\/[^/?#@:\s]+) · observed (\d{4}-\d{2}-\d{2})$/.exec(value);
  if (!match || !companyText(180).safeParse(match[1]).success) return false;
  const time = Date.parse(match[2]);
  if (!Number.isFinite(time) || time > Date.now() || new Date(time).toISOString().slice(0, 10) !== match[2]) return false;
  try {
    const url = new URL(match[1]);
    return url.origin === match[1] && domain.safeParse(url.hostname).success;
  } catch { return false; }
}, 'Provide a public source origin with a valid observation date.');
const details = {
  industry: companyText(100), city: companyText(100), country: companyText(100),
  source: z.enum(['supplied', 'licensed', 'register', 'ownvero_leads']),
  reference: companyText(200).min(3).refine(value => !/[?#]/.test(value), 'Remove private query parameters and fragments.').or(sourceReceipt),
  rights: companyText(500).min(12, 'Describe why storage and CRM use are permitted.'),
  confirmed: z.literal(true, 'Confirm you have permission to store the information.'),
};
const version = z.number().int().positive();
const create = z.strictObject({ ...details, name: companyText(120).min(1), domain });
const enrich = z.strictObject({ ...details, version });
const confirmation = z.strictObject({ version, confirm: z.literal(true) });
const conflict = () => new AppError(409, 'This prospect changed or is no longer available. Refresh the directory.');

type ProspectRow = Omit<Prospect, 'companyId'> & { company_id: string | null };

const select = `SELECT p.id, p.name, p.domain, p.industry, p.city, p.country, p.status, p.version,
  CASE WHEN NOT EXISTS (SELECT 1 FROM record_owners r WHERE r.object = 'company' AND r.record_id = p.company_id
    AND r.owner_id <> p.owner_id) THEN p.company_id END AS company_id,
  (SELECT jsonb_agg(jsonb_build_object('source', e.source, 'reference', e.reference, 'rights', e.rights,
    'recordedAt', e.recorded_at) ORDER BY e.version DESC) FROM crm_prospect_evidence e WHERE e.prospect_id = p.id) AS evidence
  FROM crm_prospects p WHERE p.owner_id = $1`;
function toProspect({ company_id, ...prospect }: ProspectRow): Prospect {
  return { ...prospect, companyId: company_id ? Number(company_id) : null };
}

async function asMember<T>(actorId: string, task: (client: Sql) => Promise<T>) {
  return transaction(async client => {
    const user = await client.query(`SELECT id FROM users WHERE id = $1 AND disabled_at IS NULL AND role IN ('admin', 'marketer') FOR SHARE`, [actorId]);
    if (!user.rows.length) throw new AppError(403, 'You no longer have access to prospects.');
    return task(client);
  });
}

async function get(client: Sql, owner: string, id: string) {
  const result = await client.query<ProspectRow>(select + ' AND p.id = $2 FOR UPDATE OF p', [owner, id]);
  if (!result.rows.length) throw new AppError(404, 'Prospect not found.');
  return toProspect(result.rows[0]);
}

async function list(owner: string, query: URLSearchParams): Promise<ProspectPage> {
  const status = z.enum(['', 'ready', 'unconfirmed', 'imported', 'suppressed']).parse(query.get('status') ?? '');
  const params = [owner, ...['q', 'industry', 'country'].map(name => z.string().trim().max(100).parse(query.get(name) || '')), status];
  const filters = ` AND ($2 = '' OR strpos(lower(p.name || ' ' || p.domain || ' ' || p.city), lower($2)) > 0)
    AND ($3 = '' OR lower(p.industry) = lower($3))
    AND ($4 = '' OR lower(p.country) = lower($4))
    AND ($5 = '' OR p.status = $5)`;
  return asMember(owner, async client => {
    const total = await client.query<{ count: number }>('SELECT count(*)::int AS count FROM crm_prospects p WHERE p.owner_id = $1' + filters, params);
    const rows = await client.query<ProspectRow>(select + filters + ' ORDER BY p.updated_at DESC, p.id LIMIT 20 OFFSET $6', [...params, (page(query) - 1) * 20]);
    return { items: rows.rows.map(toProspect), total: total.rows[0].count };
  });
}

async function addEvidence(client: Sql, actor: string, id: string, revision: number, evidence: Omit<ProspectEvidence, 'recordedAt'>) {
  await client.query(`INSERT INTO crm_prospect_evidence (prospect_id, version, actor_id, source, reference, rights)
    VALUES ($1, $2, $3, $4, $5, $6)`, [id, revision, actor, evidence.source, evidence.reference, evidence.rights]);
  await audit(actor, revision === 1 ? 'create' : 'enrich', 'prospect', id, evidence.source, client);
}

async function add(owner: string, data: z.infer<typeof create>) {
  return asMember(owner, async client => {
    const row = await client.query<{ id: string }>(`INSERT INTO crm_prospects (owner_id, name, domain, industry, city, country)
      VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (domain) DO NOTHING RETURNING id`,
    [owner, data.name, data.domain, data.industry, data.city, data.country]);
    if (!row.rows.length) throw new AppError(409, 'This domain is already listed or suppressed.');
    const { id } = row.rows[0];
    await addEvidence(client, owner, id, 1, data);
    return get(client, owner, id);
  });
}

async function update(owner: string, id: string, data: z.infer<typeof enrich>) {
  return asMember(owner, async client => {
    const current = await get(client, owner, id);
    if (current.version !== data.version || current.status !== 'ready') throw conflict();
    await client.query(`UPDATE crm_prospects SET industry = $2, city = $3, country = $4,
      version = version + 1, updated_at = now() WHERE id = $1`, [id, data.industry, data.city, data.country]);
    await addEvidence(client, owner, id, current.version + 1, data);
    return get(client, owner, id);
  });
}

function websiteDomain(value: string) {
  try {
    const host = new URL(value.includes('://') ? value : 'https://' + value).hostname;
    return host.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  } catch { return ''; }
}

// Use the CRM's actual directory. Matching name alone never entitles someone to link a company.
async function exactCompany(prospect: Prospect) {
  // Mautic 7.2.2 LeadBundle/Entity/CompanyRepository.php:153–171 does not guarantee
  // website search. Use the directory adapter and compare the exact host locally.
  const companies = await engineCompanies(undefined, true);
  const matches = companies.filter(company => company.website && websiteDomain(company.website) === prospect.domain);
  if (matches.length > 1 || (!matches.length && companies.some(company => company.name.trim().toLowerCase() === prospect.name.toLowerCase()))) {
    throw new AppError(409, 'Resolve the competing company records in CRM first.');
  }
  return { match: matches[0]?.id, knownIds: new Set(companies.map(company => company.id)) };
}

async function link(client: Sql, owner: string, id: string, companyId: number, created: boolean) {
  if (!Number.isSafeInteger(companyId) || companyId < 1) throw new AppError(409, 'Company creation was not confirmed.');
  await lockOwner(client, 'company', companyId);
  if (created) {
    await client.query(`INSERT INTO record_owners (object, record_id, owner_id) VALUES ('company', $1, $2)
      ON CONFLICT DO NOTHING`, [companyId, owner]);
  }
  const assigned = await client.query<{ owner_id: string }>(`SELECT owner_id FROM record_owners WHERE object = 'company' AND record_id = $1 FOR SHARE`, [companyId]);
  if (assigned.rows[0] && assigned.rows[0].owner_id !== owner) throw new AppError(403, 'Unable to link this company. Check ownership in CRM.');
  await client.query(`UPDATE crm_prospects SET status = 'imported', company_id = $2, version = version + 1, updated_at = now()
    WHERE id = $1`, [id, companyId]);
  await audit(owner, created ? 'import' : 'link', 'prospect', id, 'CRM company ' + companyId, client);
  return get(client, owner, id);
}

async function importCompany(owner: string, id: string, revision: number, reconcile: boolean) {
  const current = await asMember(owner, client => get(client, owner, id));
  if (current.status === 'imported') return current;
  if (current.version !== revision || current.status !== (reconcile ? 'unconfirmed' : 'ready')) throw conflict();
  const { match, knownIds } = await exactCompany(current);
  const result = await asMember(owner, async client => {
    const checked = await get(client, owner, id);
    if (checked.status === 'imported') return checked;
    if (checked.version !== revision) throw conflict();
    if (match) return link(client, owner, id, match, false);
    if (reconcile) throw new AppError(409, 'No exact domain match yet. Check the company in CRM. No further create request was sent.');
    // Commit an intent before the external write. A timeout or crash permits only a
    // read-only domain check, never another automatic company creation.
    await client.query(`UPDATE crm_prospects SET status = 'unconfirmed', version = version + 1, updated_at = now()
      WHERE id = $1`, [id]);
    await audit(owner, 'request_import', 'prospect', id, '', client);
    return null;
  });
  if (result) return result;
  return asMember(owner, async client => {
    const pending = await get(client, owner, id);
    if (pending.status !== 'unconfirmed' || pending.version !== revision + 1) throw conflict();
    const company = await createCompany({
      name: pending.name, website: 'https://' + pending.domain, city: pending.city || undefined,
      country: pending.country || undefined, industry: pending.industry || undefined,
    });
    // Mautic 7.2.2 LeadBundle/Controller/Api/CompanyApiController.php:63–70 can
    // return an existing entity on a create. Never claim ownership of such a record.
    if (knownIds.has(company.id) || websiteDomain(company.website) !== pending.domain) {
      throw new AppError(409, 'CRM did not confirm a new company at this domain. Review the CRM record.');
    }
    return link(client, owner, id, company.id, true);
  });
}

export const prospectEndpoints: Entry[] = [
  route('GET', /^crm\/prospects$/, async ({ user, query }) => list(user.id, query), 'marketer'),
  route('POST', /^crm\/prospects$/, async ({ user, request }) => add(user.id, await readBody(request, create)), 'marketer'),
  route('POST', /^crm\/prospects\/([0-9a-f-]{36})\/enrich$/, async ({ user, params, request }) =>
    update(user.id, uuid.parse(params[0]), await readBody(request, enrich)), 'marketer'),
  route('POST', /^crm\/prospects\/([0-9a-f-]{36})\/(import|check|suppress)$/, async ({ user, params, request }) => {
    const id = uuid.parse(params[0]);
    const { version } = await readBody(request, confirmation);
    if (params[1] !== 'suppress') return importCompany(user.id, id, version, params[1] === 'check');
    return asMember(user.id, async client => {
      const current = await get(client, user.id, id);
      if (current.status === 'suppressed') return current;
      if (current.version !== version) throw conflict();
      await client.query(`UPDATE crm_prospects SET status = 'suppressed', company_id = NULL, version = version + 1, updated_at = now()
        WHERE id = $1`, [id]);
      await audit(user.id, 'suppress', 'prospect', id, '', client);
      return get(client, user.id, id);
    });
  }, 'marketer'),
];
