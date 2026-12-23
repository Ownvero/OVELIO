export const prospectSources = {
  supplied: 'Provided by the company', licensed: 'Licensed directory',
  register: 'Permitted public register', ownvero_leads: 'Authorised Ownvero Leads export',
};
export const prospectStates = {
  ready: 'Ready', unconfirmed: 'Check CRM', imported: 'In CRM', suppressed: 'Suppressed',
};

export type ProspectEvidence = {
  source: keyof typeof prospectSources; reference: string; rights: string; recordedAt: string;
};

export type Prospect = {
  id: string; name: string; domain: string; industry: string; country: string; city: string;
  version: number; companyId: number | null; status: keyof typeof prospectStates;
  evidence: ProspectEvidence[];
};

export type ProspectPage = { items: Prospect[]; total: number };
