import { PortfolioView } from '@/components/agency/portfolio';
import { ClientView } from '@/components/agency/client';

export const metadata = { title: 'Agency' };

export default async function Page({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const { client } = await searchParams;
  return client && typeof client === 'string' && /^[a-f0-9-]{36}$/.test(client)
    ? <ClientView key={client} id={client} /> : <PortfolioView />;
}
