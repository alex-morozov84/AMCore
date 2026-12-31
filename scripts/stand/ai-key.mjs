import { constants } from 'node:fs'
import { lstat, mkdir, open, rename, unlink } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'

// A service name selects a private file, never an environment variable.
// Compatible services are pinned to the same canonical URL as endpointBinding.
export const validName = (name) => typeof name === 'string' && /^[a-z][a-z0-9_-]{0,79}$/.test(name)

export function serviceName(input) {
  if (
    validName(input) &&
    !input.startsWith('compatible-') &&
    input !== 'openai_compatible' &&
    input !== 'mock'
  )
    return input
  if (
    input?.startsWith('https://') &&
    input.length <= 2048 &&
    !/[?#\s]/.test(input) &&
    URL.canParse(input)
  ) {
    const url = new URL(input)
    if (!url.username && !url.password) {
      const endpoint = url.href.replace(/\/+$/, '')
      return 'compatible-' + createHash('sha256').update(endpoint).digest('hex')
    }
  }
  throw new Error('Choose an AI provider name or a public HTTPS base URL')
}

async function privatePath(provider, home, create) {
  if (!validName(provider)) throw new Error('Unsupported AI provider')
  let dir = home
  for (const component of ['.amcore', 'secrets', 'ai']) {
    dir = join(dir, component)
    if (create)
      await mkdir(dir, { mode: 0o700 }).catch((error) => {
        if (error.code !== 'EEXIST') throw error
      })
    const info = await lstat(dir)
    const forbidden = component === '.amcore' ? 0o022 : 0o077
    if (!info.isDirectory() || info.uid !== process.getuid() || info.mode & forbidden)
      throw new Error('Unsafe AI settings directory')
  }
  return join(dir, provider)
}

function validate(key) {
  if (!/^[!-~]{1,4096}$/.test(key)) throw new Error('Expected one non-empty AI key')
  return key
}

export async function readKey(provider, home = homedir()) {
  const path = await privatePath(provider, home, false)
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = await file.stat()
    if (
      !info.isFile() ||
      info.uid !== process.getuid() ||
      info.nlink !== 1 ||
      (info.mode & 0o777) !== 0o600 ||
      info.size > 4096
    )
      throw new Error('Unsafe AI key file')
    return validate(await file.readFile('utf8'))
  } finally {
    await file.close()
  }
}

export async function storeKey(provider, home, key) {
  validate(key)
  const path = await privatePath(provider, home, true)
  const tmp = path + '.' + randomUUID()
  const file = await open(tmp, 'wx', 0o600)
  try {
    await file.writeFile(key)
    await rename(tmp, path)
  } finally {
    await file.close()
    await unlink(tmp).catch((error) => {
      if (error.code !== 'ENOENT') throw error
    })
  }
}

export async function setupKey(provider) {
  if (!process.stdin.isTTY || !process.stderr.isTTY) throw new Error('Use your private terminal')
  const muted = new Writable({
    write(_chunk, _encoding, done) {
      done()
    },
  })
  const prompt = createInterface({
    input: process.stdin,
    output: muted,
    terminal: true,
    historySize: 0,
  })
  const abort = new globalThis.AbortController()
  prompt.once('SIGINT', () => abort.abort())
  process.stderr.write(provider + ' project key (hidden): ')
  try {
    const key = await prompt.question('', { signal: abort.signal })
    await storeKey(provider, homedir(), key)
  } finally {
    prompt.close()
    process.stderr.write('\n')
  }
  console.log('Saved locally. No stand enabled.')
}
