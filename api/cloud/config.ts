/** GET /api/cloud/config → { enabled, googleClientId } — see api/_lib/cloud/handlers.ts. */
import { getCloudDeps } from '../_lib/cloud/deps.js';
import { handleCloudConfig } from '../_lib/cloud/handlers.js';

export default {
  fetch(request: Request): Promise<Response> {
    return handleCloudConfig(request, getCloudDeps());
  },
};
