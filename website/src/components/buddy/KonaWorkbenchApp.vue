<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { BProvider } from '@buddy-ui/vue'
import { Pause, Play } from '@lucide/vue'
import type { Locale, WorkbenchShotId, WorkbenchTab } from '../../i18n/content'
import './buddy-theme.css'
import BuddySidebar from './BuddySidebar.vue'
import BuddyStatusBar from './BuddyStatusBar.vue'
import BuddyViewWorkbench from './BuddyViewWorkbench.vue'
import BuddyViewSplitPanes from './BuddyViewSplitPanes.vue'
import BuddyViewDiff from './BuddyViewDiff.vue'
import BuddyViewOverview from './BuddyViewOverview.vue'
import BuddyViewProviders from './BuddyViewProviders.vue'
import BuddyViewUsage from './BuddyViewUsage.vue'
import BuddyViewTerminal from './BuddyViewTerminal.vue'

const props = defineProps<{
  lang: Locale
  tabs: WorkbenchTab[]
  embedded?: boolean
  frameScale?: number
  frameShift?: number
}>()

const SCENE_MS = 5400

const rootRef = ref<HTMLElement | null>(null)
const activeTab = ref<WorkbenchShotId>('orchestrate')
const siteTheme = ref<'light' | 'dark'>('light')
const approvalState = ref<'pending' | 'approved' | 'denied'>('pending')
const isNarrow = ref(false)

// Auto-play reel state (Apple Highlights style)
const playing = ref(true)
const hoverPaused = ref(false)
const inView = ref(true)
const elapsed = ref(0)

const sceneProgress = computed(() => Math.min(1, elapsed.value / SCENE_MS))
const demoStep = computed(() => {
  const p = sceneProgress.value
  if (p < 0.34) return 0
  if (p < 0.68) return 1
  return 2
})

const pendingCount = computed(() => (approvalState.value === 'pending' ? 1 : 0))

function jumpToScene(id: WorkbenchShotId) {
  activeTab.value = id
  elapsed.value = 0
  if (id !== 'worktrees') {
    approvalState.value = 'pending'
  }
}

function togglePlaying() {
  playing.value = !playing.value
}

function readSiteTheme(): 'light' | 'dark' {
  const attr = document.documentElement.getAttribute('data-theme')
  if (attr === 'dark') return 'dark'
  if (attr === 'light') return 'light'
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

let themeObserver: MutationObserver | null = null
let visObserver: IntersectionObserver | null = null
let onSelectTabEvent: ((e: Event) => void) | null = null
let onResize: (() => void) | null = null
let rafId = 0
let lastTs = 0

function tick(ts: number) {
  if (!lastTs) lastTs = ts
  const dt = Math.min(64, ts - lastTs)
  lastTs = ts

  if (playing.value && !hoverPaused.value && inView.value) {
    elapsed.value += dt
    if (elapsed.value >= SCENE_MS) {
      elapsed.value = 0
      const list = props.tabs
      const idx = list.findIndex((t) => t.id === activeTab.value)
      const next = list[(idx + 1) % list.length]
      if (next) {
        activeTab.value = next.id
        if (next.id !== 'worktrees') approvalState.value = 'pending'
      }
    }
  }
  rafId = requestAnimationFrame(tick)
}

onMounted(() => {
  siteTheme.value = readSiteTheme()
  isNarrow.value = window.innerWidth <= 720

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduced) playing.value = false

  themeObserver = new MutationObserver(() => {
    siteTheme.value = readSiteTheme()
  })
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })

  if (rootRef.value && typeof IntersectionObserver !== 'undefined') {
    visObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[0]
        if (entry) inView.value = entry.isIntersecting
      },
      { threshold: 0.12 },
    )
    visObserver.observe(rootRef.value)
  }

  onSelectTabEvent = (e: Event) => {
    const tab = (e as CustomEvent<{ tab?: WorkbenchShotId }>).detail?.tab
    if (tab) jumpToScene(tab)
  }
  document.addEventListener('kona:select-tab', onSelectTabEvent)

  onResize = () => {
    isNarrow.value = window.innerWidth <= 720
  }
  window.addEventListener('resize', onResize)

  rafId = requestAnimationFrame(tick)
})

onBeforeUnmount(() => {
  cancelAnimationFrame(rafId)
  themeObserver?.disconnect()
  visObserver?.disconnect()
  if (onSelectTabEvent) document.removeEventListener('kona:select-tab', onSelectTabEvent)
  if (onResize) window.removeEventListener('resize', onResize)
})
</script>

