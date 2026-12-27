import { productAccessSchema } from '@amcore/shared'

const open = { mode: 'configurable' }
const closed = { mode: 'closed', reason: 'by invitation' }
const signup = 'AUTH_PUBLIC_SIGNUP_ENABLED'
const creation = 'ORG_SELF_SERVICE_CREATION_ENABLED'
const database = { DATABASE_URL: 'postgresql://fake:fake@127.0.0.1:1/test' }
const required = {
  ...database,
  REDIS_URL: 'redis://localhost:6379',
  JWT_SECRET: 'fake-test-secret-at-least-32-characters',
}

function checkFlag(enabled: boolean, read: (value: string) => boolean) {
  expect(read('false')).toBe(false)
  const positive = ['true', 'yes', '1']
  for (const value of enabled ? positive : []) expect(read(value)).toBe(true)
  for (const value of enabled ? ['', 'bad'] : ['', 'bad', ...positive])
    expect(() => read(value)).toThrow(/Zod|Invalid|closed|closes/)
}

it('rejects missing or extra settings, unknown modes and missing or blank reasons', () => {
  for (const choice of [
    undefined,
    { ...open, reason: 'why' },
    { mode: 'other' },
    { mode: 'closed' },
    { ...closed, reason: '   ' },
  ])
    expect(
      productAccessSchema.safeParse({ signup: choice, organizationCreation: open }).success
    ).toBe(false)
  expect(() =>
    productAccessSchema.parse({ signup: open, organizationCreation: closed, extra: true })
  ).toThrow()
})

for (const allowSignup of [true, false])
  for (const allowCreation of [true, false]) {
    it(`checks signup=${allowSignup} and creation=${allowCreation} in both API and setup CLI`, () =>
      jest.isolateModulesAsync(async () => {
        const access = productAccessSchema.parse({
          signup: allowSignup ? open : closed,
          organizationCreation: allowCreation ? open : closed,
        })
        jest.doMock('@amcore/shared', () => ({
          ...jest.requireActual('@amcore/shared'),
          PRODUCT_ACCESS: access,
        }))
        const { validate } = await import('../env')
        const { organizationSetupEnvironment: cli } =
          await import('../cli/organization-setup-input')
        const { runOrganizationSetup } = await import('../cli/organization-setup')
        expect(validate(required)).toMatchObject({
          [signup]: allowSignup,
          [creation]: allowCreation,
        })
        expect(cli(database)[creation]).toBe(allowCreation)
        checkFlag(allowSignup, (value) => validate({ ...required, [signup]: value })[signup])
        checkFlag(allowCreation, (value) => validate({ ...required, [creation]: value })[creation])
        checkFlag(allowCreation, (value) => cli({ ...database, [creation]: value })[creation])
        const log = jest.spyOn(console, 'log').mockImplementation(() => undefined)
        try {
          const env = { ...database, [creation]: allowCreation ? 'bad' : 'yes' }
          expect(await runOrganizationSetup(['status'], env)).toBe(2)
          expect(log).toHaveBeenCalledWith(expect.stringContaining('invalid_input'))
        } finally {
          log.mockRestore()
        }
      }))
  }
