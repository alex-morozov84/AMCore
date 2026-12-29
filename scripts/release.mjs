import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync, writeFileSync } from 'node:fs'

const repo = 'alex-morozov84/AMCore'
const url = 'https://github.com/' + repo
const compare = url + '/compare/'
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trimEnd()
const read = (file) => readFileSync(file, 'utf8')
const at = (ref, file) => execFileSync('git', ['show', ref + ':' + file], { encoding: 'utf8' })
const versionAt = (ref) => JSON.parse(at(ref, 'package.json')).version

function checkOrigin() {
  assert.equal(git('rev-parse', '--show-prefix'), '')
  assert.match(read('PROJECT_CONTEXT.md'), /^- \*\*Mode:\*\* `upstream-starter`$/m)
  for (const flags of [[], ['--push']]) {
    const remote = git('remote', 'get-url', '--all', ...flags, 'origin').replace(/\.git$/, '')
    assert([url, 'git@github.com:' + repo].includes(remote), 'Expected only AMCore upstream')
  }
}

function versionParts(value) {
  assert.match(value, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/)
  return value.split('.').map(BigInt)
}

function validate(previous, version, date) {
  const before = versionParts(previous)
  const next = versionParts(version)
  const index = next.findIndex((part, i) => part !== before[i])
  assert(index >= 0 && next[index] > before[index], 'Expected a later stable release')
  assert.match(date, /^\d{4}-\d\d-\d\d$/)
  assert.equal(new Date(date).toISOString().slice(0, 10), date)
}

