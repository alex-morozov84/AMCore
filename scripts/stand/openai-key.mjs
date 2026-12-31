import { constants } from 'node:fs'
import { lstat, mkdir, open, rename, unlink } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'

async function privatePath(home, create) {
  let dir = home
  for (const component of ['.amcore', 'secrets']) {
    dir = join(dir, component)
    if (create)
      await mkdir(dir, { mode: 0o700 }).catch((error) => {
        if (error.code !== 'EEXIST') throw error
      })
    const info = await lstat(dir)
    const forbidden = component === 'secrets' ? 0o077 : 0o022
    if (!info.isDirectory() || info.uid !== process.getuid() || info.mode & forbidden)
      throw new Error('Unsafe OpenAI settings directory')
  }
  return join(dir, 'openai')
}

function validate(key) {
  if (!/^[!-~]{1,4096}$/.test(key)) throw new Error('Expected one non-empty OpenAI key')
  return key
}

export async function readKey(home = homedir()) {
  const path = await privatePath(home, false)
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
      throw new Error('Unsafe OpenAI key file')
    return validate(await file.readFile('utf8'))
  } finally {
    await file.close()
  }
}

export async function storeKey(home, key) {
  validate(key)
  const path = await privatePath(home, true)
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

export async function setupKey() {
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
  process.stderr.write('OpenAI project key (hidden): ')
  try {
    const key = await prompt.question('', { signal: abort.signal })
    await storeKey(homedir(), key)
  } finally {
    prompt.close()
    process.stderr.write('\n')
  }
  console.log('Saved locally. No stand enabled.')
}
