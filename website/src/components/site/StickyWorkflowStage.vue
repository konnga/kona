<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { BButton, BSegmentedControl } from '@buddy-ui/vue'
import { Check, MessageSquare } from '@lucide/vue'
import type { Locale, SiteContent } from '../../i18n/content'
import { withBase } from '../../utils/url'
import BrandSvg from '../buddy/BrandSvg.vue'

const props = defineProps<{
  lang: Locale
  chapters: SiteContent['chapters']
}>()

const zh = computed(() => props.lang === 'zh')

const shotDims = computed(() => (props.lang === 'en' ? { w: 1440, h: 900 } : { w: 1920, h: 1173 }))

function shotSrc(name: 'diff' | 'providers' | 'usage' | 'terminal', theme: 'light' | 'dark'): string {
  return withBase(props.lang === 'en' ? `shots/en/${name}-${theme}.webp` : `shots/${name}-${theme}.webp`)
}

const activeStep = ref(0)
const stepRefs = ref<(HTMLElement | null)[]>([])

// Step 1 interactive diff micro-demo
const diffRevising = ref(false)
const diffRevised = ref(false)
let diffTimer: number | undefined

function triggerDiffComment() {
  if (diffRevising.value) return
  if (diffRevised.value) {
    diffRevised.value = false
    return
  }
  diffRevising.value = true
  diffTimer = window.setTimeout(() => {
    diffRevising.value = false
    diffRevised.value = true
  }, 560)
}

// Step 2 external Providers / Usage switcher
const routingView = ref<'providers' | 'usage'>('providers')
const routingViewModel = computed<string>({
  get: () => routingView.value,
  set: (v) => {
    routingView.value = v === 'usage' ? 'usage' : 'providers'
  },
})
const routingViewOptions = computed(() => [
  { value: 'providers', label: props.chapters.routing.tabProviders },
  { value: 'usage', label: props.chapters.routing.tabUsage },
])

const steps = computed(() => [
  {
    id: 'diff' as const,
    num: '01',
    title: props.chapters.diff.title,
    sub: props.chapters.diff.sub,
    bullets: props.chapters.diff.bullets,
    caption: zh.value ? '变更审阅 · 行级批注' : 'Changes · Inline Review',
  },
  {
    id: 'routing' as const,
    num: '02',
    title: props.chapters.routing.title,
    sub: props.chapters.routing.sub,
    bullets: props.chapters.routing.bullets,
    caption:
      routingView.value === 'providers'
        ? (zh.value ? '模型供应商 · 零侵入路由' : 'Model Providers · Zero-Drift')
        : (zh.value ? '全量用量 · 年度热力图' : 'Usage Dashboard · Multi-Source'),
  },
  {
    id: 'terminal' as const,
    num: '03',
    title: props.chapters.terminal.title,
    sub: props.chapters.terminal.sub,
    bullets: props.chapters.terminal.bullets,
    caption: zh.value ? '内置 PTY 终端 · 隔离预览' : 'Real PTY · Sandboxed Preview',
  },
])

function setStepRef(idx: number) {
  return (el: unknown) => {
    stepRefs.value[idx] = el instanceof HTMLElement ? el : null
  }
}

function jumpToStep(idx: number) {
  activeStep.value = idx
  const el = stepRefs.value[idx]
  if (el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }
}

let raf = 0
function syncActiveFromScroll() {
  raf = 0
  if (window.innerWidth <= 960) return
  const focalY = window.innerHeight * 0.42
  let bestIdx = 0
  let bestDist = Infinity
  stepRefs.value.forEach((el, idx) => {
    if (!el) return
    const r = el.getBoundingClientRect()
    const center = r.top + r.height * 0.44
    const d = Math.abs(center - focalY)
    if (d < bestDist) {
      bestDist = d
      bestIdx = idx
    }
  })
  activeStep.value = bestIdx
}

function onScroll() {
  if (!raf) raf = requestAnimationFrame(syncActiveFromScroll)
}

onMounted(() => {
  syncActiveFromScroll()
  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('resize', onScroll, { passive: true })
})

onBeforeUnmount(() => {
  if (raf) cancelAnimationFrame(raf)
  if (diffTimer) clearTimeout(diffTimer)
  window.removeEventListener('scroll', onScroll)
  window.removeEventListener('resize', onScroll)
})
</script>

