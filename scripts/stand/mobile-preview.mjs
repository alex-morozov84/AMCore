import { loginHandler } from './login-server.mjs'
import { createSecureContext } from 'node:tls'
import { previewOrigins } from './preview-addresses.mjs'
import { run } from './process.mjs'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer, request as httpsRequest } from 'node:https'
import { networkInterfaces } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { mobilePortalPaths, consoleLoginForPreview } from './mobile-portal-paths.mjs'
import { ensurePreviewAuthority, issuePreviewCertificate } from './preview-ca.mjs'
import { standHostnames } from './hostnames.mjs'

export function assertMobileInterface(address, interfaces = networkInterfaces()) {
  const privateAddress = /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2[0-9]|3[01])\.)/.test(address)
  const localAddress = Object.values(interfaces)
    .flat()
    .some((entry) => entry?.family === 'IPv4' && !entry.internal && entry.address === address)
  if (!privateAddress || !localAddress)
    throw new Error('Mobile preview needs an IPv4 address assigned to a private host interface')
}

function forwardedHeaders(headers, upgrading = false) {
  return Object.fromEntries(
    Object.entries(headers).filter(
      ([name]) =>
        !name.startsWith('x-forwarded-') &&
        !name.startsWith('x-middleware-') &&
        (!name.startsWith('x-nextjs-') ||
          name === 'x-nextjs-request-id' ||
          name === 'x-nextjs-html-request-id') &&
        name !== 'x-real-ip' &&
        name !== 'x-invoke-path' &&
        !['forwarded', 'x-amcore-client-ip', 'proxy-authorization', 'proxy-connection'].includes(
          name
        ) &&
        (upgrading || !['connection', 'upgrade'].includes(name))
    )
  )
}

function upstreamRequest(
  origin,
  { port, root },
  request,
  { upgrading = false, publicStorage = false } = {}
) {
  const headers = forwardedHeaders(request.headers, upgrading)
  if (publicStorage) {
    headers.host = origin.host
    delete headers.cookie
    delete headers.authorization
  }
  return httpsRequest({
    hostname: '127.0.0.1',
    port,
    servername: origin.hostname,
    ca: root,
    path: request.url,
    method: request.method,
    headers,
    // A cold Next page can compile longer than the ordinary relay timeout.
    timeout: !upgrading && !publicStorage && request.method === 'GET' ? 90_000 : 25_000,
  })
}

export function relayRequest(origin, apiOrigin, target, allowed, request, response, login) {
  if (
    request.headers.host !== origin.host ||
    !request.url?.startsWith('/') ||
    request.url.startsWith('//')
  ) {
    response.writeHead(421).end()
    return
  }
  if (
    !allowed(request.url) ||
    (request.headers.origin &&
      request.headers.origin !== origin.origin &&
      !['GET', 'HEAD'].includes(request.method))
  ) {
    response.writeHead(404).end()
    return
  }
  const publicStorage =
    (request.method === 'GET' || request.method === 'HEAD') &&
    request.url.split('?', 1)[0] === '/api/v1/storage/public'
  const upstream = upstreamRequest(publicStorage ? apiOrigin : origin, target, request, {
    publicStorage,
  })
  upstream.on('response', (reply) => {
    const location = reply.statusCode === 404 && login?.(request)
    if (location) {
      reply.resume()
      response.writeHead(303, { location, 'cache-control': 'no-store' }).end()
      return
    }
    if (reply.headers['set-cookie'])
      reply.headers['set-cookie'] = reply.headers['set-cookie'].map((cookie) =>
        /;\s*secure(?:;|$)/i.test(cookie) ? cookie : cookie + '; Secure'
      )
    response.writeHead(reply.statusCode, reply.headers)
    reply.on('error', () => response.destroy())
    reply.pipe(response)
  })
  upstream.on('timeout', () => upstream.destroy())
  upstream.on('error', () => {
    if (!response.headersSent) response.writeHead(502)
    response.end()
  })
  request.on('error', () => upstream.destroy())
  response.on('close', () => upstream.destroy())
  request.pipe(upstream)
}

function relayUpgrade(origin, target, request, socket, head) {
  if (
    request.headers.host !== origin.host ||
    request.headers.origin !== origin.origin ||
    !/^\/_next\/hmr(?:\?|$)/.test(request.url)
  ) {
    socket.destroy()
    return
  }
  const upstream = upstreamRequest(origin, target, request, { upgrading: true })
  upstream.on('timeout', () => upstream.destroy())
  upstream.on('error', () => socket.destroy())
  upstream.on('response', (response) => {
    response.resume()
    socket.destroy()
  })
  socket.on('error', () => upstream.destroy())
  socket.on('close', () => upstream.destroy())
  upstream.on('upgrade', (response, peer, buffered) => {
    peer.setTimeout(0)
    peer.on('error', () => socket.destroy())
    peer.on('close', () => socket.destroy())
    const headers = response.rawHeaders
    const lines = ['HTTP/1.1 101 Switching Protocols']
    for (let i = 0; i < headers.length; i += 2) lines.push(`${headers[i]}: ${headers[i + 1]}`)
    socket.write([...lines, '', ''].join('\r\n'))
    socket.write(buffered)
    peer.write(head)
    socket.pipe(peer).pipe(socket)
  })
  upstream.end()
}

