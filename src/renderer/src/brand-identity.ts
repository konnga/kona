import { t, liveI18n } from './i18n'
import type { BrandId } from './brand-icons'
import { USAGE_SOURCE_LABELS } from '../../shared/usage-sources'

const normalize = (value: string) => value.trim().toLowerCase().replace(/[\s_]+/g, '-')
const lookup = (map: Readonly<Record<string, BrandId>>, key: string): BrandId | undefined => Object.hasOwn(map, key) ? map[key] : undefined

const agentBrands: Readonly<Record<string, BrandId>> = {
  claude: 'claude', 'claude-code': 'claude',
  codex: 'openai', 'openai-codex': 'openai', chatgpt: 'openai',
  antigravity: 'antigravity', doubao: 'doubao',
  pi: 'pi', 'pi-desktop': 'pi', 'pi-coding-agent': 'pi', omp: 'pi', 'oh-my-pi': 'pi',
  workbuddy: 'workbuddy', 'workbuddy-ai': 'workbuddy', 'work-buddy': 'workbuddy',
  dsh: 'deepseek', deepseek: 'deepseek', 'deepseek-harness': 'deepseek',
  zcode: 'zai', zai: 'zai',
  qoder: 'qoder', 'qoder-cn': 'qoder', qodercn: 'qoder', trae: 'trae',
  gemini: 'gemini', 'gemini-cli': 'gemini',
  openclaw: 'openclaw', 'open-claw': 'openclaw',
  autoclaw: 'zhipu', 'auto-claw': 'zhipu',
  deveco: 'huawei', 'deveco-code': 'huawei', 'codearts-agent': 'huaweicloud',
  hermes: 'hermesagent', 'hermes-agent': 'hermesagent',
  kimi: 'kimi', 'kimi-code': 'kimi', 'kimi-cli': 'kimi',
  roocode: 'roocode', 'roo-code': 'roocode',
  kiro: 'kiro', cline: 'cline', amp: 'amp',
  qwen: 'qwen', 'qwen-code': 'qwen', qwenwork: 'qwen', 'qwen-work': 'qwen',
  codebuddy: 'codebuddy', 'code-buddy': 'codebuddy',
  'minimax-code': 'minimax', 'minimax-code-global': 'minimax', mcode: 'minimax',
  cursor: 'cursor', opencode: 'opencode', 'open-code': 'opencode',
  copilot: 'githubcopilot', 'github-copilot': 'githubcopilot', 'copilot-cli': 'githubcopilot',
  grok: 'grok', 'grok-build': 'grok',
  mimo: 'xiaomimimo', mimocode: 'xiaomimimo',
  kilo: 'kilocode', 'kilo-cli': 'kilocode', kilocode: 'kilocode', 'kilo-code': 'kilocode',
  goose: 'goose', 'command-code': 'commandcode', windsurf: 'windsurf',
}

export function agentBrand(agent: string): BrandId | undefined {
  return lookup(agentBrands, normalize(agent))
}

const providerBrands: Readonly<Record<string, BrandId>> = {
  anthropic: 'anthropic', openai: 'openai', deepseek: 'deepseek', zhipu: 'zhipu',
  moonshot: 'kimi', minimax: 'minimax', openrouter: 'openrouter', ollama: 'ollama',
}

export function providerBrand(presetId?: string): BrandId | undefined {
  return presetId ? lookup(providerBrands, presetId) : undefined
}

// Sources without a LobeHub mark get their own neutral initials.
export function agentInitials(agent: string): string | undefined {
  const key = normalize(agent)
  if (!Object.hasOwn(USAGE_SOURCE_LABELS, key)) return undefined
  const [first, ...rest] = USAGE_SOURCE_LABELS[key]!.replace(/([a-z])([A-Z])/g, '$1 $2').split(/[\s-]+/)
  return ((first?.charAt(0) ?? '') + (rest.at(-1)?.charAt(0) ?? '')).toUpperCase()
}

