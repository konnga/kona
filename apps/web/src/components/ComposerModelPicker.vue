<script lang="ts">
import type { AgentModel } from '@kona/shared/agent-models'

const MAX_CATALOG_CACHE = 40
const catalogCache = new Map<string, AgentModel[]>()

function rememberCatalog(key: string, items: AgentModel[]) {
  if (catalogCache.has(key)) catalogCache.delete(key)
  catalogCache.set(key, items)
  while (catalogCache.size > MAX_CATALOG_CACHE) {
    const oldest = catalogCache.keys().next().value
    if (oldest !== undefined) catalogCache.delete(oldest)
  }
}
</script>

<script setup lang="ts">
import { t } from '../i18n'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { BButton, BPopover, BScrollArea, BSearchField, BSlider, BSpinner } from '@buddy-ui/vue'
import { Check, CircleAlert, RefreshCw } from '@lucide/vue'
import type { AgentId } from '@kona/shared/protocol'
import type { CodexModelSelection } from '@kona/shared/agent-models'
import {
  PROVIDER_CAPABLE_AGENTS,
  parseProviderProfileId,
  providerAppliesToAgent,
  providerProfileId,
  type ModelProvider,
} from '@kona/shared/model-providers'
import { isWorkbuddyAgent } from '@kona/shared/workbuddy-runtime'
import AgentIcon from './AgentIcon.vue'
import BrandIcon from './BrandIcon.vue'
import EmptyStateIllustration from './EmptyStateIllustration.vue'
import { modelBrand } from '../brand-identity'

const DEFAULT_CODEX_EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'] as const

const props = defineProps<{
  agentId: AgentId
  agentName?: string | undefined
  projectId: string
  sessionId?: string | undefined
  selectedProfileId?: string | undefined
  selectedProfileName?: string | undefined
  currentModel?: string | undefined
  currentEffort?: string | null | undefined
  currentContextWindow?: string | null | undefined
  disabled: boolean
}>()
const emit = defineEmits<{ profileChanged: []; openProviders: [] }>()
const selection = defineModel<CodexModelSelection | null>({ required: true })
const open = ref(false), loading = ref(false), nativeLoading = ref(false), switchingProvider = ref(false), error = ref(''), switchError = ref(''), query = ref('')
const catalog = ref<AgentModel[] | null>(null)
const nativeCatalog = ref<AgentModel[] | null>(null)
const providers = ref<ModelProvider[]>([])
const supportsProviders = computed(() => !props.sessionId && PROVIDER_CAPABLE_AGENTS.includes(props.agentId))
const compatibleProviders = computed(() =>
  providers.value.filter(provider => providerAppliesToAgent(provider, props.agentId)),
)
const activeProfileId = computed(() => props.selectedProfileId ?? '')
const activeProviderId = computed(() => parseProviderProfileId(activeProfileId.value)?.providerId ?? '')
const nativeProfileId = computed(() => activeProviderId.value ? '' : activeProfileId.value)
const activeProvider = computed(() => compatibleProviders.value.find(provider => provider.id === activeProviderId.value) ?? null)
const activeProviderDefaultName = computed(() => {
  const provider = activeProvider.value
  if (!provider) return ''
  const id = provider.defaultModel || provider.models.find(m => m.enabled)?.id || ''
  if (!id) return ''
  return provider.models.find(m => m.id === id)?.name || id
})
function cacheKeyFor(profileId: string): string {
  return props.sessionId
    ? `session:${props.sessionId}:${profileId}`
    : `agent:${props.agentId}:${props.projectId}:${profileId}`
}
const cacheKey = computed(() => cacheKeyFor(activeProfileId.value))
const modelId = computed(() => selection.value?.model || props.currentModel || '')
const defaultOption = computed(() => catalog.value?.find(option => option.isDefault) ?? catalog.value?.[0] ?? null)
const model = computed(() => catalog.value?.find(option => option.id === modelId.value))
const effectiveModel = computed(() => model.value ?? (!modelId.value ? defaultOption.value : null))
const modelName = computed(() =>
  model.value?.name
  || modelId.value
  || activeProviderDefaultName.value
  || defaultOption.value?.name
  || (loading.value ? t('读取模型…') : t('选择模型')),
)

const activeCatalogModels = computed<Array<AgentModel & { external?: boolean }>>(() => {
  const list = catalog.value ?? []
  if (!modelId.value || list.some(option => option.id === modelId.value)) return list
  return [{ id: modelId.value, name: modelId.value, external: true }, ...list]
})

function splitModelGroup(name: string): { group: string; label: string } {
  const sep = name.indexOf(' · ')
  if (sep <= 0) return { group: '', label: name }
  const group = name.slice(0, sep).trim()
  const label = name.slice(sep + 3).trim()
  if (!group || !label) return { group: '', label: name }
  return { group, label }
}

function providerModelIdForAgent(providerId: string, rawModelId: string): string {
  if (props.agentId === 'pi') return `kona/${rawModelId}`
  if (props.agentId === 'dsh') return JSON.stringify([`kona-${providerId}`, rawModelId])
  if (props.agentId === 'zcode') {
    const prefix = `kona-${providerId}/`
    return rawModelId.startsWith(prefix) ? rawModelId : `${prefix}${rawModelId}`
  }
  if (isWorkbuddyAgent(props.agentId)) return `custom-local:${rawModelId}`
  return rawModelId
}

function providerModelsLocal(provider: ModelProvider): AgentModel[] {
  const enabled = provider.models.filter(m => m.enabled)
  const rawList = enabled.length
    ? enabled
    : (provider.defaultModel ? [{ id: provider.defaultModel, name: provider.defaultModel, enabled: true, reasoning: false }] : [])
  const defaultId = provider.defaultModel || rawList[0]?.id || ''
  return rawList.map(m => ({
    id: providerModelIdForAgent(provider.id, m.id),
    name: m.name?.trim() || m.id,
    ...(m.id === defaultId ? { isDefault: true as const } : {}),
    ...(props.agentId === 'codex' && m.reasoning ? { reasoning: { levels: ['low', 'medium', 'high'], defaultLevel: 'medium' } } : {}),
  }))
}

