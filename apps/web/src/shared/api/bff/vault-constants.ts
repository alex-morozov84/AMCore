// Fallback for records without a server deadline and for base cookie options.
// New browser publications use the API idle deadline in Redis and the
// original absolute deadline for the SID cookie. See docs/auth/sessions.md.
export const VAULT_TTL_SECONDS = 7 * 24 * 60 * 60
