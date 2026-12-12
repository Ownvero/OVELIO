import { SalesTasks } from '@/components/crm/tasks';
import { taskViews } from '@/contracts/crm';

export const metadata = { title: 'Tasks' };

export default async function Page({ searchParams }: { searchParams: Promise<{ create?: string; task?: string; view?: string }> }) {
  const params = await searchParams;
  const task = params.task && /^[0-9a-f-]{36}$/.test(params.task) ? params.task : undefined;
  const view = taskViews.find(view => view === params.view) ?? 'mine';
  return <SalesTasks initialView={view} initialCreate={params.create === 'task'} initialTask={task} />;
}
