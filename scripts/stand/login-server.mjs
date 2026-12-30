import { previewSites } from './preview-addresses.mjs'
import { createServer } from 'node:http'
import { createServer as secureServer } from 'node:https'
import { readFile } from 'node:fs/promises'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { desktopTlsDirectory } from './desktop-preview-tls.mjs'
import { DEMO_EMAILS, DEMO_PASSWORD } from './demo-credentials.mjs'
import { admitInvocation, endInvocation, invocationSql } from './invocation.mjs'
import { loadFactor, totp } from './operator-totp.mjs'
import { check, digest, generation, readLink, secret } from './login-link.mjs'
import { issuer } from './login-source.mjs'

async function verify(m, { id, role, org }) {
  const copy = globalThis.structuredClone(m)
  try {
    await admitInvocation(copy, 'preview')
    const result = await invocationSql(
      copy,
      `SELECT COALESCE(f."lastAcceptedStep",-1) FROM core.users u
      LEFT JOIN core.mfa_factors f ON u.id=f."userId"
      WHERE u.id=:'id' AND u."emailCanonical"=:'email' AND u."systemRole"=:'role'
      AND (:'org'='' OR EXISTS (SELECT 1 FROM core.org_members om
      JOIN core.member_roles mr ON mr."memberId"=om.id JOIN core.roles r ON r.id=mr."roleId"
      WHERE om."userId"=u.id AND om."organizationId"=:'org' AND r.name='ADMIN' AND r."isSystem"));`,
      { id, email: DEMO_EMAILS[role], role, org: org ?? '' }
    )
    check(result.trim())
    return Number(result.trim())
  } finally {
    endInvocation(copy)
  }
}

export function loginHandler(m) {
  let spent,
    pending,
    busy = false
  async function redeem(origin, token) {
    const { info, hash, expires, generationId } = await readLink(m)
    check(info.origin === origin && expires > Date.now() && expires - Date.now() <= 86400000)
    const proof = digest(token)
    const code = pending?.hash === hash && pending.proof === proof && pending.until > Date.now()
    check(code || (hash !== spent && proof === hash))
    const deadline = code ? Math.min(expires, pending.until) : expires
    spent = hash
    pending = undefined
    check((await generation(m)) === generationId)
    let step = await verify(m, info)
    const factor = code && (await loadFactor(m))
    if (code && (step >= Math.floor(Date.now() / 30000) || totp(factor.secret).secondsLeft < 5)) {
      await delay(30050 - (Date.now() % 30000))
      step = await verify(m, info)
    }
    check(
      (await generation(m)) === generationId &&
        (await readLink(m)).hash === hash &&
        deadline > Date.now() &&
        expires - Date.now() <= 86400000
    )
    if (code) check(step >= 0 && step < Math.floor(Date.now() / 30000))
    if (code) return { code: totp(factor.secret).code }
    const next = info.area === 'console' ? secret() : undefined
    if (next) pending = { hash, proof: digest(next), until: Date.now() + 90000 }
    return { ...info, next, email: DEMO_EMAILS[info.role], password: DEMO_PASSWORD }
  }
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    try {
      const { origin, host } = req.headers
      const ip = m.mobileNames ? m.mobilePreview?.address : '127.0.0.1'
      check(
        ip &&
          req.socket.remoteAddress === ip &&
          req.socket.localAddress === ip &&
          req.url === '/stand-grant' &&
          req.method === 'POST' &&
          req.headers['content-length'] === '43' &&
          previewSites(m).some((k) => m.origins[k] === origin) &&
          new URL(issuer(m, origin)).host === host &&
          (!req.socket.encrypted || req.socket.servername === new URL(origin).hostname)
      )
      let token = ''
      for await (const chunk of req) token += chunk
      check(!busy && /^[\w-]{43}$/.test(token))
      busy = true
      try {
        const result = await redeem(origin, token)
        res.setHeader('Access-Control-Allow-Origin', origin)
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify(result))
      } finally {
        busy = false
      }
    } catch {
      res.writeHead(403).end()
    }
  }
}

export async function desktopLogin(m) {
  const handler = loginHandler(m)
  const server = m.desktopTls ? secureServer(handler) : createServer(handler)
  if (m.desktopTls) {
    for (const site of previewSites(m)) {
      const path = desktopTlsDirectory(m) + '/' + site
      server.addContext(new URL(m.origins[site]).hostname, {
        key: await readFile(path + '.key'),
        cert: await readFile(path + '.crt'),
      })
    }
  }
  server.listen(m.ports.login, '127.0.0.1')
  await once(server, 'listening')
  return () => {
    server.close()
    server.closeAllConnections()
  }
}
