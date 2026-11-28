/** POST /api/cloud/auth — Google sign-in, app code exchange, token refresh — see api/_lib/cloud/handlers.ts. */
import { getCloudDeps } from '../_lib/cloud/deps.js';
import { handleCloudAuth } from '../_lib/cloud/handlers.js';

export default {
  fetch(request: Request): Promise<Response> {
    return handleCloudAuth(request, getCloudDeps());
  },
};
