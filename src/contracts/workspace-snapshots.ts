export const assetTypes = ['pipeline', 'form', 'page', 'funnel', 'flow', 'email', 'overview'] as const;
export type AssetType = typeof assetTypes[number];
export const assetLabels: Record<AssetType, string> = {
  pipeline: 'Pipeline rules', form: 'Form structure', page: 'Page template', funnel: 'Funnel and page templates',
  flow: 'Workflow template', email: 'Email template', overview: 'My Overview layout',
};
export type SnapshotCatalogue = {
  options: Record<AssetType, { id: string; name: string }[]>;
  history: { id: string; applied: string; rolledBack: string | null; selection: AssetType[] }[];
};
export type SnapshotPlan = {
  status: 'ready' | 'created' | 'unchanged'; id?: string; fingerprint?: string; selection: AssetType[];
  summary: string[];
};
