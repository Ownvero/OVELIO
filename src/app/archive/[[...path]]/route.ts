import { newsletterView } from '@/server/studio/public-archive';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  return newsletterView(request);
}
