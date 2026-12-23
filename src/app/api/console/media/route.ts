import type { MediaItem } from '@/contracts';
import { recordActivity } from '@/server/activity';
import { rateLimit, requireUser } from '@/server/auth';
import { assertOrigin, logError } from '@/server/config';
import { assertPreviewOrigin, devPreviewMediaList, isDevPreviewMode } from '@/server/dev-preview';
import { json, respondError } from '@/server/http';
import { listmonk } from '@/server/listmonk';
import { listMedia, saveMedia, uploadedMedia } from '@/server/media';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Ownvero CRM's own media store first, then the newsletter engine's existing media (the preview's sample stand-in). */
export async function GET() {
  try {
    await requireUser('marketer');
    let engine: MediaItem[] = [];
    if (isDevPreviewMode()) engine = devPreviewMediaList();
    else {
      try {
        engine = await listmonk.media();
      } catch (error) {
        // The store's files stay usable while the newsletter engine is unavailable.
        logError('console-media-engine', error);
      }
    }
    return json([...await listMedia(), ...engine]);
  } catch (error) {
    return respondError('console-media', error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser('marketer');
    if (isDevPreviewMode()) assertPreviewOrigin(request);
    else {
      assertOrigin(request);
      await rateLimit('console:media:' + user.id, 30, 60);
    }
    const item = await saveMedia({ ...await uploadedMedia(request), uploadedBy: user.id });
    if (!isDevPreviewMode()) await recordActivity('Media file uploaded', '/marketing/media');
    return json(item, 201);
  } catch (error) {
    return respondError('console-media', error);
  }
}