<template>
  <div
    ref="rootRef"
    class="kona-au-scope"
    :class="{ 'is-embedded': embedded }"
    :data-theme="siteTheme"
    data-hero-workbench
  >
    <BProvider :theme="siteTheme" layout="desktop" material="glass" locale="en-US">
      <!-- Pure, Non-Interactive Auto-Playing macOS Desktop Showcase (pauses on hover) -->
      <div
        class="kw-frame-shell"
        :data-hover-paused="hoverPaused || undefined"
        :style="
          frameScale !== undefined && frameScale < 0.999
            ? { transform: `translate3d(0, ${(frameShift ?? 0).toFixed(1)}px, 0) scale(${frameScale.toFixed(4)})` }
            : undefined
        "
        @mouseenter="hoverPaused = true"
        @mouseleave="hoverPaused = false"
      >
        <div
          class="kw-frame"
          aria-hidden="true"
          inert
        >
          <div class="kw-main">
            <BuddySidebar
              lang="en"
              :active-tab="activeTab"
              :pending-count="pendingCount"
            />

            <div class="kw-stage">
              <Transition name="kw-view" mode="out-in">
                <BuddyViewWorkbench
                  v-if="activeTab === 'orchestrate'"
                  key="orchestrate"
                  lang="en"
                  :demo-step="demoStep"
                />
                <BuddyViewSplitPanes
                  v-else-if="activeTab === 'split'"
                  key="split"
                  lang="en"
                  :demo-step="demoStep"
                  @select-tab="jumpToScene"
                />
                <BuddyViewDiff
                  v-else-if="activeTab === 'diff'"
                  key="diff"
                  lang="en"
                  :demo-step="demoStep"
                />
                <BuddyViewOverview
                  v-else-if="activeTab === 'worktrees'"
                  key="worktrees"
                  lang="en"
                  :approval-state="approvalState"
                  :demo-step="demoStep"
                  @decide="approvalState = $event ? 'approved' : 'denied'"
                  @reset-approval="approvalState = 'pending'"
                />
                <BuddyViewProviders
                  v-else-if="activeTab === 'routing'"
                  key="routing"
                  lang="en"
                  :demo-step="demoStep"
                />
                <BuddyViewUsage
                  v-else-if="activeTab === 'usage'"
                  key="usage"
                  lang="en"
                  :demo-step="demoStep"
                />
                <BuddyViewTerminal
                  v-else
                  key="terminal"
                  lang="en"
                  :demo-step="demoStep"
                />
              </Transition>
            </div>
          </div>

          <BuddyStatusBar
            lang="en"
            :pending-count="pendingCount"
            preset=""
            :hide-swatches="true"
          />
        </div>
      </div>
    </BProvider>

    <!-- External Apple-Style Sticky Floating Highlights Dock (OUTSIDE the device frame) -->
    <div class="kw-controls-dock">
      <div class="kw-controls" role="region" :aria-label="lang === 'zh' ? '实机演示播放控制' : 'Showcase playback controls'">
        <button
          type="button"
          class="kw-play-btn"
          :class="{ 'is-hover-paused': playing && hoverPaused }"
          :aria-label="playing ? (lang === 'zh' ? '暂停自动演示' : 'Pause showcase') : (lang === 'zh' ? '播放自动演示' : 'Play showcase')"
          @click="togglePlaying"
        >
          <Pause v-if="playing && !hoverPaused" :size="15" />
          <Play v-else :size="15" class="kw-play-ic" />
        </button>

        <div class="kw-rail" role="tablist" :aria-label="lang === 'zh' ? '切换演示场景' : 'Switch showcase scene'">
          <button
            v-for="tab in tabs"
            :key="tab.id"
            type="button"
            role="tab"
            class="kw-pill"
            :class="{ active: activeTab === tab.id }"
            :aria-selected="activeTab === tab.id"
            @click="jumpToScene(tab.id)"
          >
            <span class="kw-pill-label">{{ isNarrow ? tab.shortLabel : tab.label }}</span>
            <span class="kw-pill-track" aria-hidden="true">
              <span
                class="kw-pill-fill"
                :style="{
                  transform: `scaleX(${activeTab === tab.id ? sceneProgress : 0})`,
                }"
              />
            </span>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.kona-au-scope {
  margin-top: 32px;
  text-align: left;
  display: flex;
  flex-direction: column;
  gap: 22px;
}

.kona-au-scope.is-embedded {
  margin-top: 0;
}

