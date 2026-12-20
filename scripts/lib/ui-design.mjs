import { EngineError, readMarkdownField } from './actions.mjs'
import { TEAM_PROCESS_FIELD } from './team-process.mjs'

const label = 'UI design'
const choices = [
  ['amcore', 'Standard AMCore', 'Обычный AMCore'],
  ['impeccable', 'AMCore with Impeccable', 'AMCore с Impeccable'],
  ['defer', 'Decide when designing the first screen', 'Решить при первом проектировании экрана'],
]

export const uiDesignModes = choices.map(([mode]) => mode)

export function readUiDesign(context, tr) {
  const fields = context.match(/^[ \t]*[-*+][ \t]+\*\*UI design:\*\*.*$/gim) ?? []
  if (!fields.length) return 'defer'
  const value = readMarkdownField(context, label)
  if (fields.length === 1 && (value === 'amcore' || value === 'impeccable')) return value
  throw new EngineError(
    tr(
      'Check UI design. Keep one valid mode (amcore or impeccable) or remove the field to defer.',
      'Проверьте поле UI design. Укажите один режим (amcore или impeccable) или удалите поле, чтобы отложить выбор.'
    )
  )
}

export function uiDesignField(context, answers) {
  if (answers.uiDesign === undefined) return
  const current = readUiDesign(context, (en) => en)
  if (answers.uiDesign === current) return
  if (answers.uiDesign === 'defer') return { label, value: null }
  const team = answers.teamProcess ?? readMarkdownField(context, TEAM_PROCESS_FIELD)
  return {
    label,
    value: answers.uiDesign,
    insertAfterLabel: team ? TEAM_PROCESS_FIELD : 'Workflow mode',
  }
}

export function askUiDesign(context, { note, select, tr }) {
  note(
    'Standard AMCore uses product examples and an independent review. Choosing Impeccable makes its workflow required for new screens and major redesigns. When the layout is open, you compare three layouts in a browser. Only relevant steps apply to small fixes. Comparisons and additional reviews take time and extra agent usage. If you defer, standard AMCore applies until we discuss your first screen. Installation and execution require separate permission.',
    'Обычный AMCore включает проектирование по образцам продукта и независимую проверку. Если выбрать Impeccable, его правила станут обязательными для новых экранов и существенных переработок. При открытом выборе вы сравните три макета в браузере. Для точечных правок действуют только подходящие этапы. Сравнение и дополнительные проверки требуют времени и запросов к агентам. Если отложить решение, пока действует обычный AMCore. Вернёмся к выбору на первом экране. Установка и запуск требуют отдельного разрешения.'
  )
  return select(
    'uiDesign',
    tr('How should we design screens?', 'Как проектировать экраны?'),
    choices,
    readUiDesign(context, tr)
  )
}

export function printUiDesign(context, tr) {
  const mode = readUiDesign(context, tr)
  const [, en, ru] = choices.find(([key]) => key === mode)
  const suffix =
    mode === 'impeccable' ? tr('. Separate installation required.', '. Установка отдельно.') : ''
  console.log(tr('UI design', 'Проектирование экранов'), '—', tr(en, ru) + suffix)
}
