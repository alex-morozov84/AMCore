import type { StaffAdmission } from '../core/auth/staff-admission.js'

/** Products may require a current grant in addition to the normal staff session checks. */
export const productStaffAdmission: StaffAdmission = { mode: 'authenticated' }
