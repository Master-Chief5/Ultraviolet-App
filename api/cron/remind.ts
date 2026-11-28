/** GET /api/cron/remind — called by Vercel Cron (Authorization: Bearer $CRON_SECRET) — see api/_lib/handlers.ts. */
import { getDeps } from '../_lib/deps.js';
import { handleCron } from '../_lib/handlers.js';

export default {
  fetch(request: Request): Promise<Response> {
    return handleCron(request, getDeps());
  },
};
