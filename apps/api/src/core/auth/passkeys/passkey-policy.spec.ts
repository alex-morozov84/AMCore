import { passkeySitesSchema } from './passkey-policy.js'

const site = { origin: 'https://app.example.com:8443', rpId: 'app.example.com' }
const admin = { origin: 'https://staff.example.com:8443', rpId: 'staff.example.com' }

describe('Passkey policy', () => {
  it('lets separate surfaces opt into a shared registrable parent explicitly', () => {
    expect(passkeySitesSchema.safeParse({ site, admin }).success).toBe(true)
    expect(
      passkeySitesSchema.safeParse({
        site: { ...site, rpId: 'example.com' },
        admin: { ...admin, rpId: 'example.com' },
      }).success
    ).toBe(true)
    expect(
      passkeySitesSchema.safeParse({ site: { ...site, rpId: 'example.com' }, admin }).success
    ).toBe(false)
  })

  it('refuses HTTP, IP addresses, public suffixes and unrelated RP IDs', () => {
    for (const [origin, rpId] of [
      ['http://app.example.com', 'app.example.com'],
      ['https://127.0.0.1', '127.0.0.1'],
      ['https://a.github.io', 'github.io'],
      ['https://notexample.com', 'example.com'],
    ] as const) {
      expect(passkeySitesSchema.safeParse({ site: { origin, rpId } }).success).toBe(false)
    }
  })

  it('keeps the separate Console host on its own RP ID', () => {
    expect(
      passkeySitesSchema.safeParse({
        site,
        admin,
        console: { origin: 'https://ops.app.example.com', rpId: site.rpId },
      }).success
    ).toBe(false)
  })
})