.kw-frame-shell {
  padding: 0;
  border-radius: 18px;
  border: 1px solid var(--line-strong);
  background: var(--au-surface);
  box-shadow: var(--shadow-window);
  overflow: hidden;
  transform-origin: center top;
  will-change: transform;
}

.kw-frame {
  border-radius: 17px;
  background: var(--au-surface);
  color: var(--au-text);
  overflow: hidden;
  display: flex;
  flex-direction: column;
  height: clamp(860px, 90vh, 980px);
  pointer-events: none;
  user-select: none;
  -webkit-user-select: none;
  transition: background-color 200ms ease, color 200ms ease;
}

.kw-main {
  flex: 1;
  display: grid;
  grid-template-columns: 232px minmax(0, 1fr);
  min-height: 0;
}

.kw-stage {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

/* ============================================================================
   External Apple-Style Sticky Floating Highlights Dock (Outside Desktop Window)
   ============================================================================ */
.kw-controls-dock {
  position: sticky;
  bottom: 20px;
  z-index: 25;
  display: flex;
  justify-content: center;
  pointer-events: none;
  padding-top: 4px;
}

.kw-controls {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  flex-wrap: wrap;
  pointer-events: auto;
}

.kw-play-btn {
  flex: none;
  width: 44px;
  height: 44px;
  border-radius: 999px;
  border: 1px solid var(--line-strong);
  background: color-mix(in srgb, var(--card-raised) 84%, transparent);
  backdrop-filter: blur(22px) saturate(180%);
  -webkit-backdrop-filter: blur(22px) saturate(180%);
  color: var(--ink);
  display: inline-grid;
  place-items: center;
  cursor: pointer;
  box-shadow: 0 10px 28px -8px rgba(27, 24, 21, 0.24), 0 1px 2px rgba(27, 24, 21, 0.08);
  transition: transform 180ms var(--ease-spring), border-color 160ms ease, background-color 160ms ease, box-shadow 200ms ease;
}

.kw-play-btn.is-hover-paused {
  border-color: var(--accent-border);
  box-shadow: 0 0 0 3px var(--accent-soft), 0 10px 28px -8px rgba(27, 24, 21, 0.24);
}

.kw-play-btn:hover {
  transform: scale(1.06);
  border-color: color-mix(in srgb, var(--ink) 28%, transparent);
}

.kw-play-btn:active {
  transform: scale(0.96);
}

.kw-play-ic {
  transform: translateX(1px);
}

.kw-rail {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 5px;
  border-radius: 999px;
  border: 1px solid var(--line-strong);
  background: color-mix(in srgb, var(--card-raised) 82%, transparent);
  backdrop-filter: blur(22px) saturate(180%);
  -webkit-backdrop-filter: blur(22px) saturate(180%);
  box-shadow: 0 12px 32px -10px rgba(27, 24, 21, 0.22), 0 1px 2px rgba(27, 24, 21, 0.06);
  max-width: 100%;
  flex-wrap: wrap;
  justify-content: center;
}

.kw-pill {
  position: relative;
  border: 0;
  background: transparent;
  height: 34px;
  padding: 0 15px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 500;
  color: var(--ink2);
  cursor: pointer;
  overflow: hidden;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: color 180ms ease, background-color 180ms ease;
}

.kw-pill:hover {
  color: var(--ink);
  background: color-mix(in srgb, var(--ink) 5%, transparent);
}

.kw-pill.active {
  color: var(--ink);
  font-weight: 600;
  background: var(--bg2);
}

.kw-pill-label {
  position: relative;
  z-index: 1;
  white-space: nowrap;
}

.kw-pill-track {
  position: absolute;
  left: 12px;
  right: 12px;
  bottom: 4px;
  height: 2px;
  border-radius: 99px;
  background: color-mix(in srgb, var(--ink) 10%, transparent);
  opacity: 0;
  transition: opacity 180ms ease;
}

.kw-pill.active .kw-pill-track {
  opacity: 1;
}

.kw-pill-fill {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 99px;
  background: var(--accent);
  transform-origin: left center;
}

@media (max-width: 960px) {
  .kw-frame { height: auto; min-height: 540px; }
  .kw-main { grid-template-columns: minmax(0, 1fr); }
}

@media (max-width: 720px) {
  .kw-rail {
    border-radius: 18px;
    padding: 5px 6px;
  }
  .kw-pill {
    height: 32px;
    padding: 0 11px;
    font-size: 12.5px;
  }
}
</style>
