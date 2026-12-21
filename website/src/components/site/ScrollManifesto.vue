<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { SiteContent } from '../../i18n/content'

const props = defineProps<{
  manifesto: SiteContent['manifesto']
}>()

const trackRef = ref<HTMLElement | null>(null)
const progress = ref(0)
const reducedMotion = ref(false)

function segmentOpacity(idx: number): number {
  if (reducedMotion.value) return 1
  const total = props.manifesto.segments.length
  const step = 0.78 / Math.max(1, total)
  const start = 0.04 + idx * step
  const end = start + step * 1.15
  const raw = (progress.value - start) / (end - start)
  const clamped = Math.max(0, Math.min(1, raw))
  return 0.16 + clamped * 0.84
}

function segmentLift(idx: number): number {
  if (reducedMotion.value) return 0
  const total = props.manifesto.segments.length
  const step = 0.78 / Math.max(1, total)
  const start = 0.04 + idx * step
  const end = start + step * 1.15
  const raw = (progress.value - start) / (end - start)
  const clamped = Math.max(0, Math.min(1, raw))
  return (1 - clamped) * 16
}

let raf = 0

function update() {
  raf = 0
  const el = trackRef.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  const vh = window.innerHeight || 900
  const scrollable = Math.max(1, el.offsetHeight - vh)
  const traveled = -rect.top
  progress.value = Math.max(0, Math.min(1, traveled / scrollable))
}

function schedule() {
  if (!raf) raf = requestAnimationFrame(update)
}

onMounted(() => {
  reducedMotion.value = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reducedMotion.value) {
    progress.value = 1
    return
  }
  update()
  window.addEventListener('scroll', schedule, { passive: true })
  window.addEventListener('resize', schedule, { passive: true })
})

onBeforeUnmount(() => {
  if (raf) cancelAnimationFrame(raf)
  window.removeEventListener('scroll', schedule)
  window.removeEventListener('resize', schedule)
})
</script>

<template>
  <section ref="trackRef" class="manifesto-track" aria-label="Kona manifesto">
    <div class="manifesto-sticky">
      <div
        class="manifesto-aura"
        aria-hidden="true"
        :style="{ opacity: (0.25 + progress * 0.75).toFixed(3) }"
      />

      <div class="manifesto-inner">
        <p class="manifesto-copy">
          <span
            v-for="(seg, idx) in manifesto.segments"
            :key="seg.text"
            class="mf-seg"
            :class="{ accent: seg.accent }"
            :style="{
              opacity: segmentOpacity(idx).toFixed(3),
              transform: `translate3d(0, ${segmentLift(idx).toFixed(1)}px, 0)`,
            }"
          >
            {{ seg.text }}
          </span>
        </p>

        <div class="manifesto-meter" aria-hidden="true">
          <span class="manifesto-meter-fill" :style="{ transform: `scaleX(${Math.max(0.06, progress).toFixed(4)})` }" />
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.manifesto-track {
  position: relative;
  min-height: 225vh;
  background: var(--atelier-bg);
  border-top: 1px solid var(--atelier-line);
}

.manifesto-sticky {
  position: sticky;
  top: 0;
  height: 100vh;
  display: grid;
  place-items: center;
  overflow: clip;
  padding: 0 var(--gutter);
}

.manifesto-aura {
  position: absolute;
  width: min(920px, 90vw);
  height: 440px;
  border-radius: 50%;
  background: radial-gradient(
    ellipse at center,
    rgba(245, 166, 35, 0.16),
    rgba(180, 83, 9, 0.05) 45%,
    transparent 72%
  );
  filter: blur(24px);
  pointer-events: none;
}

.manifesto-inner {
  position: relative;
  z-index: 1;
  max-width: 1040px;
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 44px;
}

.manifesto-copy {
  margin: 0;
  text-align: center;
  font-size: clamp(30px, 4.7vw, 62px);
  line-height: 1.18;
  letter-spacing: -0.036em;
  font-weight: 700;
  color: var(--atelier-ink);
  text-wrap: balance;
}

.mf-seg {
  display: inline-block;
  margin-inline: 0.06em;
  will-change: opacity, transform;
  transition: opacity 90ms linear, transform 110ms linear;
}

.mf-seg.accent {
  color: var(--atelier-accent);
}

.manifesto-meter {
  width: 120px;
  height: 2px;
  border-radius: 99px;
  background: rgba(245, 240, 230, 0.14);
  overflow: hidden;
}

.manifesto-meter-fill {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 99px;
  background: var(--atelier-accent);
  transform-origin: left center;
}

@media (max-width: 860px) {
  .manifesto-track {
    min-height: auto;
    padding: 96px 0;
  }

  .manifesto-sticky {
    position: relative;
    height: auto;
  }

  .manifesto-copy {
    font-size: clamp(26px, 7.2vw, 38px);
    line-height: 1.26;
  }

  .mf-seg {
    opacity: 1 !important;
    transform: none !important;
  }

  .manifesto-meter {
    display: none;
  }
}
</style>
