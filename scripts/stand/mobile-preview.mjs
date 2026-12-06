import { run } from './process.mjs'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer, request as httpsRequest } from 'node:https'
import { networkInterfaces } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { mobilePortalPaths } from './mobile-portal-paths.mjs'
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
    timeout: 25_000,
  })
}

export function relayRequest(origin, apiOrigin, target, allowed, request, response) {
  if (
    request.headers.host !== origin.host ||
    !request.url?.startsWith('/') ||
    request.url.startsWith('//')
  ) {
    response.writeHead(421).end()
    return
  }
  if (!allowed(request.url)) {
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

async function verifyPortal(origin, localePrefix, address, authority) {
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

export async function startMobilePreview(stand, address) {
  if (process.platform !== 'darwin')
    throw new Error('Managed Wi-Fi announcement currently requires macOS')
  assertMobileInterface(address)
  const origin = new URL(stand.origins.product)
  const apiOrigin = new URL(stand.origins.api)
  const authority = await ensurePreviewAuthority()
  if (stand.topology !== 'host' || !stand.mobileNames || Number(origin.port) !== stand.ports.tls)
    throw new Error('Mobile portal requires its own managed HTTPS stand')
  const target = { port: stand.ports.tls, root: await readFile(stand.caFile) }
  const credentials = await issuePreviewCertificate(
    authority,
    origin.hostname,
    standHostnames(stand).product
  )
  const allowed = mobilePortalPaths(stand.exercisedSettings)
  const edge = createServer(credentials, (req, res) =>
    relayRequest(origin, apiOrigin, target, allowed, req, res)
  )
  const sockets = new Set()
  edge.on('connection', (socket) => {
    sockets.add(socket)
    socket.once('close', () => sockets.delete(socket))
  })
  edge.on('upgrade', (req, socket, head) => relayUpgrade(origin, target, req, socket, head))

  const cancellation = new globalThis.AbortController()
  let announcement
  const close = async () => {
    cancellation.abort()
    const closed = new Promise((resolve) => edge.close(resolve))
    for (const socket of sockets) socket.destroy()
    await Promise.all([closed, announcement?.catch(() => {})])
  }
  try {
    const listening = once(edge, 'listening')
    edge.listen(Number(origin.port), address)
    await listening
    const named = Promise.withResolvers()
    let tail = ''
    announcement = run('/usr/bin/dns-sd', mobileAnnouncementArgs(origin, address), {
      signal: cancellation.signal,
      onOutput(chunk, stream) {
        if (stream !== 'stdout') return
        tail = (tail + chunk).slice(-1024)
        if (tail.includes('Name now registered and active')) named.resolve()
      },
    })
    const failed = Promise.race([
      announcement.then(() => {
        throw new Error('Mobile name announcement exited')
      }),
      new Promise((_, reject) => edge.once('error', reject)),
    ])
    failed.catch(() => {})
    await Promise.race([
      named.promise,
      failed,
      delay(8000, null, { ref: false }).then(() => {
        throw new Error('Mobile name announcement timed out')
      }),
    ])
    return {
      authority,
      close,
      failed,
      verify: () => verifyPortal(origin, stand.localePrefix, address, authority),
    }
  } catch (error) {
    await close()
    throw error
  }
}
