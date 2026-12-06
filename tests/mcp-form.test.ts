import test from 'node:test'
import assert from 'node:assert/strict'
import { parseMcpForm, mcpFormAnswers } from '../src/service/agents/mcp-form.ts'
import { validateFormValues } from '../src/shared/input-form.ts'
import { reactive } from 'vue'

test('MCP form parsing retains original enum values, required constraints and typed defaults', () => {
  const form = parseMcpForm('server', { type: 'object', required: ['count', 'confirmed', 'choice', 'multiple'], properties: {
    count: { type: 'integer', minimum: 1, maximum: 5, default: 2 },
    confirmed: { type: 'boolean', default: false },
    choice: { type: 'string', enum: ['', 'raw-id'], enumNames: ['Empty', 'Label'] },
    multiple: { type: 'array', minItems: 1, maxItems: 2, items: { anyOf: [{ const: 'raw-a', title: 'A' }, { const: 'raw-b', title: 'B' }] } },
    optional: { type: 'string' },
  } })
  assert.deepEqual(form.fields[2]?.options, [{ value: '', label: 'Empty' }, { value: 'raw-id', label: 'Label' }])
  assert.deepEqual({ ...mcpFormAnswers(form, { count: '3', confirmed: false, choice: '', multiple: ['raw-b'] }) }, { count: 3, confirmed: false, choice: '', multiple: ['raw-b'] })
  for (const values of [{ count: 1 }, { count: 1.5, confirmed: true, choice: 'raw-id', multiple: ['raw-a'] }, { count: 8, confirmed: false, choice: 'raw-id', multiple: ['raw-a'] }, { count: 2, confirmed: 'false', choice: 'raw-id', multiple: ['raw-a'] }, { count: 2, confirmed: true, choice: 'Label', multiple: ['raw-a'] }, { count: 2, confirmed: false, choice: '', multiple: ['raw-a', 'raw-a'] }, { count: 2, confirmed: false, choice: '', multiple: [] }, { count: 2, confirmed: false, choice: '', multiple: ['raw-a'], extra: 'injected' }]) assert.throws(() => mcpFormAnswers(form, values), /不符合/)
  assert.equal(Object.keys(validateFormValues(form, {}).errors).length, 4)
  const reactiveInput = reactive({ count: '3', confirmed: false, choice: '', multiple: ['raw-b'] })
  const serializable = mcpFormAnswers(form, reactiveInput)
  assert.doesNotThrow(() => structuredClone(serializable))
  reactiveInput.multiple.push('raw-a'); assert.deepEqual(serializable.multiple, ['raw-b'])
})

test('MCP forms reject unsupported or ambiguous schemas without discarding unknown validation rules', () => {
  for (const property of [{ type: 'object', properties: {} }, { type: 'string', pattern: '^private$' }, { type: 'string', format: 'password' }, { type: 'string', writeOnly: true }, { type: 'string', enum: ['a', 'a'] }, { type: 'string', enum: ['a', 'b'], enumNames: ['A'] }, { type: 'integer', minimum: 4, maximum: 1 }, { type: 'number', minimum: 1, default: 0 }, { type: 'string', oneOf: [{ const: 'a', title: 'A' }], default: 'b' }, { type: 'array', items: { type: 'string' } }]) assert.throws(() => parseMcpForm('server', { type: 'object', properties: { value: property } }))
  assert.throws(() => parseMcpForm('server', JSON.parse('{"type":"object","properties":{"__proto__":{"type":"string"}}}')))
  assert.throws(() => parseMcpForm('server', { type: 'object', properties: { value: { type: 'string' } }, required: ['missing'] }))
  assert.throws(() => parseMcpForm('server', { type: 'object', properties: {}, allOf: [] }))
})

test('MCP string format validation checks Unicode length, real dates and numeric input without coercing omissions', () => {
  const form = parseMcpForm('server', { type: 'object', properties: { text: { type: 'string', minLength: 1, maxLength: 2 }, email: { type: 'string', format: 'email' }, uri: { type: 'string', format: 'uri' }, date: { type: 'string', format: 'date' }, time: { type: 'string', format: 'date-time' }, number: { type: 'number', minimum: -2, maximum: 2 } } })
  assert.equal(Object.keys(validateFormValues(form, { text: '😀中', email: 'a@example.com', uri: 'https://example.com', date: '2024-02-29', time: '2024-02-29T08:00:00Z', number: '1.2e-1' }).errors).length, 0)
  for (const input of [{ text: '123' }, { email: 'invalid' }, { uri: 'relative' }, { date: '2026-02-29' }, { time: '2026-01-01T29:00:00Z' }, { number: '0x01' }, { number: Infinity }]) assert(Object.keys(validateFormValues(form, input).errors).length)
  assert.deepEqual({ ...mcpFormAnswers(form, { number: '' }) }, {})
  assert.deepEqual({ ...mcpFormAnswers(parseMcpForm('server', { type: 'object', properties: { value: { type: 'boolean', default: true } } }), {}) }, {})
})
