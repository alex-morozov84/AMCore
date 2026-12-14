import { isIP } from 'node:net'

import { getDomain } from 'tldts'
import { z } from 'zod'

import type { BrowserAudience } from '@amcore/shared'

import type { Prisma } from '../../../generated/prisma/client.js'
import { canonicalFrontendOrigin } from '../../frontend-context/frontend-placement.js'

const siteSchema = z
  .object({
    origin: z.url(),
    rpId: z.string().max(253),
  })
  .strict()

export const passkeySitesSchema = z
  .object({
    site: siteSchema,
    admin: siteSchema.optional(),
    console: siteSchema.optional(),
  })
  .strict()
  .superRefine((sites, ctx) => {
    for (const [audience, site] of Object.entries(sites)) {
      if (!site || !validSite(site)) ctx.addIssue({ code: 'custom', path: [audience] })
    }
    const shared = sites.admin?.rpId === sites.site.rpId
    if (!shared && new URL(sites.site.origin).hostname !== sites.site.rpId)
      ctx.addIssue({ code: 'custom', path: ['site', 'rpId'] })
    if (!shared && sites.admin && new URL(sites.admin.origin).hostname !== sites.admin.rpId)
      ctx.addIssue({ code: 'custom', path: ['admin', 'rpId'] })
    if (sites.console?.origin === sites.site.origin && sites.console.rpId !== sites.site.rpId)
      ctx.addIssue({ code: 'custom', path: ['console', 'rpId'] })
    if (sites.console && sites.console.origin !== sites.site.origin) {
      if (new URL(sites.console.origin).hostname !== sites.console.rpId)
        ctx.addIssue({ code: 'custom', path: ['console', 'rpId'] })
      if (sites.console.rpId === sites.site.rpId || sites.console.rpId === sites.admin?.rpId)
        ctx.addIssue({ code: 'custom', path: ['console', 'rpId'] })
    }
  })

type Site = z.infer<typeof siteSchema>

function validSite(site: Site): boolean {
  const host = new URL(site.origin).hostname
  try {
    canonicalFrontendOrigin(site.origin, false)
  } catch {
    return false
  }
  return (
    !isIP(host) &&
    Boolean(getDomain(site.rpId, { allowPrivateDomains: true })) &&
    /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(site.rpId) &&
    (host === site.rpId || host.endsWith(`.${site.rpId}`))
  )
}

export interface PasskeySite extends Site {
  generation: number
  registrationMode: 'password' | 'passkey'
}

type PolicyDatabase = Pick<Prisma.TransactionClient, 'passkeyPolicy' | '$queryRaw'>

export async function activePasskeySite(
  db: PolicyDatabase,
  audience: BrowserAudience,
  origin: string
): Promise<PasskeySite | null> {
  const state = await db.passkeyPolicy.findUnique({ where: { id: 'platform' } })
  if (!state?.enabled) return null
  const sites = passkeySitesSchema.safeParse(state.sites)
  const registrationMode = z.enum(['password', 'passkey']).safeParse(state.registrationMode)
  if (!sites.success || !registrationMode.success) return null
  const site =
    audience === 'product'
      ? sites.data.site
      : audience === 'staff'
        ? sites.data.admin
        : sites.data.console
  if (!site || site.origin !== origin) return null
  return { ...site, generation: state.generation, registrationMode: registrationMode.data }
}

/** Hold policy stable through the transaction that creates or consumes a proof. */
export async function lockPasskeyPolicy(db: PolicyDatabase): Promise<void> {
  await db.$queryRaw`SELECT id FROM core.passkey_policy WHERE id = 'platform' FOR SHARE`
}

export interface PasskeyProofReference {
  credentialId: string
  generation: number
}

export async function isLivePasskeyProof(
  tx: Prisma.TransactionClient,
  userId: string,
  proof: PasskeyProofReference
): Promise<boolean> {
  await lockPasskeyPolicy(tx)
  const policy = await tx.passkeyPolicy.findUnique({ where: { id: 'platform' } })
  if (!policy?.enabled || policy.generation !== proof.generation) return false
  return !!(await tx.passkeyCredential.findFirst({
    where: { id: proof.credentialId, userId, revokedAt: null },
    select: { id: true },
  }))
}

export async function currentFamilyPasskey(
  tx: Prisma.TransactionClient,
  family: {
    userId: string
    primaryMethod: string
    primaryPasskeyId?: string | null
    primaryPasskeyGeneration?: number | null
  } | null
): Promise<boolean> {
  return (
    !!family?.primaryPasskeyId &&
    !!family.primaryPasskeyGeneration &&
    family.primaryMethod === 'passkey' &&
    isLivePasskeyProof(tx, family.userId, {
      credentialId: family.primaryPasskeyId,
      generation: family.primaryPasskeyGeneration,
    })
  )
}
