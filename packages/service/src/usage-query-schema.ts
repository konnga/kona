import { t } from '@kona/shared/i18n'
import { z } from 'zod'
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value)
export const usageQuerySchema = z.object({
  days: z.union([z.literal(0), z.literal(1), z.literal(7), z.literal(30), z.literal(90), z.literal(365)]),
  timeZone: z.string().min(1).max(100).refine(value => { try { new Intl.DateTimeFormat('en', { timeZone: value }); return true } catch { return false } }),
  date: isoDate.optional(),
  startDate: isoDate.optional(),
  endDate: isoDate.optional(),
  agents: z.array(z.string().max(100)).max(50).optional(), agent: z.string().max(100).optional(),
  project: z.string().max(500).optional(), scope: z.enum(['all', 'kona']).optional(), model: z.string().max(500).optional(),
  session: z.string().max(2000).optional(), hour: z.number().int().min(0).max(23).optional(),
}).strict().refine(value => !value.startDate || !value.endDate || value.startDate <= value.endDate, t('开始日期不能晚于结束日期'))
const price = z.number().finite().min(0).max(1e6)
export const usagePriceRuleSchema = z.object({
  source: z.string().trim().max(100), model: z.string().trim().min(1).max(500), target: z.string().trim().min(1).max(500).nullable(),
  rate: z.object({ input: price, output: price, cache_read: price.optional(), cache_write: price.optional() }).strict().nullable(),
}).strict().refine(rule => (rule.target === null) !== (rule.rate === null), t('请选择模型映射或自定义价格'))
export const usageDetailSchema = z.object({ query: usageQuerySchema, view: z.enum(['models', 'sessions', 'records']), filter: z.enum(['all', 'unpriced', 'missing']).optional(), cursor: z.string().max(300).optional(), limit: z.number().int().min(1).max(100).optional() }).strict()
