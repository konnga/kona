// Shared protocol sample, not a vendor response or real user data.
export const mcpFormSchema = {
  type: 'object',
  required: ['name', 'count', 'confirm', 'region', 'formats'],
  properties: {
    name: { type: 'string', title: '名称', minLength: 1, maxLength: 30 },
    count: { type: 'integer', title: '数量', minimum: 1, maximum: 10, default: 2 },
    confirm: { type: 'boolean', title: '确认信息' },
    region: { type: 'string', title: '区域', oneOf: [{ const: 'cn-east', title: '华东' }, { const: 'cn-south', title: '华南' }] },
    formats: { type: 'array', title: '格式', minItems: 1, maxItems: 2, items: { anyOf: [{ const: 'md', title: 'Markdown' }, { const: 'txt', title: '纯文本' }] } },
    note: { type: 'string', title: '备注', description: '可以留空', maxLength: 100 },
  },
}
