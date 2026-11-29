import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const security = promisify(execFile)
const tool = '/usr/bin/security'

export async function checkMacPreviewTrust({ url, root, install = false }) {
  const verify = () => security(tool, ['verify-cert', '-q', url], { timeout: 12_000 })
  try {
    await verify()
  } catch {
    if (!install)
      throw new Error('macOS could not verify preview TLS. Check the URL and the preview CA trust.')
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
}
