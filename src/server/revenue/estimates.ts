// A25. The immutable estimate is private to the deal. Conversion creates one ordinary unsent quotation.
import { z } from 'zod';
import type { User } from '@/contracts';
import type { Estimate, EstimateBook } from '@/contracts/revenue';
import { priceLine, totals } from '@/contracts/revenue';
import { AppError } from '../config';
import { lockEditScope } from '../crm/record-access';
import { atomic, type Sql } from '../db';
import { audit } from '../events';
import { readBody } from '../http';
import { requestVisible, route } from '../crm/record-route';
import { dealLines, loadProduct, priceIn } from './catalog';
import { addDays } from './invoices';
import { createQuoteFromDeal, updateQuote } from './quotes';
import { currency, lineSchema, revenueSettings, uuid } from './shared';

const document = z.strictObject({
  currency, title: z.string().trim().min(1).max(200), introduction: z.string().trim().max(8000).default(''),
  validUntil: z.iso.date(), lines: z.array(lineSchema).min(1).max(100),
});
const version = z.strictObject({ revision: z.number().int().positive() });
const patch = document.extend(version.shape);
type Party = { contact_id: string | null; company_id: string | null };
type Opportunity = Party & { name: string; currency: string; amount: string; client: string; open: boolean; today: string };

async function opportunity(sql: Sql, actor: User, id: string) {
  const initial = (await sql.query<Party>('SELECT contact_id,company_id FROM deals WHERE id=$1',[id])).rows[0];
  if (!initial) throw new AppError(404,'Deal not found.');
  await lockEditScope(sql,actor,{ dealId: id, contactId: Number(initial.contact_id), companyId: Number(initial.company_id) });
  const current = (await sql.query<Opportunity>(`SELECT name,currency,amount,contact_id,company_id,
    coalesce(nullif(company_name,''),contact_name) AS client, status='open' AND archived_at IS NULL AS open,
    (now() AT TIME ZONE 'UTC')::date AS today FROM deals WHERE id=$1`, [id])).rows[0];
  if (current.contact_id !== initial.contact_id || current.company_id !== initial.company_id) {
    throw new AppError(409, 'The customer changed. Reload the deal.');
  }
  return current;
}

async function records(sql: Sql, dealId: string, estimateId?: string) {
  return (await sql.query<Estimate>(`SELECT e.id,'EST-' || e.number AS number,e.revision,e.currency,e.quote_id AS "quoteId",
    CASE WHEN e.quote_id IS NOT NULL THEN 'Converted' WHEN e.archived_at IS NOT NULL THEN 'Archived'
         WHEN v.valid_until < (now() AT TIME ZONE 'UTC')::date THEN 'Expired' ELSE 'Open' END AS status,
    (SELECT jsonb_agg(jsonb_build_object('revision',h.revision,'title',h.title,'introduction',h.introduction,
      'lines',h.lines,'total',h.total,'validUntil',h.valid_until,'savedAt',h.saved_at) ORDER BY h.revision DESC)
      FROM rev_estimate_versions h WHERE h.estimate_id=e.id) AS versions
    FROM rev_estimates e JOIN rev_estimate_versions v ON v.estimate_id=e.id AND v.revision=e.revision
    WHERE e.deal_id=$1 AND NOT EXISTS (SELECT 1 FROM rev_estimate_versions prior
      WHERE prior.estimate_id=e.id AND NOT ${requestVisible({ contactId: 'prior.contact_id', companyId: 'prior.company_id' })})
      AND ($2::uuid IS NULL OR e.id=$2) ORDER BY e.number DESC`, [dealId,estimateId ?? null])).rows;
}

function book(actor: User, dealId: string): Promise<EstimateBook> {
  return atomic(async sql => {
    const deal = await opportunity(sql,actor,dealId);
    const lines = await dealLines(dealId,sql);
    if (!lines.length && Number(deal.amount)>0) lines.push(priceLine({ name: deal.name, quantity: 1, unitPrice: Number(deal.amount) }));
    return { name: deal.name, currency: deal.currency, client: deal.client, open: deal.open, lines,
      validUntil: addDays((await revenueSettings(sql)).quoteValidityDays), items: await records(sql,dealId) };
  });
}

async function existing(sql: Sql, dealId: string, id: string, revision: number) {
  const row = (await sql.query<{ revision: number; archived_at: Date | null; quote_id: string | null; currency: string }>(
    `SELECT revision,archived_at,quote_id,currency FROM rev_estimates e WHERE deal_id=$1 AND id=$2
      AND NOT EXISTS (SELECT 1 FROM rev_estimate_versions prior
        WHERE prior.estimate_id=e.id AND NOT ${requestVisible({ contactId: 'prior.contact_id', companyId: 'prior.company_id' })}) FOR UPDATE`,[dealId,id])).rows[0];
  if (!row) throw new AppError(404,'Estimate not found.');
  if (row.revision !== revision) throw new AppError(409,'This estimate changed. Review the latest version.');
  return row;
}