<template>
  <section id="workflow" class="swf-sec">
    <div class="swf-wrap">
      <!-- Desktop Sticky Split: Left Narrative Rail + Right Pinned Cinema Stage -->
      <div class="swf-grid">
        <div class="swf-rail">
          <article
            v-for="(step, idx) in steps"
            :key="step.id"
            :ref="setStepRef(idx)"
            class="swf-step"
            :class="{ active: activeStep === idx }"
            @click="activeStep = idx"
          >
            <div class="swf-step-bar" aria-hidden="true">
              <span class="swf-num tabular">{{ step.num }}</span>
              <span class="swf-line" />
            </div>

            <div class="swf-step-body">
              <h2>{{ step.title }}</h2>
              <p class="swf-sub">{{ step.sub }}</p>

              <!-- Tactile interactive inline diff comment card inside Step 1 -->
              <div v-if="step.id === 'diff'" class="diff-micro" @click.stop>
                <div class="dm-file">
                  <code>{{ chapters.diff.demoFile }}</code>
                  <span v-if="diffRevised" class="dm-badge">{{ chapters.diff.demoDone }}</span>
                </div>
                <div class="dm-code" :class="{ revised: diffRevised }">
                  <span class="dm-ln">42</span>
                  <code>{{ diffRevised ? chapters.diff.demoLineNew : chapters.diff.demoLineOld }}</code>
                </div>
                <div class="dm-note">
                  <MessageSquare :size="13" />
                  <span>{{ chapters.diff.demoComment }}</span>
                </div>
                <div class="dm-act">
                  <BButton
                    :variant="diffRevised ? 'secondary' : 'primary'"
                    size="sm"
                    :loading="diffRevising"
                    class="dm-btn"
                    @click="triggerDiffComment"
                  >
                    <Check v-if="diffRevised" :size="13" />
                    <BrandSvg v-else brand="claude" :size="13" />
                    <span>
                      {{
                        diffRevised
                          ? (zh ? '撤销修订' : 'Undo revision')
                          : chapters.diff.demoBtn
                      }}
                    </span>
                  </BButton>
                </div>
              </div>

              <ul class="swf-bullets">
                <li v-for="b in step.bullets" :key="b.bold">
                  <b>{{ b.bold }}</b> — {{ b.text }}
                </li>
              </ul>

              <!-- Mobile inline media fallback (hidden on desktop where sticky stage owns media) -->
              <div class="swf-mobile-shot">
                <template v-if="step.id === 'diff'">
                  <img class="for-light" loading="lazy" :src="shotSrc('diff', 'light')" :width="shotDims.w" :height="shotDims.h" :alt="chapters.diff.alt" />
                  <img class="for-dark" loading="lazy" :src="shotSrc('diff', 'dark')" :width="shotDims.w" :height="shotDims.h" :alt="chapters.diff.alt" />
                </template>
                <template v-else-if="step.id === 'routing'">
                  <img v-if="routingView === 'providers'" class="for-light" loading="lazy" :src="shotSrc('providers', 'light')" :width="shotDims.w" :height="shotDims.h" :alt="chapters.routing.altProviders" />
                  <img v-if="routingView === 'providers'" class="for-dark" loading="lazy" :src="shotSrc('providers', 'dark')" :width="shotDims.w" :height="shotDims.h" :alt="chapters.routing.altProviders" />
                  <img v-if="routingView === 'usage'" class="for-light" loading="lazy" :src="shotSrc('usage', 'light')" :width="shotDims.w" :height="shotDims.h" :alt="chapters.routing.altUsage" />
                  <img v-if="routingView === 'usage'" class="for-dark" loading="lazy" :src="shotSrc('usage', 'dark')" :width="shotDims.w" :height="shotDims.h" :alt="chapters.routing.altUsage" />
                </template>
                <template v-else>
                  <img class="for-light" loading="lazy" :src="shotSrc('terminal', 'light')" :width="shotDims.w" :height="shotDims.h" :alt="chapters.terminal.alt" />
                  <img class="for-dark" loading="lazy" :src="shotSrc('terminal', 'dark')" :width="shotDims.w" :height="shotDims.h" :alt="chapters.terminal.alt" />
                </template>
              </div>
              <div v-if="step.id === 'routing'" class="swf-mobile-switch" @click.stop>
                <BSegmentedControl
                  v-model="routingViewModel"
                  :options="routingViewOptions"
                  :label="chapters.routing.title"
                  class="site-seg"
                />
              </div>
            </div>
          </article>
        </div>

        <!-- Right Sticky Pinned Cinema Frame (Desktop) -->
        <div class="swf-stage-col">
          <div class="swf-stage-sticky">
            <div class="swf-frame" :style="{ aspectRatio: `${shotDims.w} / ${shotDims.h}` }">
              <Transition name="swf-morph" mode="out-in">
                <div v-if="activeStep === 0" key="diff" class="swf-shot">
                  <img class="for-light" loading="lazy" :src="shotSrc('diff', 'light')" :width="shotDims.w" :height="shotDims.h" :alt="chapters.diff.alt" />
                  <img class="for-dark" loading="lazy" :src="shotSrc('diff', 'dark')" :width="shotDims.w" :height="shotDims.h" :alt="chapters.diff.alt" />
                </div>

                <div v-else-if="activeStep === 1" :key="`routing-${routingView}`" class="swf-shot">
                  <template v-if="routingView === 'providers'">
                    <img class="for-light" loading="lazy" :src="shotSrc('providers', 'light')" :width="shotDims.w" :height="shotDims.h" :alt="chapters.routing.altProviders" />
                    <img class="for-dark" loading="lazy" :src="shotSrc('providers', 'dark')" :width="shotDims.w" :height="shotDims.h" :alt="chapters.routing.altProviders" />
                  </template>
                  <template v-else>
                    <img class="for-light" loading="lazy" :src="shotSrc('usage', 'light')" :width="shotDims.w" :height="shotDims.h" :alt="chapters.routing.altUsage" />
                    <img class="for-dark" loading="lazy" :src="shotSrc('usage', 'dark')" :width="shotDims.w" :height="shotDims.h" :alt="chapters.routing.altUsage" />
                  </template>
                </div>

                <div v-else key="terminal" class="swf-shot">
                  <img class="for-light" loading="lazy" :src="shotSrc('terminal', 'light')" :width="shotDims.w" :height="shotDims.h" :alt="chapters.terminal.alt" />
                  <img class="for-dark" loading="lazy" :src="shotSrc('terminal', 'dark')" :width="shotDims.w" :height="shotDims.h" :alt="chapters.terminal.alt" />
                </div>
              </Transition>
            </div>

            <!-- External stage footer: caption + optional Routing/Usage switcher + step dots -->
            <div class="swf-stage-foot">
              <span class="swf-caption">{{ steps[activeStep]?.caption }}</span>

              <div v-if="activeStep === 1" class="swf-ext-seg">
                <BSegmentedControl
                  v-model="routingViewModel"
                  :options="routingViewOptions"
                  :label="chapters.routing.title"
                  class="site-seg"
                />
              </div>

              <div class="swf-dots" role="tablist" :aria-label="zh ? '切换工作流步骤' : 'Workflow steps'">
                <button
                  v-for="(s, i) in steps"
                  :key="s.id"
                  type="button"
                  role="tab"
                  class="swf-dot"
                  :class="{ active: activeStep === i }"
                  :aria-selected="activeStep === i"
                  :aria-label="s.title"
                  @click="jumpToStep(i)"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.swf-sec {
  padding: 120px 0 132px;
  scroll-margin-top: 64px;
}

