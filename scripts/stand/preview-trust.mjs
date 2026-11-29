import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { connect } from 'node:tls'
import { promisify } from 'node:util'

const security = promisify(execFile)
const tool = '/usr/bin/security'

async function readPreviewPeer(url, ca) {
  const { hostname, port, protocol } = new URL(url)
  if (protocol !== 'https:') throw new Error('Preview trust requires an HTTPS URL')
  return new Promise((resolve, reject) => {
    const socket = connect(
      {
        host: hostname,
        port: Number(port || 443),
        servername: hostname,
        ca,
        rejectUnauthorized: true,
      },
      () => {
        const certificate = socket.getPeerCertificate().raw
        socket.end()
        if (certificate) resolve(certificate)
        else reject(new Error('Preview server did not present a certificate'))
      }
    )
    socket.on('error', reject)
    socket.setTimeout(8_000, () => socket.destroy(new Error('Preview TLS connection timed out')))
  })
}

export async function checkMacPreviewTrust({ url, root, install = false }) {
  const certificate = await readPreviewPeer(url, await readFile(root))
  const folder = await mkdtemp(join(tmpdir(), 'amcore-preview-trust-'))
  try {
    const leaf = join(folder, 'preview.cer')
    await writeFile(leaf, certificate, { mode: 0o600 })
    const verifyArgs = [
      'verify-cert',
      '-q',
      '-L',
      '-p',
      'ssl',
      '-n',
      new URL(url).hostname,
      '-c',
      leaf,
    ]
    const verify = (...extra) => security(tool, [...verifyArgs, ...extra], { timeout: 12_000 })
    await verify('-r', root)
    try {
      await verify()
    } catch (error) {
      if (!install || error.code !== 1)
        throw new Error('macOS could not verify preview TLS trust', { cause: error })
      const keychain = join(homedir(), 'Library', 'Keychains', 'login.keychain-db')
      console.log('Confirm the macOS request to trust the AMCore Local Preview CA for SSL.')
      await security(
        tool,
        ['add-trusted-cert', '-r', 'trustRoot', '-p', 'ssl', '-k', keychain, root],
        {
          timeout: 120_000,
        }
      )
      await verify()
    }
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}
