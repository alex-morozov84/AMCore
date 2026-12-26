import { PRODUCT_ADMIN_CONFIG } from '@amcore/shared'

import type { Prisma } from '../../generated/prisma/client.js'
import { productStaffAdmission } from '../../product/staff-admission.js'

export type StaffAdmission =
  | { mode: 'authenticated' }
  | { mode: 'restricted'; check(db: Prisma.TransactionClient, userId: string): Promise<boolean> }

export function assertStaffPlacement(
  placement = PRODUCT_ADMIN_CONFIG.mode,
  policy = productStaffAdmission
): void {
  if (policy.mode === 'authenticated') return
  if (policy.mode !== 'restricted' || typeof policy.check !== 'function')
    throw new Error(
      'Invalid staff admission policy. Supply a restricted check or restore the previous build.'
    )
  if (placement !== 'host')
    throw new Error(
      'Restricted staff admission requires product-admin mode host. Configure a separate admin host and rebuild.'
    )
}

/** Read current authority through the caller's client, including inside the write transaction. */
export async function staffAccess(
  db: Prisma.TransactionClient,
  userId: string
): Promise<'allowed' | 'denied' | 'unavailable'> {
  if (productStaffAdmission.mode === 'authenticated') return 'allowed'
  try {
    return (await productStaffAdmission.check(db, userId)) === true ? 'allowed' : 'denied'
  } catch {
    return 'unavailable'
  }
}
