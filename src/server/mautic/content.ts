import type {
  Asset, AssetInput, Category, CategoryInput, DynamicContent, DynamicContentInput, FocusItem,
  FocusItemInput, LandingPage, LandingPageInput, MarketingReport, MarketingReportData, Webhook,
  WebhookInput,
} from '../../contracts';
import { UpstreamError } from '../upstream';
import {
  flag, items, record, requiredId, service, total, toAsset, toCategory, toDynamicContent,
  toFocusItem, toLandingPage, toMarketingReportData, toWebhook, type ApiRecord,
} from './normalize';
import { maxPage, requiredText, validHttpUrl, cleanTriggers, stripHash, focusType, focusStyle, focusStyleOptions } from './helpers';
import type { Client } from './client';
import { isIP } from 'node:net';
import { isPublicAddress } from '../outbound';

// Mautic makes the eventual connection. Only an operator can register a complete,
// trusted endpoint. At deployment also restrict engine DNS, redirects and egress.
function engineTarget(raw: string, key: 'OWNVERO_CRM_MAUTIC_ASSETS' | 'OWNVERO_CRM_MAUTIC_HOOKS') {
  const url = new URL(validHttpUrl(raw, 'Enter an approved HTTPS destination.'));
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const approved = (process.env[key] ?? '').split(',').map(item => item.trim());
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
    !host.includes('.') || host.endsWith('.') || /\.(localhost|localdomain|local|internal|home\.arpa)$/.test(host) || (isIP(host) && !isPublicAddress(host)) ||
    !approved.includes(url.href)) {
    throw new UpstreamError(service, 400, `Use a trusted, direct HTTPS address approved in ${key}.`);
  }
  return url.href;
}

