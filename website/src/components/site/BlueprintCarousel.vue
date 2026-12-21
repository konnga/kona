<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  GitBranch,
  ListChecks,
  Lock,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
} from '@lucide/vue'
import type { SiteContent } from '../../i18n/content'
import { withBase } from '../../utils/url'

defineProps<{
  blueprint: SiteContent['blueprint']
}>()

const railRef = ref<HTMLElement | null>(null)
const canPrev = ref(false)
const canNext = ref(true)

function formatLead(title: string) {
  return /[\u4e00-\u9fff]/.test(title) ? `${title}。` : `${title}. `
}

function updateScrollBounds() {
  const el = railRef.value
  if (!el) return
  canPrev.value = el.scrollLeft > 8
  canNext.value = el.scrollLeft + el.clientWidth < el.scrollWidth - 8
}

function stepRail(dir: -1 | 1) {
  const el = railRef.value
  if (!el) return
  const slide = el.querySelector<HTMLElement>('.bpc-slide')
  const stride = slide ? slide.offsetWidth + 20 : 392
  el.scrollBy({ left: dir * stride, behavior: 'smooth' })
}

onMounted(() => {
  updateScrollBounds()
  window.addEventListener('resize', updateScrollBounds, { passive: true })
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', updateScrollBounds)
})
</script>

<template>
  <section id="boundaries" class="bpc-sec">
    <div class="bpc-head-wrap" data-reveal>
      <h2 class="bpc-title">{{ blueprint.title }}</h2>
    </div>

    <!-- Edge-to-Edge Peek Horizontal Snap Gallery (Apple Product Page Style) -->
    <div
      ref="railRef"
      class="bpc-rail"
      @scroll.passive="updateScrollBounds"
    >
      <article
        v-for="item in blueprint.items"
        :key="item.title"
        class="bpc-slide"
      >
        <!-- Bespoke Minimal Architectural Schematic Card -->
        <div class="bpc-card" aria-hidden="true">
          <div class="bpc-art">
            <!-- 0: Config Isolation -->
            <div v-if="item.icon === 'config'" class="art-box">
              <div class="art-row muted">
                <Terminal :size="13" />
                <code>~/.claude</code>
                <span class="art-tag safe">untouched</span>
              </div>
              <div class="art-divider" />
              <div class="art-row lit">
                <SlidersHorizontal :size="13" />
                <code>KONA_ENV_DIR</code>
                <span class="art-tag accent">scoped</span>
              </div>
            </div>

            <!-- 1: Security Sandbox & Keychain -->
            <div v-else-if="item.icon === 'shield'" class="art-vault">
              <div class="art-ring outer">
                <div class="art-ring inner">
                  <ShieldCheck :size="24" />
                </div>
              </div>
              <div class="art-chips">
                <span>sandbox</span>
                <span><Lock :size="10" /> Keychain</span>
              </div>
            </div>

            <!-- 2: Per-turn Snapshots -->
            <div v-else-if="item.icon === 'snapshot'" class="art-box">
              <div class="art-snap">
                <span class="s-dot ok" />
                <code>turn #14 · +10 -3</code>
                <Camera :size="12" />
              </div>
              <div class="art-snap active">
                <span class="s-dot amber" />
                <code>review · signed off</code>
                <Check :size="12" />
              </div>
              <div class="art-snap">
                <span class="s-dot dim" />
                <code>export · audit.json</code>
              </div>
            </div>

            <!-- 3: Bounded Concurrency Queue -->
            <div v-else-if="item.icon === 'queue'" class="art-box">
              <div class="art-lane">
                <GitBranch :size="12" />
                <span>wt/auth</span>
                <span class="art-bar"><i style="width: 84%" /></span>
              </div>
              <div class="art-lane">
                <GitBranch :size="12" />
                <span>wt/tests</span>
                <span class="art-bar"><i style="width: 56%" /></span>
              </div>
              <div class="art-lane dim">
                <ListChecks :size="12" />
                <span>wt/docs</span>
                <span class="art-tag">queued</span>
              </div>
            </div>

            <!-- 4: Native Session Continuity -->
            <div v-else-if="item.icon === 'sync'" class="art-bridge">
              <span class="art-node"><Terminal :size="14" /> CLI</span>
              <span class="art-wire"><RefreshCw :size="13" /></span>
              <span class="art-node accent"><img :src="withBase('kona-logo.png')" alt="" width="16" height="16" /> Kona</span>
            </div>

            <!-- 5: KONA_HOME Multi-Instance -->
            <div v-else class="art-box">
              <div class="art-row lit">
                <FolderOpen :size="13" />
                <code>~/.kona-work</code>
                <span class="art-tag accent">pid 48219</span>
              </div>
              <div class="art-row">
                <FolderOpen :size="13" />
                <code>~/.kona-lab</code>
                <span class="art-tag">pid 49104</span>
              </div>
            </div>
          </div>
        </div>

        <!-- Apple-Style Below-Card Caption -->
        <div class="bpc-caption">
          <h3 class="bpc-lead">{{ formatLead(item.title) }}</h3><p class="bpc-body">{{ item.body }}</p>
        </div>
      </article>
    </div>

    <!-- Apple Signature Circular Twin Navigation Buttons -->
    <div class="bpc-nav-wrap">
      <div class="bpc-nav">
        <button
          type="button"
          class="bpc-nav-btn"
          :disabled="!canPrev"
          :aria-label="blueprint.prevLabel"
          @click="stepRail(-1)"
        >
          <ChevronLeft :size="18" />
        </button>
        <button
          type="button"
          class="bpc-nav-btn"
          :disabled="!canNext"
          :aria-label="blueprint.nextLabel"
          @click="stepRail(1)"
        >
          <ChevronRight :size="18" />
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.bpc-sec {
  padding: 120px 0 112px;
  background: var(--bg2);
  border-block: 1px solid var(--line);
  scroll-margin-top: 64px;
}

