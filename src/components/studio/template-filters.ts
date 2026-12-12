// Shared gallery and draft matching. The index stores text only while its source catalogue is reachable.
import type { EmailCatalogue, EmailTemplateSummary } from '@/contracts/studio';

export type TemplateFilters = { industry: string; useCase: string; layout: string; query: string; favouritesOnly: boolean; marketingOnly?: boolean };
const searchable = new WeakMap<EmailTemplateSummary, string>();
function searchText(item: EmailTemplateSummary) {
  let value = searchable.get(item);
  if (!value) {
    value = [item.name, item.category, item.description, item.subject, item.preheader, item.industry, item.useCase, ...(item.tags ?? [])].join(' ').toLowerCase();
    searchable.set(item, value);
  }
  return value;
}

export function filterTemplates(items: EmailTemplateSummary[], filters: TemplateFilters, favourites: string[] = []): EmailTemplateSummary[] {
  const terms = filters.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const keys = filters.favouritesOnly ? new Set(favourites) : undefined;
  return items.filter(item => (filters.industry === 'all' || item.industry === filters.industry)
    && (filters.useCase === 'all' || item.useCase === filters.useCase)
    && (filters.layout === 'all' || item.layout === filters.layout)
    && (!filters.marketingOnly || item.marketing)
    && (!keys || keys.has(item.key))
    && terms.every(term => searchText(item).includes(term)));
}

const goals: Record<string, string> = {
  'editorial-newsletter': 'Share a newsletter', 'company-update': 'Update customers', announcement: 'Make an announcement',
  offer: 'Promote an offer', launch: 'Launch a product', event: 'Promote an event', onboarding: 'Welcome subscribers',
  retention: 'Bring customers back', 'lead-nurture': 'Nurture leads', 'sales-follow-up': 'Follow up on a conversation',
};

export type DraftSearch = Pick<TemplateFilters, 'industry' | 'useCase' | 'query' | 'favouritesOnly'> & { category: string };
export const allDraftTemplates: DraftSearch = { industry: 'all', useCase: 'all', category: 'all', query: '', favouritesOnly: false };

/** Each choice shows how many designs would remain after changing it, given the other filters. */
export function matchDraftTemplates(catalogue: EmailCatalogue | undefined, filters: DraftSearch, favourites: string[]) {
  const available = (catalogue?.items ?? []).filter(item => item.marketing);
  const candidates = filterTemplates(available, {
    layout: 'all', industry: 'all', useCase: 'all', query: filters.query, favouritesOnly: filters.favouritesOnly,
  }, favourites);
  const choices = {
    category: [...new Set(available.map(item => item.category))].sort().map(key => ({ key, label: key })),
    useCase: catalogue?.useCases.filter(({ key }) => key !== 'transactional') ?? [],
    industry: catalogue?.industries ?? [],
  };
  type Facet = keyof typeof choices;
  function matches(item: EmailTemplateSummary, except?: Facet) {
    return (except === 'category' || filters.category === 'all' || filters.category === item.category)
      && (except === 'industry' || filters.industry === 'all' || filters.industry === item.industry)
      && (except === 'useCase' || filters.useCase === 'all' || filters.useCase === item.useCase);
  }
  function options(field: Facet, all: string) {
    const counts = new Map<string, number>();
    for (const item of candidates) {
      const key = item[field];
      if (key && matches(item, field)) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [{ value: 'all', label: all }, ...choices[field].map(({ key, label }) => {
      const count = counts.get(key) ?? 0;
      const name = field === 'useCase' ? goals[key] ?? label : label;
      return { value: key, label: name, description: `${count} ${count === 1 ? 'template' : 'templates'}`, disabled: !count && filters[field] !== key };
    })];
  }
  const starred = new Set(favourites);
  return {
    templates: candidates.filter(item => matches(item)), favouriteCount: available.filter(item => starred.has(item.key)).length,
    categories: options('category', 'All categories'), goals: options('useCase', 'All goals'), industries: options('industry', 'All industries'),
  };
}