export function contentApi(client: Client) {
  const { focusOrigin, request, list, write, remove, reports } = client;
  return {
    /** Read-only review for operators. Never print a destination or fetch the remote target.
     * A truncated or shifting collection must not be reported as a successful inventory. */
    async destinationAudit() {
      type Kind = 'asset' | 'hook';
      const publicationValues = new Set<unknown>([true, false, 0, 1, '0', '1']);
      const review: { kind: Kind; id: number; enabled: boolean | null }[] = [];
      async function inspect(kind: Kind) {
        const key = kind + 's';
        const seen = new Set<number>();
        let expected: number | undefined;
        do {
          const response = await request(`/${key}?start=${seen.size}&limit=${maxPage}&orderBy=id&orderByDir=ASC`);
          const count = total(response);
          const rows = items(response[key]);
          expected ??= count;
          if (expected !== count || seen.size + rows.length > count || (!rows.length && seen.size < count)) {
            throw new UpstreamError(service, 502, 'Incomplete destination inventory. Retry when the engine is idle.');
          }
          for (const row of rows) {
            const id = requiredId(row.id);
            if (seen.has(id)) throw new UpstreamError(service, 502, 'Duplicate engine record. Retry the audit.');
            seen.add(id);
            if (kind === 'asset' && row.storageLocation === 'local' && !row.remotePath) continue;
            try {
              if (kind === 'asset') engineTarget(String(row.remotePath ?? ''), 'OWNVERO_CRM_MAUTIC_ASSETS');
              else engineTarget(String(row.webhookUrl ?? ''), 'OWNVERO_CRM_MAUTIC_HOOKS');
            } catch (error) {
              if (!(error instanceof UpstreamError && error.status === 400)) throw error;
              const enabled = publicationValues.has(row.isPublished) ? flag(row.isPublished) : null;
              review.push({ kind, id, enabled });
            }
          }
        } while (seen.size < expected);
        return seen.size;
      }
      return { assets: await inspect('asset'), hooks: await inspect('hook'), review };
    },

    async assets(): Promise<Asset[]> {
      return (await list('/assets', 'assets')).map(toAsset).sort((a, b) => a.title.localeCompare(b.title));
    },

    async createAsset(input: AssetInput): Promise<Asset> {
      const title = requiredText(input.title, 'Enter an asset title.');
      const remotePath = engineTarget(input.remotePath, 'OWNVERO_CRM_MAUTIC_ASSETS');
      try {
        return toAsset(await write('/assets/new', 'asset', 'POST', {
          title,
          description: input.description ?? '',
          storageLocation: 'remote',
          file: remotePath,
          isPublished: input.published ?? true,
        }));
      } catch (error) {
        if (error instanceof UpstreamError && error.status === 400) {
          throw new UpstreamError(service, 400, 'Enter a reachable, approved HTTPS file URL so its file type can be verified.');
        }
        throw error;
      }
    },

    async updateAsset(id: number, input: Partial<AssetInput>): Promise<Asset> {
      const payload: ApiRecord = {};
      if (input.title !== undefined) payload.title = requiredText(input.title, 'Enter an asset title.');
      if (input.description !== undefined) payload.description = input.description;
      if (input.remotePath !== undefined) {
        payload.storageLocation = 'remote';
        payload.file = engineTarget(input.remotePath, 'OWNVERO_CRM_MAUTIC_ASSETS');
      }
      if (input.published !== undefined) payload.isPublished = input.published;
      // Re-check inherited destinations even on partial updates. Always permit
      // disabling a previously approved destination without submitting its URL.
      const disabling = input.published === false && Object.keys(payload).length === 1;
      if (!disabling && input.remotePath === undefined) {
        const asset = await client.get('/assets', 'asset', id);
        if (requiredId(asset.id) !== id) throw new UpstreamError(service, 502);
        if (asset.storageLocation !== 'local' || asset.remotePath) {
          engineTarget(String(asset.remotePath ?? ''), 'OWNVERO_CRM_MAUTIC_ASSETS');
        }
      }
      try {
        return toAsset(await write(`/assets/${requiredId(id)}/edit`, 'asset', 'PATCH', payload));
      } catch (error) {
        if (error instanceof UpstreamError && error.status === 400) {
          throw new UpstreamError(service, 400, 'Enter a reachable, approved HTTPS file URL so its file type can be verified.');
        }
        throw error;
      }
    },

    async deleteAsset(id: number): Promise<void> {
      await remove(`/assets/${requiredId(id)}/delete`);
    },

    async pages(): Promise<LandingPage[]> {
      return (await list('/pages', 'pages')).map(toLandingPage).sort((a, b) => a.title.localeCompare(b.title));
    },

    async createPage(input: LandingPageInput): Promise<LandingPage> {
      const title = requiredText(input.title, 'Enter a landing page title.');
      return toLandingPage(await write('/pages/new', 'page', 'POST', {
        title,
        ...(input.alias !== undefined ? { alias: input.alias } : {}),
        metaDescription: input.metaDescription ?? '',
        customHtml: input.customHtml,
        template: 'blank',
        isPublished: input.published ?? true,
      }));
    },

    async updatePage(id: number, input: Partial<LandingPageInput>): Promise<LandingPage> {
      const payload: ApiRecord = {};
      if (input.title !== undefined) payload.title = requiredText(input.title, 'Enter a landing page title.');
      if (input.alias !== undefined) payload.alias = input.alias;
      if (input.metaDescription !== undefined) payload.metaDescription = input.metaDescription;
      if (input.customHtml !== undefined) payload.customHtml = input.customHtml;
      if (input.published !== undefined) payload.isPublished = input.published;
      return toLandingPage(await write(`/pages/${requiredId(id)}/edit`, 'page', 'PATCH', payload));
    },

    async deletePage(id: number): Promise<void> {
      await remove(`/pages/${requiredId(id)}/delete`);
    },

    async webhooks(): Promise<Webhook[]> {
      return (await list('/hooks', 'hooks')).map(toWebhook).sort((a, b) => a.name.localeCompare(b.name));
    },

    async webhookTriggers(): Promise<Record<string, unknown>> {
      const response = await request('/hooks/triggers');
      return record(response.triggers ?? response);
    },

    async createWebhook(input: WebhookInput): Promise<Webhook> {
      const name = requiredText(input.name, 'Enter a webhook name.');
      const webhookUrl = engineTarget(input.webhookUrl, 'OWNVERO_CRM_MAUTIC_HOOKS');
      const triggers = cleanTriggers(input.triggers);
      return toWebhook(await write('/hooks/new', 'hook', 'POST', {
        name,
        description: input.description ?? '',
        webhookUrl,
        triggers,
        isPublished: input.published ?? true,
      }));
    },

    async updateWebhook(id: number, input: Partial<WebhookInput>): Promise<Webhook> {
      const payload: ApiRecord = {};
      if (input.name !== undefined) payload.name = requiredText(input.name, 'Enter a webhook name.');
      if (input.description !== undefined) payload.description = input.description;
      if (input.webhookUrl !== undefined) payload.webhookUrl = engineTarget(input.webhookUrl, 'OWNVERO_CRM_MAUTIC_HOOKS');
      if (input.triggers !== undefined) payload.triggers = cleanTriggers(input.triggers);
      const disabling = input.published === false && !Object.keys(payload).length;
      if (!disabling && input.webhookUrl === undefined) {
        const hook = await client.get('/hooks', 'hook', id);
        if (requiredId(hook.id) !== id) throw new UpstreamError(service, 502);
        engineTarget(String(hook.webhookUrl ?? ''), 'OWNVERO_CRM_MAUTIC_HOOKS');
      }
      if (input.published !== undefined) payload.isPublished = input.published;
      return toWebhook(await write(`/hooks/${requiredId(id)}/edit`, 'hook', 'PATCH', payload));
    },

    async deleteWebhook(id: number): Promise<void> {
      await remove(`/hooks/${requiredId(id)}/delete`);
    },

    async categories(bundle?: string): Promise<Category[]> {
      const response = await request('/categories?limit=100');
      const target = bundle?.trim();
      return items(response.categories)
        .map(toCategory)
        .filter(category => !target || category.bundle === target)
        .sort((a, b) => a.title.localeCompare(b.title));
    },

    async createCategory(input: CategoryInput): Promise<Category> {
      const title = requiredText(input.title, 'Enter a category title.');
      const bundle = requiredText(input.bundle, 'Select a category bundle.');
      const color = stripHash(input.color ?? '') || '2457d6';
      return toCategory(await write('/categories/new', 'category', 'POST', {
        title,
        bundle,
        description: input.description ?? '',
        color,
        isPublished: input.published ?? true,
      }));
    },

    async updateCategory(id: number, input: Partial<CategoryInput>): Promise<Category> {
      const payload: ApiRecord = {};
      if (input.title !== undefined) payload.title = requiredText(input.title, 'Enter a category title.');
      if (input.bundle !== undefined) payload.bundle = requiredText(input.bundle, 'Select a category bundle.');
      if (input.description !== undefined) payload.description = input.description;
      if (input.color !== undefined) payload.color = stripHash(input.color);
      if (input.published !== undefined) payload.isPublished = input.published;
      return toCategory(await write(`/categories/${requiredId(id)}/edit`, 'category', 'PATCH', payload));
    },

    async deleteCategory(id: number): Promise<void> {
      await remove(`/categories/${requiredId(id)}/delete`);
    },

    async dynamicContents(): Promise<DynamicContent[]> {
      const response = await request('/dynamiccontents?limit=100');
      return items(response.dynamicContents)
        .map(toDynamicContent)
        .sort((a, b) => a.name.localeCompare(b.name));
    },

    async createDynamicContent(input: DynamicContentInput): Promise<DynamicContent> {
      const name = requiredText(input.name, 'Enter a dynamic content name.');
      const slotName = requiredText(input.slotName, 'Enter a dynamic content slot name.');
      return toDynamicContent(await write('/dynamiccontents/new', 'dynamicContent', 'POST', {
        name,
        slotName,
        content: input.content,
        isCampaignBased: input.isCampaignBased ?? true,
        isPublished: input.published ?? true,
      }));
    },

    async updateDynamicContent(id: number, input: Partial<DynamicContentInput>): Promise<DynamicContent> {
      const payload: ApiRecord = {};
      if (input.name !== undefined) payload.name = requiredText(input.name, 'Enter a dynamic content name.');
      if (input.slotName !== undefined) payload.slotName = requiredText(input.slotName, 'Enter a dynamic content slot name.');
      if (input.content !== undefined) payload.content = input.content;
      if (input.isCampaignBased !== undefined) payload.isCampaignBased = input.isCampaignBased;
      if (input.published !== undefined) payload.isPublished = input.published;
      return toDynamicContent(await write(`/dynamiccontents/${requiredId(id)}/edit`, 'dynamicContent', 'PATCH', payload));
    },

    async deleteDynamicContent(id: number): Promise<void> {
      await remove(`/dynamiccontents/${requiredId(id)}/delete`);
    },

    async focusItems(): Promise<FocusItem[]> {
      const response = await request('/focus?limit=100');
      const origin = focusOrigin();
      return items(response.focus)
        .map(entry => toFocusItem(entry, origin))
        .sort((a, b) => a.name.localeCompare(b.name));
    },

    async createFocusItem(input: FocusItemInput): Promise<FocusItem> {
      const name = requiredText(input.name, 'Enter a focus item name.');
      const type = focusType(input.type);
      const style = focusStyle(input.style);
      return toFocusItem(await write('/focus/new', 'focus', 'POST', {
        name,
        description: input.description ?? '',
        type,
        style,
        htmlMode: 'basic',
        ...(type === 'form' && input.formId ? { form: requiredId(input.formId) } : {}),
        isPublished: input.published ?? true,
        properties: {
          animate: 1,
          when: input.when ?? 'immediately',
          [style]: focusStyleOptions(style),
          content: {
            headline: input.headline ?? name,
            tagline: input.tagline ?? '',
            link_text: input.linkText ?? '',
            link_url: input.linkUrl ?? '',
            link_new_window: 0,
          },
          colors: {
            primary: stripHash(input.primaryColor ?? '2457d6') || '2457d6',
            text: stripHash(input.textColor ?? '111827') || '111827',
            button: stripHash(input.buttonColor ?? '2457d6') || '2457d6',
            button_text: stripHash(input.buttonTextColor ?? 'ffffff') || 'ffffff',
          },
        },
      }), focusOrigin());
    },

    async updateFocusItem(id: number, input: Partial<FocusItemInput>): Promise<FocusItem> {
      const payload: ApiRecord = {};
      const properties: ApiRecord = {};
      if (input.name !== undefined) payload.name = requiredText(input.name, 'Enter a focus item name.');
      if (input.description !== undefined) payload.description = input.description;
      if (input.type !== undefined) payload.type = focusType(input.type);
      if (input.style !== undefined) {
        const style = focusStyle(input.style);
        payload.style = style;
        properties[style] = focusStyleOptions(style);
      }
      if (input.formId !== undefined) payload.form = input.formId === null ? null : requiredId(input.formId);
      if (input.published !== undefined) payload.isPublished = input.published;
      if (input.when !== undefined) properties.when = input.when;

      const content: ApiRecord = {};
      if (input.headline !== undefined) content.headline = input.headline;
      if (input.tagline !== undefined) content.tagline = input.tagline;
      if (input.linkText !== undefined) content.link_text = input.linkText;
      if (input.linkUrl !== undefined) content.link_url = input.linkUrl;
      if (Object.keys(content).length) properties.content = content;

      const colors: ApiRecord = {};
      if (input.primaryColor !== undefined) colors.primary = stripHash(input.primaryColor);
      if (input.textColor !== undefined) colors.text = stripHash(input.textColor);
      if (input.buttonColor !== undefined) colors.button = stripHash(input.buttonColor);
      if (input.buttonTextColor !== undefined) colors.button_text = stripHash(input.buttonTextColor);
      if (Object.keys(colors).length) properties.colors = colors;

      if (Object.keys(properties).length) payload.properties = properties;
      return toFocusItem(await write(`/focus/${requiredId(id)}/edit`, 'focus', 'PATCH', payload), focusOrigin());
    },

    async deleteFocusItem(id: number): Promise<void> {
      await remove(`/focus/${requiredId(id)}/delete`);
    },

    reports,

    async report(id: number, limit = 50): Promise<MarketingReportData> {
      const reportId = requiredId(id);
      if (!Number.isSafeInteger(limit) || limit < 1) {
        throw new UpstreamError(service, 400, 'Choose a valid report row limit.');
      }
      const [response, allReports] = await Promise.all([
        request(`/reports/${reportId}?limit=${limit}`),
        reports().catch(() => [] as MarketingReport[]),
      ]);
      const meta = allReports.find(entry => entry.id === reportId);
      return toMarketingReportData(response, reportId, meta);
    },
  };
}
