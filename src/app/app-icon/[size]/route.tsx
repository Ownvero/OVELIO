import { ImageResponse } from 'next/og';
import { crmIcon } from '../icon-data';

export function generateStaticParams() {
  return [{ size: '192' }, { size: '512' }];
}

export async function GET(_request: Request, { params }: { params: Promise<{ size: string }> }) {
  const { size } = await params;
  if (size !== '192' && size !== '512') return new Response(null, { status: 404 });
  const width = Number(size);
  return new ImageResponse(
    // eslint-disable-next-line @next/next/no-img-element -- rendered to a PNG by ImageResponse, not in a page
    <img src={crmIcon} width={width} height={width} alt="" />,
    { width, height: width },
  );
}