.swf-wrap {
  max-width: var(--wrap-stage);
  margin: 0 auto;
  padding: 0 var(--gutter);
}

.swf-grid {
  display: grid;
  grid-template-columns: minmax(0, 0.78fr) minmax(0, 1.22fr);
  gap: 56px;
  align-items: start;
}

.swf-rail {
  display: flex;
  flex-direction: column;
  gap: 48px;
}

.swf-step {
  min-height: 70vh;
  display: grid;
  grid-template-columns: 28px minmax(0, 1fr);
  gap: 18px;
  align-content: center;
  opacity: 0.3;
  transform: translateY(6px);
  transition: opacity 420ms var(--ease-spring), transform 460ms var(--ease-spring);
  cursor: pointer;
}

.swf-step.active {
  opacity: 1;
  transform: translateY(0);
}

.swf-step-bar {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding-top: 6px;
}

.swf-num {
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 600;
  color: var(--ink3);
  transition: color 240ms ease;
}

.swf-step.active .swf-num {
  color: var(--accent);
}

.swf-line {
  width: 2px;
  flex: 1;
  min-height: 80px;
  border-radius: 99px;
  background: var(--line);
  position: relative;
  overflow: hidden;
}

.swf-line::after {
  content: '';
  position: absolute;
  inset: 0;
  background: var(--accent);
  transform-origin: top center;
  transform: scaleY(0);
  transition: transform 540ms var(--ease-spring);
}

