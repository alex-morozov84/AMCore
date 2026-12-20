import { readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { readProductAdminPlacement, readAdminConsoleSettings } from './settings-files.mjs'
import { proposedLocales } from './product-settings-plan.mjs'
import { printUiDesign } from './ui-design.mjs'
import { readMarkdownField } from './actions.mjs'
import { DEFAULT_TEAM_PROCESS, TEAM_PROCESS_FIELD, validTeamProcess } from './team-process.mjs'

function printTeamProcess(root, process, tr) {
  const label = tr('Team process:', 'Процесс команды:')
  const source = process === DEFAULT_TEAM_PROCESS ? 'AMCore' : JSON.stringify(process)
  const unavailable = validTeamProcess(root, process)
    ? ''
    : tr(' (file unavailable or invalid)', ' (файл недоступен или путь неверен)')
  console.log(`${label} ${source}${unavailable}`)
}

export function printProductSummary(root, answers, plan) {
  const ru = answers.language === 'ru'
  const tr = (en, russian) => (ru ? russian : en)
  const read = (file) =>
    plan.displaySteps.find((step) => relative(root, step.target) === file)?.after ??
    readFileSync(join(root, file), 'utf8')
  const context = read('PROJECT_CONTEXT.md')
  const printWorkflow = () => {
    printTeamProcess(
      root,
      readMarkdownField(context, TEAM_PROCESS_FIELD) ?? DEFAULT_TEAM_PROCESS,
      tr
    )
    printUiDesign(context, tr)
  }
  if (!answers.interactive && !answers.locales && !answers.defaultLocale) {
    printWorkflow()
    return
  }
  const locales = proposedLocales(root, answers)
  const admin = readAdminConsoleSettings(root)
  const staff = readProductAdminPlacement(root)
  const addresses = (area, host, landing = '/') =>
    locales.enabled
      .map((locale) => {
        const prefix = locales.enabled.length > 1 ? `/${locale}` : ''
        if (area.mode === 'disabled') return tr('disabled', 'отключено')
        return area.mode === 'host'
          ? `https://${host}${prefix}${landing}`
          : `${prefix}/${area.alias}`
      })
      .filter((value, index, list) => list.indexOf(value) === index)
      .join(', ')
  console.log(tr('\nProduct settings', '\nНастройки продукта'))
  console.log(
    tr('Site languages:', 'Языки сайта:'),
    locales.enabled.join(', '),
    tr('— default:', '— по умолчанию:'),
    locales.default
  )
  for (const locale of locales.enabled) {
    const { title, description } = JSON.parse(read(`apps/web/messages/${locale}.json`)).meta
    console.log(`  ${locale} <title>: ${title}; <meta name="description">: ${description}`)
  }
  console.log(
    tr('Console address examples:', 'Примеры адресов консоли:'),
    addresses({ ...admin, mode: answers.consoleMode ?? admin.mode }, 'ops.example.com')
  )
  console.log(
    tr('Product administration address examples:', 'Примеры адресов управления продуктом:'),
    addresses(staff, 'staff.example.com', '/organizations')
  )
  const themes = {
    both: tr('light and dark', 'светлая и тёмная'),
    light: tr('light only', 'только светлая'),
    dark: tr('dark only', 'только тёмная'),
  }
  const themeDefaults = {
    system: tr('follow device', 'как на устройстве'),
    light: tr('light', 'светлая'),
    dark: tr('dark', 'тёмная'),
  }
  if (answers.themeAvailability)
    console.log(
      tr('Themes:', 'Темы:'),
      themes[answers.themeAvailability],
      themeDefaults[answers.themeMode] ?? ''
    )
  if (answers.routeProgress)
    console.log(
      tr('Progress bar:', 'Полоска загрузки:'),
      answers.routeProgress === 'on' ? tr('on', 'включена') : tr('off', 'выключена')
    )
  if (answers.purpose) console.log(tr('Purpose:', 'Назначение:'), answers.purpose)
  if (answers.packageName) console.log(tr('Package name:', 'Имя пакета:'), answers.packageName)
  printWorkflow()
  if (answers.interactive)
    console.log(
      tr(
        'Using your own agent instructions? See docs/amcore.md for checks and permitted previews. Setup leaves your rules unchanged.',
        'Свои инструкции для агента? В docs/amcore.md показано, как подключить проверки и разрешённый показ. Мастер ваши правила не меняет.'
      )
    )
  if (answers.workflowMode) console.log(tr('Git workflow:', 'Режим Git:'), answers.workflowMode)
  if (answers.upstreamSyncPolicy)
    console.log(tr('AMCore updates:', 'Обновления AMCore:'), answers.upstreamSyncPolicy)
  if (answers.ciMode)
    console.log(tr('Automatic checks:', 'Автоматические проверки:'), answers.ciMode)
  if (!(answers.icon192Src || answers.icon512Src || answers.icon512MaskableSrc))
    console.log(tr('Existing install icons are retained.', 'Текущие иконки установки сохраняются.'))
}
