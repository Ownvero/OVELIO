import { ImageResponse } from 'next/og';

export function generateStaticParams() {
  return [{ size: '192' }, { size: '512' }];
}

export async function GET(_request: Request, { params }: { params: Promise<{ size: string }> }) {
  const { size } = await params;
  if (size !== '192' && size !== '512') return new Response(null, { status: 404 });
  const width = Number(size);
  return new ImageResponse(
    <div style={{ width: '100%', height: '100%', background: '#114539', display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
      <div style={{ width: '62%', height: '62%', borderRadius: '50%', border: Math.round(width / 9) + 'px solid #c6f7db', borderTopColor: '#ffffff', transform: 'rotate(33deg)' }} />
    </div>,
    { width, height: width },
  );
}
