import Papa from 'papaparse';
import { dealImportLimit, type DealImportRow } from '@/contracts/deal-imports';

export type Mapping = Partial<Record<keyof DealImportRow, string>>;
export type Sheet = { fileName: string; headers: string[]; data: string[][] };

export const columns: { field: keyof DealImportRow; label: string; aliases?: string[]; optional?: boolean }[] = [
  { field: 'name', label: 'Deal name', aliases: ['Name', 'Deal', 'Opportunity', 'Opportunity name'] },
  { field: 'email', label: 'Contact email', aliases: ['Email', 'Email address'] },
  { field: 'stage', label: 'Stage', aliases: ['Pipeline stage', 'Deal stage'] },
  { field: 'amount', label: 'Value', aliases: ['Amount', 'Deal value'], optional: true },
  { field: 'currency', label: 'Currency', optional: true },
  { field: 'expectedCloseDate', label: 'Expected close', aliases: ['Expected close date', 'Close date'], optional: true },
  { field: 'probability', label: 'Probability %', aliases: ['Probability', 'Win probability'], optional: true },
];

const normalise = (value: string) => value.toLowerCase().replace(/[_-]+/g, ' ').trim();

export function parseDealSheet(fileName: string, csv: string): { sheet: Sheet; mapping: Mapping } {
  if (csv.length > 2_000_000) throw new Error('Reduce the sheet to 2 MB before importing.');
  const result = Papa.parse<string[]>(csv, { skipEmptyLines: 'greedy', preview: dealImportLimit + 2 });
  if (result.errors.length || result.data.length < 2) throw new Error('Include a header row and at least one deal in a valid CSV or worksheet.');
  const [titles, ...data] = result.data;
  if (data.length > dealImportLimit) throw new Error(`Split the file into groups of up to ${dealImportLimit} deals.`);
  const headers = titles.map(value => value.trim());
  if (headers.length > 100 || headers.some(value => !value || value.length > 100) || new Set(headers.map(normalise)).size !== headers.length) {
    throw new Error('Use up to 100 unique column names, each 1–100 characters long.');
  }
  if (data.some(row => row.length !== headers.length)) throw new Error('Give every row the same number of columns as the header.');
  const mapping: Mapping = {};
  for (const { field, label, aliases = [] } of columns) {
    const names = [label, ...aliases].map(normalise);
    const matches = headers.filter(header => names.includes(normalise(header)));
    if (matches.length === 1) mapping[field] = matches[0];
  }
  return { sheet: { fileName, headers, data }, mapping };
}

export function mappedDeals(sheet: Sheet, mapping: Mapping): DealImportRow[] {
  const selected = Object.values(mapping).filter(Boolean);
  if (new Set(selected).size !== selected.length) throw new Error('Choose a different source column for each field.');
  return sheet.data.map(values => {
    const get = (field: keyof DealImportRow) => values[sheet.headers.indexOf(mapping[field] || '')]?.trim() || '';
    return {
      name: get('name'), email: get('email'), stage: get('stage'), amount: get('amount'), currency: get('currency'),
      expectedCloseDate: get('expectedCloseDate'), probability: get('probability'),
    };
  });
}
