import { execFile } from 'node:child_process'
import { X509Certificate, createPrivateKey } from 'node:crypto'
import { chmod, lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const openssl = promisify(execFile)

export function previewAuthorityDirectory(platform = process.platform, home = homedir()) {
  if (platform === 'darwin')
    return join(home, 'Library', 'Application Support', 'AMCore', 'preview-ca')
  if (platform === 'win32') return join(home, 'AppData', 'Local', 'AMCore', 'preview-ca')
  return join(home, '.local', 'share', 'AMCore', 'preview-ca')
}

async function readAuthority(directory) {
  const root = join(directory, 'root.crt')
  const key = join(directory, 'root.key')
  const [directoryInfo, rootInfo, keyInfo] = await Promise.all(
    [directory, root, key].map((path) => lstat(path))
  )
  if (!directoryInfo.isDirectory() || !rootInfo.isFile() || !keyInfo.isFile())
    throw new Error('Preview CA must use a real directory and regular files')
  if (process.platform !== 'win32' && keyInfo.mode & 0o077)
    throw new Error('Preview CA key must be private')
  const certificate = new X509Certificate(await readFile(root))
  if (
    !certificate.ca ||
    !certificate.checkPrivateKey(createPrivateKey(await readFile(key))) ||
    !certificate.verify(certificate.publicKey) ||
    Date.now() < Date.parse(certificate.validFrom) ||
    Date.now() >= Date.parse(certificate.validTo)
  )
    throw new Error(
      'Preview CA is invalid or expired. Preserve the root and review its replacement.'
    )
  return { root, key, fingerprint: certificate.fingerprint256 }
}

export async function ensurePreviewAuthority(directory = previewAuthorityDirectory()) {
  const parent = join(directory, '..')
  await mkdir(parent, { recursive: true, mode: 0o700 })
  const present = await lstat(directory).catch((error) => {
    if (error.code !== 'ENOENT') throw error
  })
  if (present) return readAuthority(directory)

  const draft = await mkdtemp(join(parent, '.preview-ca-'))
  try {
    await openssl('openssl', [
      'req',
      '-x509',
      '-newkey',
      'rsa:3072',
      '-nodes',
      '-days',
      '365',
      '-subj',
      '/CN=AMCore Local Preview CA',
      '-addext',
      'basicConstraints=critical,CA:TRUE,pathlen:0',
      '-addext',
      'keyUsage=critical,keyCertSign,cRLSign',
      '-keyout',
      join(draft, 'root.key'),
      '-out',
      join(draft, 'root.crt'),
    ])
    await chmod(join(draft, 'root.key'), 0o600)
    await readAuthority(draft)
    try {
      await rename(draft, directory)
    } catch (error) {
      if (!['EEXIST', 'ENOTEMPTY', 'EPERM'].includes(error.code)) throw error
    }
    return await readAuthority(directory)
  } finally {
    await rm(draft, { recursive: true, force: true })
  }
}

export async function issuePreviewCertificate(authority, hostname) {
  if (
    !/^(?:staff\.|console\.)?(?:app|console)-[a-f0-9]{16}\.local$|^(?:staff\.|console\.|api\.)?(?:app|console|api)-[a-f0-9]{12}\.localhost$/.test(
      hostname
    )
  )
    throw new Error('Certificate requires an exact managed preview hostname')
  const draft = await mkdtemp(join(authority.root, '..', '.leaf-'))
  const key = join(draft, 'leaf.key')
  const request = join(draft, 'leaf.csr')
  const cert = join(draft, 'leaf.crt')
  const extensions = join(draft, 'leaf.ext')
  try {
    await writeFile(
      extensions,
      [
        `subjectAltName=DNS:${hostname}`,
        'basicConstraints=critical,CA:FALSE',
        'keyUsage=critical,digitalSignature,keyEncipherment',
        'extendedKeyUsage=serverAuth',
      ].join('\n'),
      { mode: 0o600 }
    )
    await openssl('openssl', [
      'req',
      '-new',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-subj',
      `/CN=${hostname}`,
      '-keyout',
      key,
      '-out',
      request,
    ])
    await openssl('openssl', [
      'x509',
      '-req',
      '-in',
      request,
      '-CA',
      authority.root,
      '-CAkey',
      authority.key,
      '-days',
      '14',
      '-extfile',
      extensions,
      '-out',
      cert,
    ])
    return { key: await readFile(key), cert: await readFile(cert) }
  } finally {
    await rm(draft, { recursive: true, force: true })
  }
}
