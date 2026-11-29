/** GET | PUT | DELETE /api/cloud/sync — this account's sync document — see api/_lib/cloud/handlers.ts. */
import { getCloudDeps } from '../_lib/cloud/deps.js';
import { handleCloudSync } from '../_lib/cloud/handlers.js';

export default {
  fetch(request: Request): Promise<Response> {
    return handleCloudSync(request, getCloudDeps());
  },
};