interface PickerModelItem {
  key: string
  profileId: string
  option: AgentModel & { external?: boolean }
  displayLabel: string
  searchText: string
  isDefault: boolean
}

interface ModelGroupSection {
  key: string
  label: string
  profileId: string
  items: PickerModelItem[]
}

const allModelSections = computed<ModelGroupSection[]>(() => {
  const sections: ModelGroupSection[] = []

  const appendCatalog = (
    list: Array<AgentModel & { external?: boolean }>,
    profileId: string,
    fallbackGroupLabel: string,
    allowPrefixGrouping: boolean,
    keyPrefix: string,
  ) => {
    if (!list.length) return
    const defaultItemId = (list.find(item => item.isDefault) ?? list[0])?.id
    const nonExternal = list.filter(item => !item.external)
    const groupedByPrefix = allowPrefixGrouping
      && nonExternal.length > 0
      && nonExternal.every(item => splitModelGroup(item.name).group !== '')

    if (!groupedByPrefix) {
      sections.push({
        key: `${keyPrefix}:${fallbackGroupLabel || 'all'}`,
        label: fallbackGroupLabel,
        profileId,
        items: list.map(option => ({
          key: `${profileId}\0${option.id}`,
          profileId,
          option,
          displayLabel: option.name,
          searchText: `${fallbackGroupLabel} ${option.name} ${option.id}`,
          isDefault: Boolean(option.isDefault || option.id === defaultItemId),
        })),
      })
      return
    }

    const byKey = new Map<string, ModelGroupSection>()
    for (const option of list) {
      const { group, label } = option.external ? { group: '', label: option.name } : splitModelGroup(option.name)
      const sectionKey = group ? `${keyPrefix}:group:${group}` : `${keyPrefix}:ungrouped`
      let section = byKey.get(sectionKey)
      if (!section) {
        section = { key: sectionKey, label: group, profileId, items: [] }
        byKey.set(sectionKey, section)
        sections.push(section)
      }
      section.items.push({
        key: `${profileId}\0${option.id}`,
        profileId,
        option,
        displayLabel: label,
        searchText: `${group} ${label} ${option.name} ${option.id}`,
        isDefault: Boolean(option.isDefault || option.id === defaultItemId),
      })
    }
  }

  if (!supportsProviders.value) {
    appendCatalog(activeCatalogModels.value, activeProfileId.value, '', !activeProviderId.value, 'active')
    return sections
  }

  const nativeList = !activeProviderId.value ? activeCatalogModels.value : (nativeCatalog.value ?? [])
  const customProviders = compatibleProviders.value
  const hasCustomProviders = customProviders.length > 0

  appendCatalog(
    nativeList,
    nativeProfileId.value,
    hasCustomProviders ? t('本机配置') : '',
    true,
    'native',
  )

  for (const provider of customProviders) {
    const pid = providerProfileId(provider.id, props.agentId)
    const list = pid === activeProfileId.value && activeCatalogModels.value.length
      ? activeCatalogModels.value
      : providerModelsLocal(provider)
    appendCatalog(list, pid, provider.name, false, `provider:${provider.id}`)
  }

  return sections
})

const totalModelCount = computed(() => allModelSections.value.reduce((sum, section) => sum + section.items.length, 0))

function unwrapModelId(rawId: string): string {
  if (rawId.startsWith('[')) {
    try {
      const parsed = JSON.parse(rawId)
      if (Array.isArray(parsed) && typeof parsed[1] === 'string') return parsed[1]
    } catch { /* ignore */ }
  }
  return rawId.replace(/^custom-local:/, '')
}

function modelBrandForItem(item: PickerModelItem) {
  return modelBrand(unwrapModelId(item.option.id))
    ?? modelBrand(item.displayLabel)
    ?? modelBrand(item.option.name)
}

const triggerModelBrand = computed(() => {
  if (modelId.value) {
    return modelBrand(unwrapModelId(modelId.value))
      ?? modelBrand(model.value?.name ?? '')
  }
  return modelBrand(effectiveModel.value?.id ? unwrapModelId(effectiveModel.value.id) : '')
    ?? modelBrand(effectiveModel.value?.name ?? '')
    ?? modelBrand(activeProviderDefaultName.value)
})

const popoverWidth = computed(() => {
  let maxUnits = 24
  for (const section of allModelSections.value) {
    for (const item of section.items) {
      let units = 0
      for (const ch of item.displayLabel) units += ch.charCodeAt(0) > 0x7f ? 1.75 : 1
      if (item.option.external || item.isDefault) units += 6
      if (units > maxUnits) maxUnits = units
    }
  }
  return Math.min(480, Math.max(320, Math.ceil(maxUnits * 7.8 + 100)))
})

const levels = computed(() => {
  const modelLevels = effectiveModel.value?.reasoning?.levels
  if (modelLevels?.length) {
    const current = selection.value ? selection.value.effort : props.currentEffort
    return current && !modelLevels.includes(current) ? [...modelLevels, current] : modelLevels
  }
  const fallback = props.agentId === 'codex'
    ? (catalog.value?.find(option => (option.reasoning?.levels.length ?? 0) > 1)?.reasoning?.levels
      ?? ((props.currentEffort || selection.value?.effort) ? [...DEFAULT_CODEX_EFFORT_LEVELS] : []))
    : []
  const current = selection.value ? selection.value.effort : props.currentEffort
  if (current && fallback.length && !fallback.includes(current)) return [...fallback, current]
  return fallback
})

const effort = computed(() => {
  const current = selection.value ? selection.value.effort : props.currentEffort
  if (current && (!levels.value.length || levels.value.includes(current))) return current
  return effectiveModel.value?.reasoning?.defaultLevel
    ?? (props.agentId === 'codex' ? catalog.value?.find(option => option.reasoning?.defaultLevel)?.reasoning?.defaultLevel : undefined)
    ?? ''
})

