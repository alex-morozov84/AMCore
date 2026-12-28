// These programs run inside the verified API container.
const input = (prefix) => `const fs = require('node:fs'); const p = ${JSON.stringify(prefix)};`

export const launchApi2 = (prefix) => `${input(prefix)}
fs.writeFileSync(p + '.pid', String(process.pid), { flag: 'wx' });
setTimeout(() => process.kill(process.pid, 'SIGTERM'), 300000).unref();
require('./dist/main.js');
`

// All three programs use the same path. Only the exact launch argv identifies API2.
const identity = (prefix) => `
const pid = Number(fs.readFileSync(p + '.pid', 'utf8'));
if (!Number.isInteger(pid) || pid < 2) throw Error('Invalid proof pid');
const expected = ${JSON.stringify(['node', '-e', launchApi2(prefix), ''].join('\0'))};
const running = () => {
  let cmd;
  try { cmd = fs.readFileSync('/proc/' + pid + '/cmdline', 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; return false; }
  if (cmd && cmd !== expected) throw Error('Foreign proof pid');
  return Boolean(cmd);
};
`

export const stopApi2 = (prefix) => `${input(prefix)}
(async () => {
  if (!fs.existsSync(p + '.pid')) return;
  ${identity(prefix)}
  if (running()) {
    try { process.kill(pid, 'SIGTERM'); }
    catch (error) { if (error.code !== 'ESRCH') throw error; }
    const deadline = Date.now() + 5000;
    while (running()) {
      if (Date.now() >= deadline) throw Error('Proof API2 did not exit');
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  }
  if (Number(fs.readFileSync(p + '.pid', 'utf8')) !== pid)
    throw Error('Proof pid changed during stop');
  fs.unlinkSync(p + '.pid');
})().catch(error => { console.error(error.message); process.exitCode = 1; });
`

export const readyApi2 = (prefix) => `${input(prefix)}
(async () => {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (fs.existsSync(p + '.pid')) {
      ${identity(prefix)}
      if (!running()) throw Error('Proof API2 did not start');
      if (fs.readFileSync(p + '.log', 'utf8').includes('AMCore [web] running on http://localhost:5003'))
        return;
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw Error('Proof API2 did not become ready');
})().catch(error => { console.error(error.message); process.exitCode = 1; });
`

export async function readSettingsProofTarget(read) {
  let output
  try {
    output = await read()
  } catch (error) {
    if (!error.stderr?.split('\n').includes('Error: Run supervisor unavailable')) throw error
    // Repeat only the read-only admission. No fixture operation has started.
    console.warn('Settings fixture admission timed out. Checking the supervisor once more.')
    output = await read()
  }
  const m = JSON.parse(output)
  if (m.purpose !== 'e2e' || !m.runToken || !m.relay || !/^[a-f0-9-]{36}$/.test(m.attempt))
    throw new Error('Invalid proof stand')
  return m
}
