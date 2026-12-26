import { z } from 'zod'

import { accessFlag } from './product-access.js'

/** Account signup and organization creation are independent deployment policies. */
export const organizationsEnv = z.object({
  ORG_SELF_SERVICE_CREATION_ENABLED: accessFlag('organizationCreation'),
})
