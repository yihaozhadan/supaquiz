import { servePublicMedia } from '#lib/server/public-media.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params }) => servePublicMedia('video', params.uuid);
