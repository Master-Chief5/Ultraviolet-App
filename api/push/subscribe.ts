/** POST /api/push/subscribe { subscription, prefs, state } → { ok, id } — see api/_lib/handlers.ts. */
import { getDeps } from '../_lib/deps.js';
import { handleSubscribe } from '../_lib/handlers.js';

export default {
  fetch(request: Request): Promise<Response> {
    return handleSubscribe(request, getDeps());
  },
};
