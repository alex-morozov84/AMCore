import { previewOrigins } from './preview-addresses.mjs'
import { basename } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { composeArguments } from './docker.mjs'
import { mobileAnnouncementArgs } from './mobile-preview.mjs'
import { assertGroupsAbsent, processTable } from './process-groups.mjs'

function isActive(entry, rows) {
  try {
    assertGroupsAbsent([entry], rows)
    return false
  } catch {
    return true
  }
}

function proveMobileChild(m, entry, rows) {
  const leader = rows.find((row) => row.pid === entry.pid && row.pgid === entry.pid)
  if (
    !leader ||
    leader.started !== entry.leaderBirth ||
    leader.uid !== process.getuid() ||
    entry.groups?.length ||
    !entry.members?.some((row) => row.pid === leader.pid && row.started === leader.started) ||
    rows.some((row) => row.pgid === leader.pid && row.uid !== leader.uid)
  )
    throw new Error('Cannot prove ownership of a surviving mobile preview group')
  const [command] = leader.command.split(' ', 1)
  const watch = ` ${composeArguments(m).join(' ')} watch --no-up --prune=false web api worker`
  if (['docker', 'docker-compose'].includes(basename(command)) && leader.command.endsWith(watch))
    return leader.pgid
  for (const url of previewOrigins(m)) {
    const announcement = mobileAnnouncementArgs(url, m.mobilePreview.address)
    if (leader.command === `/usr/bin/dns-sd ${announcement.join(' ')}`) return leader.pgid
  }
  throw new Error('Surviving process is neither the confirmed Watch nor the name publisher')
}

export async function retireMobileChildren(m, owner, recorded) {
  if (owner.operation !== 'mobile-preview' || owner.token !== m.mobilePreview?.token) return
  const rows = processTable()
  const active = recorded.filter((entry) => isActive(entry, rows))
  if (!active.length) return
  const groups = active.map((entry) => proveMobileChild(m, entry, rows))
  for (const group of groups) {
    try {
      process.kill(-group, 'SIGTERM')
    } catch (error) {
      if (error.code !== 'ESRCH') throw error
    }
  }
  for (let attempt = 0; attempt < 40; attempt++) {
    await delay(250)
    const current = processTable()
    if (!active.some((entry) => isActive(entry, current))) return
  }
  throw new Error('Confirmed mobile preview children did not stop; recovery refused')
}