const effortIndex = computed(() => {
  const idx = levels.value.indexOf(effort.value)
  return idx >= 0 ? idx : 0
})

const effortRatio = computed(() => {
  const max = Math.max(1, levels.value.length - 1)
  return Math.min(1, Math.max(0, effortIndex.value / max))
})

const effortCanvas = ref<HTMLCanvasElement | null>(null)
let particleRaf = 0
let reducedMotion = false

type EffortVisualTier = 'off' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'

interface EffortParticleProfile {
  tier: EffortVisualTier
  count: number
  speed: number
  swirl: number
  sizeMin: number
  sizeMax: number
  twinkleFreq: number
  glow: number
  trailLen: number
  haloThreshold: number
  starRatio: number
  colors: readonly string[]
  burstCount: number
}

function resolveEffortTier(ratio: number): EffortVisualTier {
  const level = effort.value.toLowerCase()
  if (level === 'disabled' || level === 'off' || level === 'none') return 'off'
  if (level === 'max') return 'max'
  if (level === 'xhigh') return 'xhigh'
  if (level === 'high') return 'high'
  if (level === 'medium' || level === 'enabled') return 'medium'
  if (level === 'minimal' || level === 'low') return 'low'
  if (ratio >= 0.92) return 'max'
  if (ratio >= 0.72) return 'xhigh'
  if (ratio >= 0.48) return 'high'
  if (ratio >= 0.22) return 'medium'
  return 'low'
}

function particleProfile(ratio: number): EffortParticleProfile {
  const tier = resolveEffortTier(ratio)
  switch (tier) {
    case 'off':
      return {
        tier, count: 0, speed: 0, swirl: 0, sizeMin: 0.8, sizeMax: 1.0,
        twinkleFreq: 1, glow: 0, trailLen: 0, haloThreshold: 99, starRatio: 0,
        colors: ['255,255,255'], burstCount: 0,
      }
    case 'low':
      return {
        tier, count: 4, speed: 8, swirl: 3, sizeMin: 0.8, sizeMax: 1.15,
        twinkleFreq: 1.4, glow: 0.45, trailLen: 0, haloThreshold: 99, starRatio: 0,
        colors: ['255,255,255'], burstCount: 3,
      }
    case 'medium':
      return {
        tier, count: 9, speed: 20, swirl: 6, sizeMin: 0.85, sizeMax: 1.4,
        twinkleFreq: 2.3, glow: 0.65, trailLen: 3, haloThreshold: 1.32, starRatio: 0,
        colors: ['255,255,255', '255,244,225'], burstCount: 5,
      }
    case 'high':
      return {
        tier, count: 15, speed: 40, swirl: 10, sizeMin: 0.9, sizeMax: 1.65,
        twinkleFreq: 3.4, glow: 0.82, trailLen: 6, haloThreshold: 1.35, starRatio: 0.16,
        colors: ['255,255,255', '255,240,210', '255,214,160'], burstCount: 7,
      }
    case 'xhigh':
      return {
        tier, count: 21, speed: 66, swirl: 14, sizeMin: 0.95, sizeMax: 1.85,
        twinkleFreq: 4.6, glow: 0.92, trailLen: 10, haloThreshold: 1.35, starRatio: 0.24,
        colors: ['255,255,255', '255,236,179', '255,200,120'], burstCount: 9,
      }
    case 'max':
      return {
        tier, count: 28, speed: 94, swirl: 18, sizeMin: 1.0, sizeMax: 2.0,
        twinkleFreq: 5.8, glow: 0.98, trailLen: 14, haloThreshold: 1.3, starRatio: 0.3,
        colors: ['255,255,255', '255,245,190', '253,224,71', '255,186,105'], burstCount: 11,
      }
  }
}

interface EffortParticle {
  x: number
  y: number
  speedFactor: number
  vy: number
  r: number
  phase: number
  freqFactor: number
  alpha: number
  color: string
  star: boolean
  burst: boolean
  life: number
  maxLife: number
  vx: number
}

const particles: EffortParticle[] = []
let lastParticleTick = 0

function pickColor(colors: readonly string[]): string {
  return colors[Math.floor(Math.random() * colors.length)] ?? '255,255,255'
}

function spawnDriftParticle(fillW: number, h: number, profile: EffortParticleProfile, randomX = true): EffortParticle {
  const margin = 4
  const usableW = Math.max(12, fillW - margin * 2)
  const r = profile.sizeMin + Math.random() * (profile.sizeMax - profile.sizeMin)
  return {
    x: randomX ? margin + Math.random() * usableW : margin + Math.random() * Math.min(14, usableW),
    y: 3.5 + Math.random() * Math.max(4, h - 7),
    speedFactor: 0.5 + Math.random() * 0.9,
    vy: (Math.random() - 0.5) * 12,
    r,
    phase: Math.random() * Math.PI * 2,
    freqFactor: 0.65 + Math.random() * 0.85,
    alpha: 0.35 + Math.random() * 0.65,
    color: pickColor(profile.colors),
    star: Math.random() < profile.starRatio,
    burst: false,
    life: 0,
    maxLife: 0,
    vx: 0,
  }
}

function drawSparkleStar(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, alpha: number) {
  const arm = r * 2.4
  ctx.strokeStyle = `rgba(${color}, ${Math.min(0.95, alpha).toFixed(3)})`
  ctx.lineWidth = Math.max(0.75, r * 0.45)
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(x - arm, y)
  ctx.lineTo(x + arm, y)
  ctx.moveTo(x, y - arm)
  ctx.lineTo(x, y + arm)
  ctx.stroke()
}

const MAX_BURST_PARTICLES = 18

