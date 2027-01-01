<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { BSlider } from '@buddy-ui/vue'
import { t } from '../i18n'

const props = defineProps<{ levels: readonly string[]; effort: string; valueText: string }>()
const emit = defineEmits<{ select: [index: number] }>()

const effortIndex = computed(() => {
  const idx = props.levels.indexOf(props.effort)
  return idx >= 0 ? idx : 0
})

const effortRatio = computed(() => {
  const max = Math.max(1, props.levels.length - 1)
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
  const level = props.effort.toLowerCase()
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
  if (reducedMotion) return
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
    if (!effortCanvas.value) {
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

onMounted(startParticleLoop)
onBeforeUnmount(stopParticleLoop)
watch(effortIndex, emitEffortBurst)
</script>

<template>
  <div class="composer-effort-scale">
    <BSlider :model-value="effortIndex" :label="t('思考等级')" :aria-label="t('思考等级')" :value-text="valueText" :max="levels.length - 1" @update:model-value="emit('select', $event)" />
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
</template>

<style scoped>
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
</style>