const modelNamespaces: Readonly<Record<string, BrandId>> = {
  anthropic: 'claude', 'google-vertex-anthropic': 'claude',
  openai: 'openai', google: 'google', 'google-vertex': 'google',
  deepseek: 'deepseek', 'deepseek-ai': 'deepseek',
  alibaba: 'alibaba', 'alibaba-cn': 'alibaba', qwen: 'qwen',
  moonshot: 'moonshot', moonshotai: 'moonshot', 'moonshotai-cn': 'moonshot', kimi: 'kimi',
  minimax: 'minimax', 'minimax-cn': 'minimax',
  mistral: 'mistral', 'mistral-cn': 'mistral', mistralai: 'mistral',
  xai: 'grok', 'x-ai': 'grok',
  meta: 'meta', 'meta-llama': 'meta',
  zai: 'zai', 'z-ai': 'zai', zhipu: 'zhipu', zhipuai: 'zhipu', thudm: 'zhipu',
  xiaomi: 'xiaomimimo', cursor: 'cursor',
  tencent: 'hunyuan', hunyuan: 'hunyuan',
  stepfun: 'stepfun', 'stepfun-ai': 'stepfun',
  inclusionai: 'antgroup', meituan: 'longcat', sapiens: 'agnesai',
  cohere: 'cohere', 'cohere-for-ai': 'cohere', ai21: 'ai21',
  amazon: 'aws', aws: 'aws', 'amazon-bedrock': 'aws',
  azure: 'azure', 'azure-cognitive-services': 'azure',
  baidu: 'baidu', bytedance: 'bytedance', volcengine: 'volcengine',
  nvidia: 'nvidia', '01-ai': 'yi',
  perplexity: 'perplexity', 'perplexity-agent': 'perplexity',
  groq: 'groq', cerebras: 'cerebras',
  cloudflare: 'cloudflare', 'cloudflare-ai-gateway': 'cloudflare',
  fireworks: 'fireworks', 'fireworks-ai': 'fireworks',
  huggingface: 'huggingface', together: 'together', togetherai: 'together',
}

// Resolve the actual model before its hosting provider (groq/llama is Meta).
const modelFamilies: readonly (readonly [RegExp, BrandId])[] = [
  [/^(?:claude|opus|sonnet|haiku|fable|mythos)(?:[-.:]|$)/, 'claude'],
  [/^(?:gpt|chatgpt)(?:\d|[-.:]|$)|^o[1-9](?:[-.:]|$)/, 'openai'],
  [/^codex(?:[-.:]|$)/, 'openai'],
  [/^gemini(?:[-.:]|$)/, 'gemini'],
  [/^gemma(?:\d|[-.:]|$)/, 'gemma'],
  [/^(?:qwen|qwq|qvq)(?:\d|[-.:]|$)/, 'qwen'],
  [/^deepseek(?:[-.:]|$)/, 'deepseek'],
  [/^grok(?:[-.:]|$)/, 'grok'],
  [/^kimi(?:[-.:]|$)|^k[23](?:[pd]\d|[.\-]\d|$)/, 'kimi'],
  [/^moonshot(?:[-.:]|$)/, 'moonshot'],
  [/^minimax(?:[-.:]|$)/, 'minimax'],
  [/^(?:(?:open|labs)-)?(?:mistral|mixtral|ministral|codestral|devstral|magistral|pixtral|voxtral|leanstral)(?:\d|[-.:]|$)/, 'mistral'],
  [/^(?:(?:meta-)?llama|muse)(?:\d|[-.:]|$)/, 'meta'],
  [/^(?:command|cohere|aya)(?:[-.:]|$)/, 'cohere'],
  [/^(?:jamba|j2|ai21)(?:[-.:]|$)/, 'ai21'],
  [/^(?:nova|titan)(?:[-.:]|$)/, 'aws'],
  [/^doubao(?:[-.:]|$)/, 'doubao'],
  [/^(?:hunyuan(?:[-.:]|$)|hy\d)/, 'hunyuan'],
  [/^(?:glm|chatglm|zhipu)(?:\d|[-.:]|$)/, 'zhipu'],
  // Ox Alpha aliases already resolve to GLM in the bundled price catalog.
  [/^ox-?alpha(?:-free)?$/, 'zhipu'],
  [/^ernie(?:\d|[-.:]|$)/, 'baidu'],
  [/^yi(?:[-.:]|$)/, 'yi'],
  [/^step(?:\d|[-.:]|$)/, 'stepfun'],
  [/^longcat(?:[-.:]|$)/, 'longcat'],
  [/^(?:ling|ring)-\d/, 'antgroup'],
  [/^agnes(?:[-.:]|$)/, 'agnesai'],
  [/^mimo(?:[-.:]|$)/, 'xiaomimimo'],
  [/^(?:sonar|perplexity)(?:[-.:]|$)/, 'perplexity'],
  [/^(?:nvidia|nemotron)(?:[-.:]|$)/, 'nvidia'],
  [/^composer(?:[-.:]|$)/, 'cursor'],
]

