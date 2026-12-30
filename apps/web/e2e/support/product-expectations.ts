// Approved outcomes on the ordinary E2E stand. Never copy them from runtime policy.
export const publicSignup = true
export const selfServiceCreation = true
export const colleagueCanUseAdmin = true

// Fixture inputs are independent of each other and of the access policies above.
export const ordinaryAccount = { emailVerified: true }
export const threeHostAccount = { emailVerified: false }

// The closed creation scenario starts with either no membership or one known ADMIN membership.
export const closedCreationHasMembership = false

export type StaffMembership = { userId: string; organizationId: string }

// A restricted host can provision a current grant here for this test account only.
// This is separate from the user's roles in the organization under test.
export function prepareStaffAccess(_email: string, _existing?: StaffMembership): void {
  // AMCore admits authenticated accounts without an additional grant.
}
