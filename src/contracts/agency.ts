export const stages = ['Lead','Onboarding','Active','Paused','Offboarding','Archived'] as const;
export const healthOptions = ['Unrated','Healthy','Watch','Escalated'] as const;
export const taskKinds = ['Task','Milestone','Campaign','Deliverable'] as const;
export type Finances = {
  received: number; net: number; outstanding: number; labour: number; advertising: number; expense: number; profit: number;
};
export type Client = {
  id: string; name: string; revision: number; access: 'owner' | 'employee' | 'contractor'; stage: typeof stages[number];
  currency: string; origin: string | null; health: typeof healthOptions[number] | null; renewal: string | null; objective: string | null;
  hourly: number | null; finances: Finances | null; open: number; overdue: number; campaigns: number; projects: number; next: string | null;
};
export type Person = { id: string; name: string };
export type Portfolio = {
  clients: Client[]; links: { id: string; label: string; origin: string }[]; admin: boolean;
  workload: (Person & { capacity: number | null; planned: number; minutes: number; tasks: number })[];
};
export type Task = {
  id: string; project: string; title: string; assignee: string; person: string; due: string; kind: typeof taskKinds[number];
  estimate: number; minutes: number; blocked: boolean; done: boolean; overdue: boolean; dependency: string | null;
};
export type ClientBoard = {
  client: Client;
  members: (Person & { access: 'employee' | 'contractor'; hourly: number })[];
  colleagues: Person[];
  tasks: Task[];
  invoices: { number: string; status: string; paid: number; outstanding: number; recipient: string | null }[];
  costs: { id: string; category: string; note: string; amount: number }[];
  history: { action: string; date: string; actor: string | null }[];
  reviews: { id: string; task: string; body: string; version: number; decision: string | null; feedback: string; number: string }[];
};