function emitEffortBurst() {
  if (reducedMotion || !open.value) return
  const canvas = effortCanvas.value
  if (!canvas) return
  const w = canvas.clientWidth
  const h = canvas.clientHeight
  if (!w || !h) return
  const profile = particleProfile(effortRatio.value)
  if (!profile.burstCount) return
  let existingBurst = 0
  for (const p of particles) if (p.burst) existingBurst++
  const toAdd = Math.min(profile.burstCount, Math.max(0, MAX_BURST_PARTICLES - existingBurst))
  if (!toAdd) return
  const thumbRadius = 14
  const cx = thumbRadius + Math.max(0, w - thumbRadius * 2) * effortRatio.value
  const cy = h / 2
  for (let i = 0; i < toAdd; i++) {
    const angle = Math.PI * (0.55 + Math.random() * 0.9) + (Math.random() - 0.5) * 0.4
    const speed = (28 + profile.speed * 0.6) * (0.55 + Math.random() * 0.85)
    particles.push({
      x: cx - 4 + (Math.random() - 0.5) * 6,
      y: cy + (Math.random() - 0.5) * 10,
      speedFactor: 1,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed * 0.5,
      r: profile.sizeMin + Math.random() * (profile.sizeMax - profile.sizeMin + 0.25),
      phase: Math.random() * Math.PI * 2,
      freqFactor: 1.5,
      alpha: 0.95,
      color: pickColor(profile.colors),
      star: Math.random() < profile.starRatio * 1.4,
      burst: true,
      life: 0,
      maxLife: 0.36 + Math.random() * 0.26,
    })
  }
}

function stopParticleLoop() {
  if (particleRaf) {
    cancelAnimationFrame(particleRaf)
    particleRaf = 0
  }
  particles.length = 0
}