.bpc-head-wrap,
.bpc-nav-wrap {
  max-width: var(--wrap);
  margin: 0 auto;
  padding: 0 var(--gutter);
}

.bpc-title {
  margin: 0 0 44px;
  font-size: clamp(32px, 4.4vw, 52px);
  line-height: 1.07;
  letter-spacing: -0.034em;
  font-weight: 700;
  color: var(--ink);
  text-wrap: balance;
}

/* Edge-to-Edge Peek Scroll-Snap Track */
.bpc-rail {
  display: flex;
  gap: 20px;
  overflow-x: auto;
  scroll-snap-type: x mandatory;
  scroll-padding-inline-start: max(var(--gutter), calc((100vw - var(--wrap)) / 2 + var(--gutter)));
  padding-inline: max(var(--gutter), calc((100vw - var(--wrap)) / 2 + var(--gutter)));
  padding-block: 6px 14px;
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
}

.bpc-rail::-webkit-scrollbar {
  display: none;
}

.bpc-slide {
  flex: none;
  width: min(372px, calc(100vw - 48px));
  scroll-snap-align: start;
  display: flex;
  flex-direction: column;
}

.bpc-card {
  width: 100%;
  height: 248px;
  border-radius: 26px;
  background: var(--card);
  border: 1px solid var(--line);
  padding: 24px;
  display: grid;
  place-items: center;
}

/* Minimal Architectural Visual Schematics */
.bpc-art {
  width: 100%;
  display: grid;
  place-items: center;
}

/* Apple-Style Below-Card Caption */
.bpc-caption {
  margin-top: 18px;
  padding-inline: 4px;
  font-size: 15.5px;
  line-height: 1.58;
  letter-spacing: -0.01em;
  color: var(--ink2);
}

.bpc-lead {
  display: inline;
  margin: 0;
  font: inherit;
  font-weight: 620;
  color: var(--ink);
}

