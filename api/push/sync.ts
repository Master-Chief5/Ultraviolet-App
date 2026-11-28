/** POST /api/push/sync { endpoint, prefs?, state } → { ok } | 404 — see api/_lib/handlers.ts. */
import { getDeps } from '../_lib/deps.js';
import { handleSync } from '../_lib/handlers.js';

export default {
  fetch(request: Request): Promise<Response> {
    return handleSync(request, getDeps());
  },
};