function changeLog(source, previous, version, date) {
  const headers = source.match(/^## .+$/gm)
  assert.equal(headers[0], '## [Unreleased]')
  assert(headers[1].startsWith('## [' + previous + '] - '))
  assert.equal(headers.filter((line) => /unreleased/i.test(line)).length, 1)
  assert(!source.includes('[' + version + ']'))
  assert.equal(headers.filter((line) => line.startsWith('## [' + previous + ']')).length, 1)
  const entries = source.split(headers[0])[1].split(headers[1])[0]
  assert.match(entries, /^[-*] \S/m, 'No Unreleased entries')
  const links = source.match(/^\[unreleased\]:.*$/gim)
  assert.equal(links?.length, 1)
  const prefix = links[0].split(':')[0] + ': ' + compare
  assert.equal(links[0], prefix + 'v' + previous + '...HEAD')
  assert(source.indexOf(links[0]) > source.indexOf(headers.at(-1)), 'Expected footer link')
  const link = '[' + version + ']: ' + compare + 'v' + previous + '...v' + version
  return source
    .replace(headers[0], headers[0] + '\n\n## [' + version + '] - ' + date)
    .replace(links[0], prefix + 'v' + version + '...HEAD\n' + link)
}

function files(base, version, date) {
  const previous = versionAt(base)
  validate(previous, version, date)
  const pkg = at(base, 'package.json')
  const updated = pkg.replace('"version": "' + previous + '"', '"version": "' + version + '"')
  assert.equal(JSON.parse(updated).version, version)
  return {
    'package.json': updated,
    'CHANGELOG.md': changeLog(at(base, 'CHANGELOG.md'), previous, version, date),
  }
}

function remoteTag(version) {
  const ref = 'refs/tags/v' + version
  const lines = git('ls-remote', 'origin', ref, ref + '^{}')
  return Object.fromEntries(lines.split('\n').map((line) => line.split('\t').reverse()))
}

function checkTag(version, id, sha) {
  const ref = 'refs/tags/v' + version
  assert.match(id, /^[a-f0-9]{40}$/)
  assert.equal(git('rev-parse', ref), id)
  assert.equal(git('cat-file', '-t', id), 'tag')
  assert(
    git('cat-file', '-p', id).startsWith('object ' + sha + '\ntype commit\ntag v' + version + '\n')
  )
  const remote = remoteTag(version)
  assert.equal(remote[ref], id)
  assert.equal(remote[ref + '^{}'], sha)
}

function prepare(version, date, flag) {
  assert(!flag || flag === '--write')
  const base = git('rev-parse', 'HEAD')
  assert.equal(git('branch', '--show-current'), 'chore/release-v' + version)
  assert.equal(git('rev-parse', 'refs/remotes/origin/main'), base)
  assert.equal(git('ls-remote', 'origin', 'refs/heads/main'), base + '\trefs/heads/main')
  const result = files(base, version, date)
  const previous = versionAt(base)
  const ref = 'refs/tags/v' + previous
  const from = git('rev-parse', ref + '^{commit}')
  checkTag(previous, git('rev-parse', ref), from)
  assert.equal(versionAt(from), previous)
  git('merge-base', '--is-ancestor', from, base)
  assert(!remoteTag(version)['refs/tags/v' + version], 'Remote tag exists')
  assert(!git('tag', '--list', 'v' + version), 'Local tag exists')
  console.log('chore: release v' + version, '\nBase', base, '\nPrevious', git('rev-parse', ref))
  console.log(git('log', '--oneline', '--first-parent', from + '..' + base))
  console.log(git('diff', '--name-status', from, base))
  console.log(result['CHANGELOG.md'].split('## [' + previous + ']')[0])
  apply(result, flag)
}

function apply(result, write) {
  git('diff', '--cached', '--quiet')
  const status = git('status', '--porcelain')
  for (const line of status.split('\n').filter(Boolean))
    assert(line.startsWith(' M ') && Object.hasOwn(result, line.slice(3)), 'Unexpected local edits')
  for (const [file, text] of Object.entries(result)) {
    assert(lstatSync(file).isFile())
    const current = read(file)
    const original = at('HEAD', file)
    assert(current === original || current === text, 'Review local edits in ' + file)
    const lines = (content) =>
      content
        .split('\n')
        .filter((line) => /^(?: {2}"version":|## \[|\[(?:unreleased|\d+\.\d+\.\d+)\]:)/i.test(line))
    const before = new Set(lines(original))
    const after = new Set(lines(text))
    console.log(file)
    for (const line of before) if (!after.has(line)) console.log('-', line)
    for (const line of after) if (!before.has(line)) console.log('+', line)
  }
  if (write)
    for (const [file, text] of Object.entries(result))
      if (read(file) !== text) writeFileSync(file, text)
}

function render(file, sha) {
  const ref = sha ?? 'HEAD'
  if (sha !== undefined) assert.match(sha, /^[a-f0-9]{40}$/)
  const version = versionAt(ref)
  const previous = versionAt(ref + '^')
  const date = at(ref, 'CHANGELOG.md')
    .split('## [' + version + '] - ')[1]
    ?.split('\n')[0]
  const expected = files(ref + '^', version, date)
  for (const [path, text] of Object.entries(expected))
    assert(at(ref, path) === text, 'Unexpected ' + path)
  assert.equal(git('diff', '--name-only', ref + '^', ref), 'CHANGELOG.md\npackage.json')
  const [heading, ...lines] = read(file).trim().split('\n')
  const tag = 'v' + version
  const prefix = '# AMCore ' + tag + ' · '
  assert(
    heading.startsWith(prefix) && heading.slice(prefix.length).trim(),
    'Expected release title'
  )
  assert(lines.join('').trim(), 'Expected release notes')
  const anchor = version.replaceAll('.', '') + '---' + date
  const log = '[Changelog](' + url + '/blob/' + tag + '/CHANGELOG.md#' + anchor + ')'
  const range = 'v' + previous + '...' + tag
  const commit = sha ? '[`' + sha + '`](' + url + '/commit/' + sha + ')' : '<merge SHA>'
  const body = [
    lines.join('\n').trim(),
    log + ' · [Compare ' + range + '](' + compare + range + ')',
    '`' + tag + '` · ' + commit,
  ].join('\n\n')
  return { name: heading.slice(2), body, tag_name: tag, draft: false, prerelease: false }
}

function main([command, first, second, third, ...extra]) {
  assert.equal(extra.length, 0)
  checkOrigin()
  if (command === 'prepare') return prepare(first, second, third)
  if (command === 'render') {
    assert(!third)
    const { name, body } = render(first, second)
    return process.stdout.write(name + '\n\n' + body)
  }
  assert(['tag', 'verify'].includes(command) && second && third)
  const expected = render(first, second)
  checkTag(expected.tag_name.slice(1), third, second)
  if (command === 'tag') return
  const release = JSON.parse(read(0))
  for (const [key, value] of Object.entries(expected)) assert.equal(release[key], value, key)
  assert.equal(release.html_url, url + '/releases/tag/' + expected.tag_name)
  console.log(release.html_url)
}

main(process.argv.slice(2))
