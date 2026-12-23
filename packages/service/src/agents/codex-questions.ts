import { t } from '@kona/shared/i18n'
import type { Question } from '@kona/shared/protocol'
import { record } from './json-process'

const forbidden = new Set(['__proto__', 'prototype', 'constructor'])
export function codexQuestions(value: unknown): Question[] {
  if (!Array.isArray(value) || !value.length || value.length > 30) throw new Error(t('Codex 补充问题数量无效。'))
  const ids = new Set<string>()
  return value.map(raw => {
    const question = record(raw)
    if (typeof question.id !== 'string' || !question.id || question.id.length > 128 || forbidden.has(question.id) || ids.has(question.id)
      || typeof question.question !== 'string' || !question.question || question.question.length > 10000
      || question.isSecret !== undefined && typeof question.isSecret !== 'boolean') throw new Error(t('Codex 补充问题格式无效。'))
    ids.add(question.id)
    if (question.options != null && (!Array.isArray(question.options) || question.options.length > 100
      || question.options.some((option: unknown) => typeof record(option).label !== 'string' || !record(option).label || record(option).label.length > 2000))) throw new Error(t('Codex 补充问题选项无效。'))
    return { id: question.id, text: question.question, options: question.isSecret ? [] : (question.options ?? []).map((option: { label: string }) => option.label), ...(question.isSecret ? { secret: true } : {}) }
  })
}

/** Answers are a transport payload only; never attach them to a conversation item. */
export function codexQuestionAnswers(questions: Question[], allowed: boolean, values: Record<string, string> = {}): Record<string, { answers: string[] }> {
  if (!allowed) return Object.fromEntries(questions.map(question => [question.id, { answers: [] }]))
  if (Object.keys(values).some(id => !questions.some(question => question.id === id))) throw new Error(t('回答包含未请求的字段。'))
  let length = 0
  return Object.fromEntries(questions.map(question => {
    const value = Object.hasOwn(values, question.id) ? values[question.id] : ''
    if (typeof value !== 'string' || value.length > 20000 || (length += value.length) > 100000) throw new Error(t('回答超出长度限制。'))
    if (question.secret && !value) throw new Error(t('请填写私密输入，或选择跳过。'))
    return [question.id, { answers: [value] }]
  }))
}
