/** GET /api/push/config → { enabled, publicKey } — see api/_lib/handlers.ts. */
import { getDeps } from '../_lib/deps.js';
import { handleConfig } from '../_lib/handlers.js';

export default {
  fetch(request: Request): Promise<Response> {
    return handleConfig(request, getDeps());
  },
};