function startParticleLoop() {
  stopParticleLoop()
  if (typeof window === 'undefined' || !open.value || levels.value.length <= 1) return
  reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
  const canvas = effortCanvas.value
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  lastParticleTick = performance.now()
  let lastTier: EffortVisualTier = resolveEffortTier(effortRatio.value)
  let cachedCssW = 0
  let cachedCssH = 0
  const FRAME_INTERVAL_MS = 1000 / 36

  const render = (now: number) => {
    if (!open.value || !effortCanvas.value) {
      particleRaf = 0
      return
    }
    const elapsedMs = now - lastParticleTick
    if (!reducedMotion && elapsedMs < FRAME_INTERVAL_MS) {
      particleRaf = requestAnimationFrame(render)
      return
    }
    const dt = Math.min(0.05, Math.max(0.008, elapsedMs / 1000))
    lastParticleTick = now

    if (!cachedCssW || !cachedCssH) {
      cachedCssW = canvas.clientWidth
      cachedCssH = canvas.clientHeight
      if (!cachedCssW || !cachedCssH) {
        particleRaf = requestAnimationFrame(render)
        return
      }
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.round(cachedCssW * dpr)
      canvas.height = Math.round(cachedCssH * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    const cssW = cachedCssW
    const cssH = cachedCssH
    ctx.clearRect(0, 0, cssW, cssH)

    const ratio = effortRatio.value
    const profile = particleProfile(ratio)
    const thumbRadius = 14
    const fillW = profile.count === 0 ? 0 : Math.min(cssW, thumbRadius + Math.max(0, cssW - thumbRadius * 2) * ratio)

    // Re-theme existing drift particles immediately when tier changes
    if (profile.tier !== lastTier) {
      lastTier = profile.tier
      for (const p of particles) {
        if (!p.burst) {
          p.color = pickColor(profile.colors)
          p.star = Math.random() < profile.starRatio
          p.r = profile.sizeMin + Math.random() * (profile.sizeMax - profile.sizeMin)
        }
      }
    }

    if (fillW > 8 && profile.count > 0) {
      let driftCount = 0
      for (const p of particles) if (!p.burst) driftCount++
      while (driftCount < profile.count) {
        particles.push(spawnDriftParticle(fillW, cssH, profile, true))
        driftCount++
      }
      if (driftCount > profile.count) {
        let toRemove = driftCount - profile.count
        for (let i = particles.length - 1; i >= 0 && toRemove > 0; i--) {
          if (!particles[i]!.burst) {
            particles.splice(i, 1)
            toRemove--
          }
        }
      }

      ctx.save()
      ctx.beginPath()
      ctx.roundRect(0, 0, fillW, cssH, cssH / 2)
      ctx.clip()

      // Soft warm energy haze near the thumb for high / xhigh / max tiers
      if (profile.tier === 'high' || profile.tier === 'xhigh' || profile.tier === 'max') {
        const hazeAlpha = profile.tier === 'max' ? 0.24 : profile.tier === 'xhigh' ? 0.17 : 0.1
        const grad = ctx.createLinearGradient(Math.max(0, fillW - 76), 0, fillW, 0)
        grad.addColorStop(0, 'rgba(255, 255, 255, 0)')
        grad.addColorStop(1, `rgba(255, 240, 200, ${hazeAlpha})`)
        ctx.fillStyle = grad
        ctx.fillRect(0, 0, fillW, cssH)
      }

      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i]!
        if (p.burst) {
          p.life += dt
          if (p.life >= p.maxLife) {
            particles.splice(i, 1)
            continue
          }
          p.x += p.vx * dt
          p.y += p.vy * dt
          p.vx *= 0.92
          p.vy *= 0.92
          const fade = 1 - p.life / p.maxLife
          const a = p.alpha * fade
          if (p.star) drawSparkleStar(ctx, p.x, p.y, p.r * fade, p.color, a)
          ctx.fillStyle = `rgba(${p.color}, ${a.toFixed(3)})`
          ctx.beginPath()
          ctx.arc(p.x, p.y, p.r * (0.65 + 0.5 * fade), 0, Math.PI * 2)
          ctx.fill()
          continue
        }

        const vx = profile.speed * p.speedFactor
        if (!reducedMotion) {
          p.phase += profile.twinkleFreq * p.freqFactor * dt
          p.x += vx * dt
          p.y += Math.sin(p.phase) * profile.swirl * dt + p.vy * 0.2 * dt
        }
        if (p.x > fillW - 2 || p.x < 2 || p.y < 1.5 || p.y > cssH - 1.5) {
          particles[i] = spawnDriftParticle(fillW, cssH, profile, p.x > fillW + 24)
          continue
        }

        const edgeFade = Math.min(1, p.x / 14, Math.max(0, (fillW - p.x) / 12))
        const twinkle = 0.48 + 0.52 * Math.sin(p.phase)
        const alpha = Math.min(0.95, p.alpha * twinkle * edgeFade * profile.glow)

        // Lightweight velocity streak on medium+ tiers (no per-particle gradient allocations)
        if (profile.trailLen > 0) {
          const len = profile.trailLen * p.speedFactor
          ctx.strokeStyle = `rgba(${p.color}, ${(alpha * 0.34).toFixed(3)})`
          ctx.lineWidth = Math.max(0.75, p.r * 0.85)
          ctx.lineCap = 'round'
          ctx.beginPath()
          ctx.moveTo(p.x - len, p.y)
          ctx.lineTo(p.x, p.y)
          ctx.stroke()
        }

        if (p.r >= profile.haloThreshold) {
          ctx.fillStyle = `rgba(${p.color}, ${(alpha * 0.28).toFixed(3)})`
          ctx.beginPath()
          ctx.arc(p.x, p.y, p.r * 2.1, 0, Math.PI * 2)
          ctx.fill()
        }

        if (p.star && twinkle > 0.72) {
          drawSparkleStar(ctx, p.x, p.y, p.r, p.color, alpha * 0.88)
        }

        ctx.fillStyle = `rgba(${p.color}, ${alpha.toFixed(3)})`
        ctx.beginPath()
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()
    }

    if (!reducedMotion) {
      particleRaf = requestAnimationFrame(render)
    } else {
      particleRaf = 0
    }
  }

  particleRaf = requestAnimationFrame(render)
}

watch([open, () => levels.value.length], async ([isOpen, count]) => {
  if (isOpen && count > 1) {
    await nextTick()
    startParticleLoop()
  } else {
    stopParticleLoop()
  }
})

watch(effortIndex, () => {
  if (open.value) emitEffortBurst()
})

const contextWindowOptions = computed(() => effectiveModel.value?.contextWindow?.options ?? [])

const contextWindow = computed(() => {
  const options = contextWindowOptions.value
  if (!options.length) return ''
  const current = selection.value && selection.value.contextWindow !== undefined
    ? selection.value.contextWindow
    : props.currentContextWindow
  if (current && options.some(opt => opt.value === current)) return current
  return effectiveModel.value?.contextWindow?.defaultValue ?? options[0]?.value ?? ''
})

const contextWindowLabel = computed(() =>
  contextWindowOptions.value.find(opt => opt.value === contextWindow.value)?.label ?? '',
)

const hasExtraConfig = computed(() => levels.value.length > 1 || contextWindowOptions.value.length > 1)

const modelGroups = computed<ModelGroupSection[]>(() => {
  const term = query.value.trim().toLocaleLowerCase()
  if (!term) return allModelSections.value
  const filtered: ModelGroupSection[] = []
  for (const section of allModelSections.value) {
    const items = section.items.filter(item => item.searchText.toLocaleLowerCase().includes(term))
    if (items.length) filtered.push({ ...section, items })
  }
  return filtered
})

const hasFilteredModels = computed(() => modelGroups.value.some(section => section.items.length > 0))

const pickerLabel = computed(() => props.agentId === 'codex' || hasExtraConfig.value ? t('模型和思考等级') : t('选择模型'))

function effortLabel(level: string): string {
  if (level === 'disabled') return t('关闭')
  if (level === 'enabled') return t('开启')
  if (level === 'minimal') return 'Minimal'
  if (level === 'xhigh') return 'Extra High'
  if (level === 'max') return 'Max'
  return level.charAt(0).toUpperCase() + level.slice(1)
}

let generation = 0
let nativeGeneration = 0

async function loadModels(force = false) {
  if (props.disabled || loading.value) return
  if (!props.sessionId && !props.projectId) return
  const key = cacheKey.value
  if (!force) {
    const cached = catalogCache.get(key)
    if (cached) {
      catalog.value = cached
      return
    }
  }
  const revision = ++generation
  loading.value = true
  error.value = ''
  try {
    if (!window.desktop) throw new Error(t('请在桌面应用中读取模型。'))
    const result = props.sessionId
      ? await window.desktop.sessionModels(props.sessionId)
      : await window.desktop.agentModels(props.projectId, props.agentId)
    if (revision === generation) {
      catalog.value = result
      rememberCatalog(key, result)
    }
  } catch (cause) {
    if (revision === generation) error.value = cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('模型列表读取失败。')
  } finally {
    if (revision === generation) loading.value = false
  }
}

async function loadNativeCatalog(force = false) {
  if (!supportsProviders.value || !activeProviderId.value || props.disabled || !props.projectId) return
  const key = cacheKeyFor('')
  if (!force) {
    const cached = catalogCache.get(key)
    if (cached) {
      nativeCatalog.value = cached
      nativeLoading.value = false
      return
    }
  }
  const revision = ++nativeGeneration
  nativeLoading.value = true
  try {
    if (!window.desktop) return
    const result = await window.desktop.agentModels(props.projectId, props.agentId, '')
    if (revision === nativeGeneration) {
      nativeCatalog.value = result
      rememberCatalog(key, result)
    }
  } catch {
    // Keep custom providers usable even if the native CLI is unconfigured.
  } finally {
    if (revision === nativeGeneration) nativeLoading.value = false
  }
}

async function loadProviders() {
  if (!supportsProviders.value || !window.desktop?.modelProviders) return
  try {
    providers.value = await window.desktop.modelProviders()
  } catch { /* Non-fatal if provider list unavailable. */ }
}

function retryLoad() {
  switchError.value = ''
  void loadModels(true)
  if (activeProviderId.value) void loadNativeCatalog(true)
}

watch([cacheKey, () => props.disabled], ([key, disabled]) => {
  if (disabled) { open.value = false; return }
  const cached = catalogCache.get(key)
  catalog.value = cached ?? null
  nativeCatalog.value = activeProviderId.value ? (catalogCache.get(cacheKeyFor('')) ?? null) : null
  void loadProviders()
  if (!cached) void loadModels()
  if (open.value && activeProviderId.value && !nativeCatalog.value) void loadNativeCatalog()
}, { immediate: true })

watch(open, value => {
  if (!value) {
    query.value = ''
    switchError.value = ''
    nativeGeneration++
    nativeLoading.value = false
  } else {
    switchError.value = ''
    void loadProviders()
    if (!catalog.value) void loadModels(true)
    if (activeProviderId.value) void loadNativeCatalog()
  }
})
onBeforeUnmount(() => { generation++; nativeGeneration++; stopParticleLoop() })

function isItemSelected(item: PickerModelItem): boolean {
  if (item.profileId !== activeProfileId.value) return false
  if (modelId.value) return item.option.id === modelId.value
  return defaultOption.value?.id === item.option.id
}

async function chooseModel(item: PickerModelItem) {
  if (switchingProvider.value) return
  const { option, profileId: targetProfileId } = item
  switchError.value = ''
  if (targetProfileId !== activeProfileId.value) {
    if (!window.desktop?.selectAgentProfile) return
    switchingProvider.value = true
    try {
      await window.desktop.selectAgentProfile(props.agentId, targetProfileId)
      if (!activeProviderId.value && catalog.value) nativeCatalog.value = catalog.value
      const parsed = parseProviderProfileId(targetProfileId)
      const targetProvider = parsed ? compatibleProviders.value.find(p => p.id === parsed.providerId) : null
      const nextCatalog = targetProvider
        ? providerModelsLocal(targetProvider)
        : (nativeCatalog.value ?? [option])
      catalog.value = nextCatalog
      rememberCatalog(cacheKeyFor(targetProfileId), nextCatalog)
      emit('profileChanged')
    } catch (cause) {
      switchError.value = cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('切换模型供应商失败。')
      return
    } finally {
      switchingProvider.value = false
    }
    const available = option.reasoning?.levels ?? []
    const nextEffort = option.reasoning?.defaultLevel ?? null
    selection.value = !props.sessionId && option.id === 'default'
      ? null
      : { model: option.id, effort: nextEffort }
    if (available.length <= 1) open.value = false
    return
  }
  if (!props.sessionId && option.id === 'default') {
    selection.value = null
    if (levels.value.length <= 1) open.value = false
    return
  }
  const availableEfforts = option.reasoning?.levels ?? []
  const currentEffort = effort.value
  const nextEffort = availableEfforts.length
    ? (currentEffort && availableEfforts.includes(currentEffort) ? currentEffort : (option.reasoning?.defaultLevel ?? null))
    : (props.agentId === 'codex' && currentEffort ? currentEffort : null)
  const availableCw = option.contextWindow?.options ?? []
  const currentCw = contextWindow.value
  const nextCw = availableCw.length
    ? (currentCw && availableCw.some(item => item.value === currentCw) ? currentCw : (option.contextWindow?.defaultValue ?? null))
    : null
  selection.value = {
    model: option.id,
    effort: nextEffort,
    ...(nextCw ? { contextWindow: nextCw } : {}),
  }
  if (availableEfforts.length <= 1 && availableCw.length <= 1) open.value = false
}

function chooseEffort(index: number) {
  const level = levels.value[index]
  const targetModel = effectiveModel.value?.id || modelId.value || catalog.value?.[0]?.id
  if (targetModel && level) {
    selection.value = {
      model: targetModel,
      effort: level,
      ...(contextWindow.value ? { contextWindow: contextWindow.value } : {}),
    }
  }
}

function chooseContextWindow(value: string) {
  const targetModel = effectiveModel.value?.id || modelId.value || catalog.value?.[0]?.id
  if (!targetModel || !value) return
  selection.value = {
    model: targetModel,
    effort: effort.value || null,
    contextWindow: value,
  }
}
</script>

<template>
  <div class="composer-agent composer-model-control">
    <BPopover v-model:open="open" :label="pickerLabel" side="top" align="end" :width="popoverWidth">
      <template #trigger>
        <BButton variant="ghost" size="sm" class="composer-model-trigger" :disabled="disabled" :aria-label="pickerLabel">
          <BrandIcon v-if="sessionId && triggerModelBrand" :brand="triggerModelBrand" />
          <AgentIcon v-else-if="sessionId" :agent="agentId" />
          <span v-if="!sessionId && activeProviderId && selectedProfileName && modelName !== selectedProfileName" class="composer-provider-tag">{{ selectedProfileName }}</span>
          <span class="composer-model">{{ modelName }}</span><span v-if="effort && (agentId === 'codex' || levels.length > 1)" class="composer-effort">{{ effortLabel(effort) }}</span><span v-if="contextWindowLabel && contextWindowOptions.length > 1" class="composer-effort">{{ contextWindowLabel }}</span>
        </BButton>
      </template>
      <div class="composer-model-shell">
      <div v-if="(loading || switchingProvider) && !totalModelCount" class="composer-model-empty" role="status">
        <BSpinner size="sm" :label="t('正在读取模型')" />
        <span class="composer-model-empty-title">{{ t('正在读取模型…') }}</span>
      </div>
      <div v-else-if="error && !totalModelCount" class="composer-model-empty" role="alert">
        <span class="composer-model-empty-icon is-error" aria-hidden="true"><CircleAlert /></span>
        <p class="composer-model-empty-text">{{ error }}</p>
        <div class="composer-model-empty-actions">
          <BButton size="sm" @click="retryLoad"><RefreshCw aria-hidden="true" />{{ t('重试') }}</BButton>
          <BButton v-if="PROVIDER_CAPABLE_AGENTS.includes(agentId)" size="sm" variant="ghost" @click="open = false; emit('openProviders')">{{ t('配置供应商') }}</BButton>
        </div>
      </div>
      <div v-else-if="totalModelCount" class="composer-model-popover">
        <div class="composer-model-section">
          <BSearchField v-if="totalModelCount > 8" v-model="query" :label="t('搜索模型')" hidden-label :placeholder="t('搜索模型')" />
          <p v-if="switchError" class="composer-model-inline-error" role="alert">{{ switchError }}</p>
          <BScrollArea v-if="hasFilteredModels || !query.trim()" :label="t('可选模型')" class="composer-model-choices" :viewport-attrs="{ tabindex: -1 }">
            <div class="composer-model-rows">
              <div
                v-for="group in modelGroups"
                :key="group.key"
                class="composer-model-group"
                :role="group.label ? 'group' : undefined"
                :aria-label="group.label || undefined"
              >
                <div v-if="group.label" class="composer-model-group-label">{{ group.label }}</div>
                <button
                  v-for="item in group.items"
                  :key="item.key"
                  type="button"
                  class="composer-model-option"
                  :disabled="switchingProvider || item.option.disabled"
                  :aria-pressed="isItemSelected(item)"
                  @click="chooseModel(item)"
                >
                  <BrandIcon :brand="modelBrandForItem(item)" class="composer-model-icon" />
                  <span class="composer-model-option-label">{{ item.displayLabel }}</span>
                  <span v-if="item.option.credits" class="composer-model-credit">{{ item.option.credits.replace(/\s+credits?$/i, '') }}</span>
                  <span v-if="item.option.external" class="composer-model-tag">{{ t('当前') }}</span>
                  <span v-else-if="item.profileId === activeProfileId && item.isDefault && item.option.name !== '默认模型'" class="composer-model-tag">{{ t('默认') }}</span>
                  <span class="composer-model-check-slot" aria-hidden="true"><Check v-if="isItemSelected(item)" class="composer-model-check" /></span>
                </button>
              </div>
              <div v-if="loading || nativeLoading" class="composer-model-loading-row" role="status">
                <BSpinner size="sm" :label="t('正在读取模型')" />
                <span>{{ t('正在读取模型…') }}</span>
              </div>
            </div>
          </BScrollArea>
          <div v-else class="composer-model-empty composer-model-empty-compact" role="status">
            <EmptyStateIllustration scene="searchEmpty" class="composer-model-empty-illustration" />
            <span class="composer-model-empty-title">{{ t('没有匹配的模型') }}</span>
            <BButton size="sm" variant="ghost" @click="query = ''">{{ t('清除搜索') }}</BButton>
          </div>
        </div>

        <div v-if="levels.length > 1" class="composer-model-section">
          <div class="composer-section-head">
            <span>{{ t('思考强度') }}</span>
            <strong v-if="effort" class="composer-effort-value">{{ effortLabel(effort) }}</strong>
          </div>
          <div class="composer-effort-scale">
            <BSlider :model-value="effortIndex" :label="t('思考等级')" :aria-label="t('思考等级')" :value-text="effortLabel(effort)" :max="levels.length - 1" @update:model-value="chooseEffort" />
            <canvas ref="effortCanvas" class="composer-effort-particles" aria-hidden="true" />
            <div class="composer-effort-ticks" aria-hidden="true">
              <span
                v-for="(level, index) in levels"
                :key="level"
                :data-filled="index < effortIndex || undefined"
                :data-current="index === effortIndex || undefined"
              />
            </div>
          </div>
        </div>

        <div v-if="contextWindowOptions.length > 1" class="composer-model-section">
          <div class="composer-section-head">
            <span>{{ t('上下文窗口') }}</span>
            <strong v-if="contextWindowLabel" class="composer-effort-value">{{ contextWindowLabel }}</strong>
          </div>
          <div class="composer-context-pills" role="radiogroup" :aria-label="t('上下文窗口')">
            <button
              v-for="opt in contextWindowOptions"
              :key="opt.value"
              type="button"
              role="radio"
              class="composer-context-pill"
              :aria-checked="contextWindow === opt.value"
              :data-active="contextWindow === opt.value || undefined"
              @click="chooseContextWindow(opt.value)"
            >
              {{ opt.label }}
            </button>
          </div>
        </div>

        <div v-if="supportsProviders" class="composer-model-footer">
          <button type="button" class="composer-provider-manage" @click="open = false; emit('openProviders')">
            {{ compatibleProviders.length ? t('管理供应商') : t('自定义供应商') }}
          </button>
        </div>
      </div>
      <div v-else class="composer-model-empty" role="status">
        <EmptyStateIllustration scene="capabilitiesEmpty" class="composer-model-empty-illustration" />
        <span class="composer-model-empty-title">
          {{ t('{0} 暂无可用模型', { 0: agentName || t('当前 Agent') }) }}
        </span>
        <div class="composer-model-empty-actions">
          <BButton size="sm" @click="retryLoad"><RefreshCw aria-hidden="true" />{{ t('重新读取') }}</BButton>
          <BButton v-if="supportsProviders" size="sm" variant="ghost" @click="open = false; emit('openProviders')">{{ t('添加供应商') }}</BButton>
        </div>
      </div>
      </div>
    </BPopover>
  </div>
</template>

<style scoped>
.composer-model-trigger.au-button {
  max-width: 100%; min-width: 0; min-height: 28px; border-radius: 999px; padding: 3px 9px;
  font-size: 12px; gap: 5px; background: color-mix(in srgb, var(--au-text) 6%, transparent);
}
.composer-model-trigger .composer-model {
  min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.composer-model-shell {
  margin: -6px;
}
.composer-model-trigger .composer-effort { flex: none; color: var(--au-text-secondary); }
.composer-provider-tag { flex: none; color: var(--au-text-secondary); }
.composer-provider-manage {
  border: 0; background: transparent; padding: 0; color: var(--au-accent); font-size: 11.5px; cursor: pointer;
}
.composer-provider-manage:hover { text-decoration: underline; }
.composer-model-footer {
  display: flex;
  justify-content: flex-end;
  padding-top: 8px;
  border-top: 1px solid var(--au-line);
}
.composer-model-inline-error {
  margin: 0;
  padding: 0 2px;
  color: var(--au-danger, #e5484d);
  font-size: 12px;
  line-height: 1.4;
}
.composer-model-loading-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  color: var(--au-text-secondary);
  font-size: 12px;
}

.composer-model-popover {
  display: grid;
  gap: 10px;
  min-width: 0;
}
.composer-model-section {
  display: grid;
  gap: 6px;
  min-width: 0;
}
.composer-model-section + .composer-model-section {
  padding-top: 10px;
  border-top: 1px solid var(--au-line);
}
.composer-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-inline: 2px;
  font-size: 12px;
  color: var(--au-text-secondary);
}
.composer-section-head-end {
  justify-content: flex-end;
}
.composer-context-pills {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(64px, 1fr));
  gap: 6px;
}
.composer-context-pill {
  height: 28px;
  padding: 0 10px;
  border: 1px solid var(--au-line);
  border-radius: 7px;
  background: transparent;
  color: var(--au-text);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
}
.composer-context-pill:hover {
  background: var(--au-item-hover);
}
.composer-context-pill[data-active] {
  border-color: color-mix(in srgb, var(--au-accent) 45%, var(--au-line));
  background: var(--au-selection-surface);
  color: var(--au-accent);
  font-weight: 600;
}
.composer-context-pill:focus-visible {
  outline: 2px solid var(--au-focus);
  outline-offset: -2px;
}
.composer-model-credit {
  flex: none;
  color: var(--au-text-secondary);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
}
.composer-effort-value {
  color: var(--au-accent);
  font-size: 13px;
  font-weight: 600;
}
.composer-effort-scale {
  position: relative;
  margin: 2px 0 0;
  --au-slider-track-height: 26px;
  --au-slider-thumb-size: 28px;
  --au-slider-track: var(--au-surface-muted);
  --au-slider-thumb-border: var(--au-line);
  --au-slider-thumb-shadow: 0 1px 4px rgb(0 0 0 / 0.16);
  --au-radius: 999px;
}
.composer-effort-scale :deep(.au-numeric-heading) { display: none; }
.composer-effort-scale :deep(.au-slider-input) { min-height: 30px; }
.composer-effort-particles {
  position: absolute;
  top: 50%;
  inset-inline: 0;
  width: 100%;
  height: var(--au-slider-track-height);
  transform: translateY(-50%);
  border-radius: 999px;
  pointer-events: none;
  z-index: 1;
}
.composer-effort-ticks {
  position: absolute;
  top: 50%;
  inset-inline: calc(var(--au-slider-thumb-size) / 2);
  display: flex;
  justify-content: space-between;
  transform: translateY(-50%);
  pointer-events: none;
  z-index: 2;
}
.composer-effort-ticks span {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--au-text) 28%, transparent);
}
.composer-effort-ticks [data-filled] {
  background: rgb(255 255 255 / 0.45);
}
.composer-effort-ticks [data-current] {
  visibility: hidden;
}

