import path from 'node:path'
import { readPngDimensions, EngineError } from './actions.mjs'
import { WORKFLOW_MODES, THEME_MODES, THEME_PERSISTENCE_MODES } from './brand-config.mjs'
import { uiDesignModes } from './ui-design.mjs'

const ENUM_ANSWERS = [
  { key: 'uiDesign', allowed: uiDesignModes, flag: '--ui-design' },
  { key: 'themeAvailability', allowed: ['both', 'light', 'dark'], flag: '--theme-availability' },
  { key: 'routeProgress', allowed: ['on', 'off'], flag: '--route-progress' },
  { key: 'consoleMode', allowed: ['path', 'disabled'], flag: '--console-mode' },
  { key: 'ciMode', allowed: ['normal', 'full', 'heavy-off'], flag: '--ci-mode' },
  { key: 'workflowMode', allowed: WORKFLOW_MODES, flag: '--workflow-mode' },
  { key: 'themeMode', allowed: THEME_MODES, flag: '--theme-mode' },
  { key: 'themePersistence', allowed: THEME_PERSISTENCE_MODES, flag: '--theme-persistence' },
]

const SINGLE_LINE_ANSWERS = [
  'productName',
  'nameEn',
  'nameRu',
  'descriptionEn',
  'descriptionRu',
  'workflowReference',
  'purpose',
  'productDescription',
  'upstreamSyncPolicy',
  'packageName',
]

// npm's own package-name rule (see npm/validate-npm-package-name), applied
// here because the prompt promises "npm-safe" and a flag must not be able
// to bypass that promise: lowercase, URL-safe characters, optional scope.
const NPM_PACKAGE_NAME = /^(?:@[a-z0-9-*~][a-z0-9-*._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/

// npm's validate-npm-package-name carries an explicit denylist for names
// that are syntactically valid but reserved — a regex alone won't catch
// these two.
const NPM_RESERVED_PACKAGE_NAMES = ['node_modules', 'favicon.ico']

/**
 * Fails closed on anything a flag can smuggle past the interactive
 * prompts' own constraints: an out-of-range enum value, a newline in a
 * field every downstream target (a markdown bullet, a TS string literal)
 * treats as single-line, or a `packageName` that isn't a valid npm package
 * name (the prompt promises "npm-safe").
 */
export function validateAnswers(answers, language) {
  const tr = (en, ru) => (language === 'ru' ? ru : en)
  for (const { key, allowed, flag } of ENUM_ANSWERS) {
    if (answers[key] !== undefined && !allowed.includes(answers[key])) {
      throw new EngineError(
        tr(
          `${flag}=${answers[key]} is not one of: ${allowed.join(', ')}`,
          `${flag}: выберите одно из значений: ${allowed.join(', ')}`
        )
      )
    }
  }
  const localizedFields = [answers.localizedNames, answers.localizedDescriptions].flatMap(
    (fields) => Object.entries(fields ?? {})
  )
  const singleLineFields = [
    ...SINGLE_LINE_ANSWERS.map((key) => [key, answers[key]]),
    ...localizedFields,
  ]
  for (const [key, value] of singleLineFields) {
    if (typeof value === 'string' && /[\r\n]/.test(value)) {
      throw new EngineError(
        tr(`"${key}" cannot contain a newline`, `"${key}": введите значение в одну строку`)
      )
    }
  }
  if (answers.packageName !== undefined) {
    const invalid =
      answers.packageName.length > 214 ||
      !NPM_PACKAGE_NAME.test(answers.packageName) ||
      NPM_RESERVED_PACKAGE_NAMES.includes(answers.packageName)
    if (invalid) {
      throw new EngineError(
        tr(
          `--package-name=${answers.packageName} is not a valid npm package name ` +
            '(lowercase, URL-safe characters only, optionally scoped as @scope/name, ' +
            `and not a reserved name: ${NPM_RESERVED_PACKAGE_NAMES.join(', ')})`,
          '--package-name: используйте имя npm строчными латинскими буквами, например my-app или @team/my-app.'
        )
      )
    }
  }
}

/** Fails closed with a concrete message rather than a raw fs/decode error. */
export function validatePngSnapshot(srcPath, bytes, expected) {
  if (path.extname(srcPath).toLowerCase() !== '.png') {
    throw new EngineError(`expected a .png file, got: ${srcPath}`)
  }
  if (!expected) return
  const { width, height } = readPngDimensions(bytes)
  if (width !== expected.width || height !== expected.height) {
    throw new EngineError(
      `${srcPath} is ${width}x${height}, expected ${expected.width}x${expected.height} — ` +
        'see apps/web/public/icons/README.md'
    )
  }
}