.swf-step.active .swf-line::after {
  transform: scaleY(1);
}

.swf-step-body h2 {
  margin: 0 0 16px;
  font-size: clamp(28px, 3vw, 40px);
  line-height: 1.1;
  letter-spacing: -0.03em;
  font-weight: 700;
  color: var(--ink);
  text-wrap: pretty;
}

.swf-sub {
  margin: 0 0 24px;
  font-size: 17px;
  line-height: 1.58;
  letter-spacing: -0.012em;
  color: var(--ink2);
}

.swf-bullets {
  list-style: none;
  margin: 0;
  padding: 0;
}

.swf-bullets li {
  padding: 13px 0;
  border-top: 1px solid var(--line);
  font-size: 15.5px;
  line-height: 1.55;
  color: var(--ink2);
}

.swf-bullets b {
  color: var(--ink);
  font-weight: 620;
}

/* Inline Diff Micro-Card */
.diff-micro {
  margin-bottom: 22px;
  border-radius: 14px;
  border: 1px solid var(--line-strong);
  background: var(--card);
  overflow: hidden;
  cursor: default;
}

.dm-file {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  background: var(--bg2);
  border-bottom: 1px solid var(--line);
  font-size: 11.5px;
  color: var(--ink3);
}

.dm-badge { color: var(--green); font-weight: 600; }

.dm-code {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  font-size: 12px;
  background: var(--red-soft);
  color: var(--ink);
  overflow-x: auto;
  transition: background-color 240ms ease;
}

.dm-code.revised { background: var(--green-soft); }
.dm-ln { font-family: var(--font-mono); color: var(--ink3); user-select: none; }

.dm-note {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  padding: 10px 12px 0;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--ink2);
}

.dm-note svg { margin-top: 3px; color: var(--accent); flex: none; }
.dm-act { padding: 10px 12px 12px; display: flex; justify-content: flex-end; }
.dm-btn { min-height: 30px; height: 30px; padding: 0 11px; border-radius: 7px; font-size: 12.5px; }

/* Right Pinned Stage */
.swf-stage-col {
  position: relative;
  height: 100%;
}

.swf-stage-sticky {
  position: sticky;
  top: 86px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.swf-frame {
  border-radius: 22px;
  overflow: hidden;
  border: 1px solid var(--line-strong);
  box-shadow: var(--shadow-lg);
  background: var(--card);
  aspect-ratio: 1920 / 1173;
}

.swf-shot,
.swf-shot img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.swf-stage-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 40px;
  padding: 0 4px;
}

.swf-caption {
  font-size: 13.5px;
  font-weight: 550;
  color: var(--ink2);
}

.swf-dots {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  margin-left: auto;
}

.swf-dot {
  border: 0;
  padding: 0;
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: var(--line-strong);
  cursor: pointer;
  transition: width 280ms var(--ease-spring), background-color 200ms ease;
}

.swf-dot.active {
  width: 26px;
  background: var(--accent);
}

.swf-morph-enter-active,
.swf-morph-leave-active {
  transition: opacity 280ms ease, transform 380ms var(--ease-spring);
}

.swf-morph-enter-from {
  opacity: 0;
  transform: scale(0.975) translateY(10px);
}

.swf-morph-leave-to {
  opacity: 0;
  transform: scale(1.015) translateY(-8px);
}

.swf-mobile-shot,
.swf-mobile-switch {
  display: none;
}

@media (max-width: 960px) {
  .swf-sec { padding: 84px 0; }
  .swf-grid { grid-template-columns: minmax(0, 1fr); }
  .swf-stage-col { display: none; }
  .swf-rail { gap: 72px; }
  .swf-step {
    min-height: auto;
    opacity: 1;
    transform: none;
    grid-template-columns: minmax(0, 1fr);
    cursor: default;
  }
  .swf-step-bar { display: none; }
  .swf-mobile-shot {
    display: block;
    margin-top: 24px;
    border-radius: 16px;
    overflow: hidden;
    border: 1px solid var(--line-strong);
    box-shadow: var(--shadow);
  }
  .swf-mobile-shot img { width: 100%; height: auto; display: block; }
  .swf-mobile-switch {
    display: flex;
    justify-content: center;
    margin-top: 14px;
  }
}
</style>
