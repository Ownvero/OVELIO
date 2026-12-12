// Only explicitly mapped columns travel to the server.
export const dealImportLimit = 250;
export type DealImportRow = {
  name: string; email: string; stage: string;
  amount?: string; expectedCloseDate?: string; currency?: string; probability?: string;
};

export type DealImportInput = {
  fileName: string; pipelineId: string;
  stages: { from: string; to: string }[];
  rows: DealImportRow[];
};

export type DealImportPreview = {
  id: string | null;
  issues: { row: number; message: string }[];
  items: {
    row: number; name: string; stage: string; email: string; contact: string; amount: number;
    currency: string; expectedCloseDate: string | null; probability: number;
  }[];
};

export type DealImportBatch = {
  id: string; fileName: string; pipeline: string; count: number; committedAt: string;
  reversedAt: string | null; archived: number; skippedRows: number[];
};