async function verifyLogin(origin, localePrefix, address, authority) {
  const ca = await readFile(authority.root)
  const login = new URL(`${localePrefix}/login`, origin)
  await new Promise((resolve, reject) => {
    const client = httpsRequest(login, { ca, timeout: 8_000 }, (response) => {
      response.resume()
      if (response.socket.remoteAddress !== address || response.statusCode !== 200)
        reject(new Error('Mobile portal did not respond over the selected private interface'))
      else resolve()
    })
    client.on('timeout', () => client.destroy(new Error('Mobile HTTPS readiness timed out')))
    client.on('error', reject)
    client.end()
  })
}

export function mobileAnnouncementArgs(origin, address) {
  return ['-P', origin.hostname, '_https._tcp', 'local', origin.port, origin.hostname, address]
}

export function createMobileEdge(sites, origin, apiOrigin, target, grant) {
  const edge = createServer(
    {
      SNICallback(name, done) {
        const site = sites.get(name)
        if (!site) return done(new Error('Unrecognized preview name'))
        done(null, site.context)
      },
    },
    (req, res) => {
      const site = sites.get(req.socket.servername)
      if (!site || req.headersDistinct.host?.length !== 1 || req.headersDistinct.origin?.length > 1)
        return res.writeHead(421).end()
      if (grant && req.url === '/stand-grant') return void grant(req, res)
      const storage = req.url.split('?', 1)[0] === '/api/v1/storage/public'
      if (storage && site.url.origin !== origin.origin) return res.writeHead(404).end()
      relayRequest(site.url, apiOrigin, target, site.allowed, req, res, site.login)
    }
  )
  const sockets = new Set()
  edge.on('connection', (socket) => {
    sockets.add(socket)
    socket.once('close', () => sockets.delete(socket))
  })
  edge.on('upgrade', (req, socket, head) => {
    const site = sites.get(req.socket.servername)
    if (!site || req.headersDistinct.host?.length !== 1 || req.headersDistinct.origin?.length !== 1)
      return socket.destroy()
    relayUpgrade(site.url, target, req, socket, head)
  })

  return { edge, sockets }
}

export async function startMobilePreview(stand, address) {
  if (process.platform !== 'darwin')
    throw new Error('Managed Wi-Fi announcement currently requires macOS')
  assertMobileInterface(address)
  const origin = new URL(stand.origins.product)
  const apiOrigin = new URL(stand.origins.api)
  if (apiOrigin.href !== `https://${standHostnames(stand).api}:${stand.ports.tls}/`)
    throw new Error('Invalid internal API origin')
  const authority = await ensurePreviewAuthority()
  if (stand.topology !== 'host' || !stand.mobileNames || Number(origin.port) !== stand.ports.tls)
    throw new Error('Mobile portal requires its own managed HTTPS stand')
  const target = { port: stand.ports.tls, root: await readFile(stand.caFile) }
  const origins = previewOrigins(stand)
  const sites = new Map()
  for (const url of origins) {
    const key =
      url.origin === stand.origins.product
        ? 'product'
        : url.origin === stand.origins.staff
          ? 'staff'
          : 'console'
    const credentials = await issuePreviewCertificate(
      authority,
      url.hostname,
      standHostnames(stand)[key]
    )
    sites.set(url.hostname, {
      url,
      context: createSecureContext(credentials),
      allowed: mobilePortalPaths(stand.exercisedSettings, key),
      login: await consoleLoginForPreview(stand, key),
    })
  }
  const { edge, sockets } = createMobileEdge(
    sites,
    origin,
    apiOrigin,
    target,
    stand.login && loginHandler(stand)
  )
  const cancellation = new globalThis.AbortController()
  const announcements = []
  const close = async () => {
    cancellation.abort()
    const closed = new Promise((resolve) => edge.close(resolve))
    for (const socket of sockets) socket.destroy()
    await Promise.allSettled([closed, ...announcements])
  }
  try {
    const listening = once(edge, 'listening')
    edge.listen(Number(origin.port), address)
    await listening
    const ready = []
    for (const url of origins) {
      const named = Promise.withResolvers()
      ready.push(named.promise)
      let tail = ''
      announcements.push(
        run('/usr/bin/dns-sd', mobileAnnouncementArgs(url, address), {
          signal: cancellation.signal,
          onOutput(chunk, stream) {
            if (stream !== 'stdout') return
            tail = (tail + chunk).slice(-1024)
            if (tail.includes('Name now registered and active')) named.resolve()
          },
        })
      )
    }
    const failed = Promise.race([
      Promise.race(announcements).then(() => {
        throw new Error('Mobile name announcement exited')
      }),
      new Promise((_, reject) => edge.once('error', reject)),
    ])
    failed.catch(() => {})
    await Promise.race([
      Promise.all(ready),
      failed,
      delay(8000, null, { ref: false }).then(() => {
        throw new Error('Mobile name announcement timed out')
      }),
    ])
    return {
      authority,
      close,
      failed,
      verify: () =>
        Promise.all(origins.map((url) => verifyLogin(url, stand.localePrefix, address, authority))),
    }
  } catch (error) {
    await close()
    throw error
  }
}