export function modelBrand(model: string): BrandId | undefined {
  const normalized = normalize(model)
  // Explicit WorkBuddy routes keep the product mark, including unknown models.
  if (/^workbuddy(?:-ai)?(?:\/|$)/.test(normalized)) return 'workbuddy'
  const parts = normalized.split('/').filter(Boolean)
  const name = (parts.at(-1) ?? '').replace(/^ft:/, '')
    .replace(/^(?:(?:us|eu|apac|global)\.)?(?:anthropic|amazon|google|meta|cohere|ai21|mistral)\./, '')
  for (const [pattern, brand] of modelFamilies) if (pattern.test(name)) return brand
  for (const namespace of parts.slice(0, -1).reverse()) {
    const brand = lookup(modelNamespaces, namespace)
    if (brand) return brand
  }
  return undefined
}

export interface ModelVendorInfo {
  key: string
  label: string
  brand?: BrandId
}

const VENDOR_BY_BRAND: Readonly<Partial<Record<BrandId, ModelVendorInfo>>> = liveI18n(() => ({
  claude: { key: 'anthropic', label: 'Anthropic', brand: 'claude' },
  anthropic: { key: 'anthropic', label: 'Anthropic', brand: 'claude' },
  openai: { key: 'openai', label: 'OpenAI', brand: 'openai' },
  gemini: { key: 'google', label: 'Google', brand: 'gemini' },
  google: { key: 'google', label: 'Google', brand: 'gemini' },
  gemma: { key: 'google', label: 'Google', brand: 'gemini' },
  deepseek: { key: 'deepseek', label: 'DeepSeek', brand: 'deepseek' },
  zhipu: { key: 'zhipu', label: t('智谱 GLM'), brand: 'zhipu' },
  zai: { key: 'zhipu', label: t('智谱 GLM'), brand: 'zhipu' },
  minimax: { key: 'minimax', label: 'MiniMax', brand: 'minimax' },
  grok: { key: 'xai', label: 'xAI', brand: 'grok' },
  kimi: { key: 'moonshot', label: 'Moonshot / Kimi', brand: 'kimi' },
  moonshot: { key: 'moonshot', label: 'Moonshot / Kimi', brand: 'kimi' },
  qwen: { key: 'qwen', label: t('通义千问'), brand: 'qwen' },
  alibaba: { key: 'qwen', label: t('通义千问'), brand: 'qwen' },
  meta: { key: 'meta', label: 'Meta', brand: 'meta' },
  mistral: { key: 'mistral', label: 'Mistral', brand: 'mistral' },
  doubao: { key: 'bytedance', label: t('字节豆包'), brand: 'doubao' },
  bytedance: { key: 'bytedance', label: t('字节豆包'), brand: 'doubao' },
  volcengine: { key: 'bytedance', label: t('字节豆包'), brand: 'doubao' },
  hunyuan: { key: 'tencent', label: t('腾讯混元'), brand: 'hunyuan' },
  stepfun: { key: 'stepfun', label: t('阶跃星辰'), brand: 'stepfun' },
  cohere: { key: 'cohere', label: 'Cohere', brand: 'cohere' },
  yi: { key: 'yi', label: t('零一万物'), brand: 'yi' },
  baidu: { key: 'baidu', label: t('百度文心'), brand: 'baidu' },
  nvidia: { key: 'nvidia', label: 'NVIDIA', brand: 'nvidia' },
  perplexity: { key: 'perplexity', label: 'Perplexity', brand: 'perplexity' },
  aws: { key: 'aws', label: 'Amazon', brand: 'aws' },
  xiaomimimo: { key: 'xiaomi', label: t('小米 MiMo'), brand: 'xiaomimimo' },
  antgroup: { key: 'antgroup', label: t('蚂蚁百灵'), brand: 'antgroup' },
  longcat: { key: 'meituan', label: t('美团 LongCat'), brand: 'longcat' },
  ai21: { key: 'ai21', label: 'AI21', brand: 'ai21' },
  workbuddy: { key: 'workbuddy', label: 'WorkBuddy', brand: 'workbuddy' },
  cursor: { key: 'cursor', label: 'Cursor', brand: 'cursor' },
}))

export function modelVendor(model: string): ModelVendorInfo {
  const brand = modelBrand(model)
  if (!brand) return { key: 'other', label: t('其他模型') }
  return VENDOR_BY_BRAND[brand] ?? { key: brand, label: brand, brand }
}