.bpc-body {
  display: inline;
  margin: 0;
}

.art-box {
  width: 100%;
  border-radius: 16px;
  border: 1px solid var(--line);
  background: var(--bg);
  padding: 14px;
  display: grid;
  gap: 10px;
}

.art-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  color: var(--ink2);
}

.art-row.lit { color: var(--ink); font-weight: 560; }
.art-row.muted { opacity: 0.72; }
.art-row code { font-size: 12px; }

.art-divider {
  height: 1px;
  background: var(--line);
}

.art-tag {
  margin-left: auto;
  padding: 2px 8px;
  border-radius: 99px;
  background: var(--bg2);
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--ink3);
}

.art-tag.safe { background: var(--green-soft); color: var(--green); }
.art-tag.accent { background: var(--accent-soft); color: var(--accent); font-weight: 600; }

.art-vault {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
}

.art-ring {
  border-radius: 50%;
  display: grid;
  place-items: center;
}

.art-ring.outer {
  width: 96px;
  height: 96px;
  background: var(--accent-soft);
  border: 1px solid var(--accent-border);
}

.art-ring.inner {
  width: 60px;
  height: 60px;
  background: var(--card-raised);
  border: 1px solid var(--line-strong);
  color: var(--accent);
}

.art-chips {
  display: flex;
  gap: 8px;
}

.art-chips span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border-radius: 99px;
  background: var(--bg);
  border: 1px solid var(--line);
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink2);
}

.art-snap {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border-radius: 10px;
  font-size: 12px;
  color: var(--ink2);
}

.art-snap.active {
  background: var(--card-raised);
  border: 1px solid var(--line);
  color: var(--ink);
  font-weight: 550;
}

.art-snap svg { margin-left: auto; color: var(--accent); }
.s-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; }
.s-dot.ok { background: var(--green); }
.s-dot.amber { background: var(--accent); }
.s-dot.dim { background: var(--line-strong); }

.art-lane {
  display: flex;
  align-items: center;
  gap: 8px;
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--ink);
}

.art-lane.dim { color: var(--ink3); }
.art-lane svg { color: var(--accent); flex: none; }
.art-lane.dim svg { color: var(--ink3); }

.art-bar {
  margin-left: auto;
  width: 96px;
  height: 6px;
  border-radius: 99px;
  background: var(--bg2);
  overflow: hidden;
}

.art-bar i {
  display: block;
  height: 100%;
  border-radius: 99px;
  background: var(--accent);
}

.art-bridge {
  display: flex;
  align-items: center;
  gap: 12px;
}

.art-node {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 10px 14px;
  border-radius: 14px;
  background: var(--bg);
  border: 1px solid var(--line);
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
}

.art-node.accent {
  background: var(--accent-soft);
  border-color: var(--accent-border);
}

.art-wire {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 1px solid var(--line);
  background: var(--card-raised);
  color: var(--accent);
  display: inline-grid;
  place-items: center;
}

/* Bottom-Right Carousel Arrows */
.bpc-nav-wrap {
  margin-top: 26px;
  display: flex;
  justify-content: flex-end;
}

.bpc-nav {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.bpc-nav-btn {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  border: 1px solid var(--line-strong);
  background: var(--card-raised);
  color: var(--ink);
  display: inline-grid;
  place-items: center;
  cursor: pointer;
  transition: transform 180ms var(--ease-spring), opacity 160ms ease, background-color 160ms ease;
}

.bpc-nav-btn:hover:not(:disabled) {
  transform: scale(1.06);
  background: var(--card);
}

.bpc-nav-btn:disabled {
  opacity: 0.34;
  cursor: default;
}

@media (max-width: 720px) {
  .bpc-sec { padding: 84px 0 76px; }
  .bpc-card { height: 220px; padding: 20px; }
  .bpc-caption { margin-top: 14px; font-size: 14.5px; }
}
</style>
