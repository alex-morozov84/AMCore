import test from 'node:test'
import assert from 'node:assert/strict'
import { browserSandboxProfile, assertBrowserSandbox } from '../lighthouse/browser-sandbox.mjs'

test('CI sandbox admission names only the exact pinned Chrome executable', () => {
  const path = '/home/runner/.cache/puppeteer/chrome/linux-160.0.8195.19/chrome-linux64/chrome'
  assert.equal(
    browserSandboxProfile(path),
    `abi <abi/4.0>,\ninclude <tunables/global>\nprofile amcore-lighthouse "${path}" flags=(unconfined) {\n  userns,\n}\n`
  )
  for (const invalid of [
    path.replace('160.0.8195.19', '155.0.0.0'),
    path.replace('/runner/', '/runner/../'),
    path.replace('/runner/', '/*/'),
    `${path}\nother-profile { userns, }`,
    '/opt/google/chrome/chrome',
  ])
    assert.throws(() => browserSandboxProfile(invalid), /invalid-browser-sandbox-path/)
})

test('pinned Chrome sandbox status requires namespace, PID/network and seccomp isolation', () => {
  const state = {
    'Layer 1 Sandbox': 'Namespace',
    'PID namespaces': 'Yes',
    'Network namespaces': 'Yes',
    'Seccomp-BPF sandbox': 'Yes',
  }
  assertBrowserSandbox(state)
  for (const key of Object.keys(state)) {
    const missing = { ...state }
    delete missing[key]
    assert.throws(() => assertBrowserSandbox(missing), /browser-sandbox-not-active/)
    assert.throws(
      () => assertBrowserSandbox({ ...state, [key]: 'No' }),
      /browser-sandbox-not-active/
    )
  }
  assert.throws(
    () => assertBrowserSandbox({ ...state, 'Layer 1 Sandbox': 'SUID' }),
    /browser-sandbox-not-active/
  )
})
