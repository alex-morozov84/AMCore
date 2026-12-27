// Approved outcomes on the ordinary E2E stand. Never copy them from runtime policy.
export const publicSignup = true
export const selfServiceCreation = true
export const colleagueCanUseAdmin = true

// A restricted host can provision a current grant here for this test account only.
// This is separate from the user's roles in the organization under test.
export function prepareStaffAccess(_email: string): void {
  // AMCore admits authenticated accounts without an additional grant.
}
