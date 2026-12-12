// The template gallery's filter (workstream E), kept free of UI imports so it can be unit tested.
import type { EmailTemplateSummary } from '@/contracts/studio';

export type TemplateFilters = { industry: string; useCase: string; layout: string; query: string; favouritesOnly: boolean; marketingOnly?: boolean };

/** The gallery's filter, exported for tests: every active filter must match; search covers name, description and tags. */
export function filterTemplates(items: EmailTemplateSummary[], filters: TemplateFilters, favourites: string[] = []): EmailTemplateSummary[] {
  const terms = filters.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter(item => (filters.industry === 'all' || item.industry === filters.industry)
    && (filters.useCase === 'all' || item.useCase === filters.useCase)
    && (filters.layout === 'all' || item.layout === filters.layout)
    && (!filters.marketingOnly || item.marketing)
    && (!filters.favouritesOnly || favourites.includes(item.key))
    && terms.every(term => `${item.name} ${item.category} ${item.description} ${item.subject} ${item.preheader} ${item.industry ?? ''} ${item.useCase ?? ''} ${(item.tags ?? []).join(' ')}`.toLowerCase().includes(term)));
}
