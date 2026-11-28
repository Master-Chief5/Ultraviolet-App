/** POST /api/push/test { endpoint } → { ok } after a real test push — see api/_lib/handlers.ts. */
import { getDeps } from '../_lib/deps.js';
import { handleTest } from '../_lib/handlers.js';

export default {
  fetch(request: Request): Promise<Response> {
    return handleTest(request, getDeps());
  },
};
