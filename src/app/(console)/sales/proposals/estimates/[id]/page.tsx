import { DealEstimates } from '@/components/revenue/estimates';

export const metadata = { title: 'Estimates' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <DealEstimates id={(await params).id} />;
}