.composer-model-choices { max-height: min(300px, 46dvh); }
.composer-model-rows { display: grid; gap: 2px; }
.composer-model-group { display: grid; gap: 2px; min-width: 0; }
.composer-model-group + .composer-model-group {
  margin-top: 8px;
}
.composer-model-group-label {
  padding: 4px 8px 3px;
  color: var(--au-text-secondary);
  font-size: 12px;
  font-weight: 500;
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.composer-model-option {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-width: 0;
  min-height: 32px;
  padding: 5px 8px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--au-text);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
.composer-model-icon {
  --au-icon-size: 16px;
  flex: none;
}
.composer-model-icon.agent-icon-fallback {
  color: var(--au-text-secondary);
}
.composer-model-option:hover:not(:disabled) {
  background: var(--au-item-hover);
}
.composer-model-option:disabled { cursor: default; opacity: 0.48; }
.composer-model-option[aria-pressed='true'] {
  background: var(--au-selection-surface);
  font-weight: 550;
}
.composer-model-option:focus-visible {
  outline: 2px solid var(--au-focus);
  outline-offset: -2px;
}
.composer-model-option-label {
  flex: 1;
  min-width: 0;
  white-space: normal;
  overflow-wrap: anywhere;
  line-height: 1.35;
}
.composer-model-tag {
  flex: none;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--au-surface-muted);
  color: var(--au-text-secondary);
  font-size: 12px;
  font-weight: 400;
}
.composer-model-check-slot {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  flex: none;
}
.composer-model-check {
  width: 14px;
  height: 14px;
  flex: none;
  color: var(--au-accent);
}
.composer-model-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 16px 14px 14px;
  text-align: center;
}
.composer-model-empty-compact {
  padding: 12px 12px 10px;
}
.composer-model-empty-illustration {
  --empty-state-illustration-width: 88px;
}
.composer-model-empty-icon {
  display: inline-grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 1px solid var(--au-line);
  background: var(--au-surface-muted);
  color: var(--au-text-secondary);
}
.composer-model-empty-icon :deep(svg) {
  width: 16px;
  height: 16px;
}
.composer-model-empty-icon.is-error {
  border-color: color-mix(in srgb, var(--au-danger) 28%, var(--au-line));
  background: color-mix(in srgb, var(--au-danger) 10%, transparent);
  color: var(--au-danger);
}
.composer-model-empty-title {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--au-text);
  line-height: 1.45;
}
.composer-model-empty-text {
  margin: 0;
  max-width: 280px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--au-text-secondary);
  overflow-wrap: anywhere;
}
.composer-model-empty-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 6px;
  margin-top: 2px;
}
</style>
