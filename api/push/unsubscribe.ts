/** POST /api/push/unsubscribe { endpoint } → { ok } (idempotent) — see api/_lib/handlers.ts. */
import { getDeps } from '../_lib/deps.js';
import { handleUnsubscribe } from '../_lib/handlers.js';

export default {
  fetch(request: Request): Promise<Response> {
    return handleUnsubscribe(request, getDeps());
  },
};