function save(actor: User, dealId: string, input: z.infer<typeof document>, prior?: { id: string; revision: number }) {
  return atomic(async sql => {
    const deal = await opportunity(sql,actor,dealId);
    const old = prior && await existing(sql,dealId,prior.id,prior.revision);
    if (old?.quote_id || old?.archived_at || !deal.open) throw new AppError(409,'This estimate or deal is closed.');
    if (input.currency !== deal.currency || (old && old.currency !== deal.currency)) throw new AppError(409,'Check the deal currency. Archive outdated estimates before starting again.');
    if (input.validUntil < deal.today) throw new AppError(400,'Choose a current or future validity date.');
    const lines = input.lines.map(line => priceLine(line));
    const ids = [...new Set(lines.map(l => l.productId).filter((v): v is string => !!v))];
    if (ids.length) {
      await sql.query('SELECT id FROM rev_products WHERE id=ANY($1::uuid[]) ORDER BY id FOR SHARE',[ids]);
      for (const id of ids) {
        const product = await loadProduct(id,sql);
        const price = priceIn(product,deal.currency);
        if (product.archived || price == null || lines.some(l => l.productId===id && (l.unitPrice !== price || l.billing !== product.billing))) {
          throw new AppError(409,'The catalogue price or billing changed. Re-add the product or use a custom line.');
        }
      }
    }
    const sum = totals(lines);
    if (!(sum.total>0 && sum.total<1e12 && sum.subtotal<1e12)) throw new AppError(400,'Choose a positive total within the invoice limit.');
    const revision = (prior?.revision ?? 0) + 1;
    const id = prior?.id ?? (await sql.query<{id:string}>(`INSERT INTO rev_estimates(deal_id,currency,created_by) VALUES ($1,$2,$3)
      ON CONFLICT DO NOTHING RETURNING id`, [dealId,deal.currency,actor.id])).rows[0]?.id;
    if (!id) throw new AppError(409,'Review the open estimate before creating another.');
    await sql.query(`INSERT INTO rev_estimate_versions(estimate_id,revision,title,introduction,lines,total,valid_until,contact_id,company_id,saved_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [id,revision,input.title,input.introduction,JSON.stringify(lines),sum.total,input.validUntil,deal.contact_id,deal.company_id,actor.id]);
    if (prior) await sql.query('UPDATE rev_estimates SET revision=$2 WHERE id=$1',[id,revision]);
    await audit(actor.id,prior ? 'estimate.revise' : 'estimate.create','estimate',id,'Version ' + revision,sql);
    return (await records(sql,dealId,id))[0];
  });
}

function finish(actor: User, dealId: string, id: string, revision: number, archive: boolean) {
  return atomic(async sql => {
    const deal = await opportunity(sql,actor,dealId);
    const item = await existing(sql,dealId,id,revision);
    if (!archive && item.quote_id) return { quoteId: item.quote_id };
    if (item.archived_at || item.quote_id) throw new AppError(409,'This estimate is closed.');
    if (archive) {
      await sql.query('UPDATE rev_estimates SET archived_at=now() WHERE id=$1',[id]);
      await audit(actor.id,'estimate.archive','estimate',id,'Version ' + revision,sql);
      return { archived: true };
    }
    if (!deal.open || item.currency !== deal.currency) throw new AppError(409,'Check the deal status and currency.');
    const party = (await sql.query<Party>('SELECT contact_id,company_id FROM rev_estimate_versions WHERE estimate_id=$1 AND revision=$2',[id,revision])).rows[0];
    if (party.contact_id !== deal.contact_id || party.company_id !== deal.company_id) throw new AppError(409,'The customer changed. Review and save a new version.');
    const estimate = (await records(sql,dealId,id))[0];
    if (estimate.status === 'Expired') throw new AppError(409,'The estimate expired. Review its prices and save a new version.');
    const snapshot = estimate.versions[0];
    const draft = await createQuoteFromDeal(dealId,actor.id);
    const result = await updateQuote(draft.id,{ title: snapshot.title, intro: snapshot.introduction, lines: snapshot.lines,
      validUntil: snapshot.validUntil },actor.id);
    if (result.totals.total !== snapshot.total) throw new AppError(409,'Totals changed. Review the estimate before converting.');
    await sql.query('UPDATE rev_estimates SET quote_id=$2 WHERE id=$1',[id,draft.id]);
    await audit(actor.id,'estimate.convert','estimate',id,'Version ' + revision + ' · ' + draft.number,sql);
    return { quoteId: draft.id };
  });
}

const path = /^revenue\/deals\/([0-9a-f-]{36})\/estimates$/;
export const estimateEndpoints = [
  route('GET',path,({user,params}) => book(user,uuid.parse(params[0])),'marketer'),
  route('POST',path,async ({user,params,request}) => save(user,uuid.parse(params[0]),await readBody(request,document)),'marketer'),
  route('PATCH',/^revenue\/deals\/([0-9a-f-]{36})\/estimates\/([0-9a-f-]{36})$/,async ({user,params,request}) => {
    const input = await readBody(request,patch);
    return save(user,uuid.parse(params[0]),input,{ id: uuid.parse(params[1]), revision: input.revision });
  },'marketer'),
  route('POST',/^revenue\/deals\/([0-9a-f-]{36})\/estimates\/([0-9a-f-]{36})\/(convert|archive)$/,async ({user,params,request}) =>
    finish(user,uuid.parse(params[0]),uuid.parse(params[1]),(await readBody(request,version)).revision,params[2]==='archive'),'marketer'),
];
