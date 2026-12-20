import { LOCALE_CATALOGUES } from './settings-files.mjs'
import { removeMarkdownFields, setMarkdownField } from './actions.mjs'
import { jsonPatchTransform } from './content-transforms.mjs'

const field = (name, value) => ({ location: `markdown:field:${name}`, value })
const json = (name, value) => ({ location: `json:${name}`, value })

function contextClaims(params) {
  return params.fields.map(({ label, value }) => field(label, value))
}

function applyContext(content, params) {
  return params.fields.reduce(
    (current, operation) =>
      operation.value === null
        ? removeMarkdownFields(current, [operation.label])
        : setMarkdownField(current, operation),
    content
  )
}

const jsonDefinition = (prefix) => ({
  claims: (params) =>
    Object.entries(params).map(([name, value]) => json(`${prefix}.${name}`, value)),
  apply: (content, params) => jsonPatchTransform(params)(content),
})

const definitions = new Map([
  ['brand.context-fields', { claims: contextClaims, apply: applyContext }],
  ['brand.package-fields', jsonDefinition('package')],
  ...LOCALE_CATALOGUES.map((locale) => [
    `brand.messages-${locale}-meta`,
    jsonDefinition(`messages.${locale}`),
  ]),
])

export function brandContentDefinition(operationKey) {
  return definitions.get(operationKey)
}
