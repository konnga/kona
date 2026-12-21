<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { BButton } from '@buddy-ui/vue'
import {
  Check,
  GitBranch,
  GitPullRequest,
  Lock,
  MessageSquare,
  MousePointer2,
  Pause,
  Play,
} from '@lucide/vue'
import type { BrandKey } from '../../data/brands'
import type { Locale } from '../../i18n/content'
import { Easing, interpolate, spring } from '../../lib/motion'
import { withBase } from '../../utils/url'
import BrandSvg from '../buddy/BrandSvg.vue'

const props = defineProps<{
  lang: Locale
}>()

const zh = computed(() => props.lang === 'zh')

const FPS = 60
const SCENE_LEN = 140
const TOTAL_FRAMES = SCENE_LEN * 4

const rootRef = ref<HTMLElement | null>(null)
const frame = ref(28)
const playing = ref(true)
const hoverPaused = ref(false)
const inView = ref(true)
const reducedMotion = ref(false)

const chapters = computed(() => [
  { id: 0, label: zh.value ? 'Worktree 并发派生' : 'Parallel Worktrees' },
  { id: 1, label: zh.value ? 'Diff 行级批注修订' : 'Inline Diff Revision' },
  { id: 2, label: zh.value ? '关窗后台持续保活' : 'Close-Window Survival' },
  { id: 3, label: zh.value ? '跨 Agent 接力交付' : 'Cross-Agent Handoff' },
])

const activeScene = computed(() => Math.min(3, Math.floor(frame.value / SCENE_LEN)))
const localFrame = computed(() => frame.value - activeScene.value * SCENE_LEN)

// Scene enter/exit smooth opacity envelope
const sceneOpacity = computed(() => {
  const lf = localFrame.value
  const enter = interpolate(lf, [0, 12], [0, 1], { easing: Easing.easeOutCubic })
  const exit = interpolate(lf, [SCENE_LEN - 12, SCENE_LEN], [1, 0], { easing: Easing.easeInOutCubic })
  return Math.min(enter, exit)
})

/* ============================================================================
   SCENE 0: Worktree Fan-out (frames 0..139)
   ============================================================================ */
const s0Hub = computed(() => spring({ frame: localFrame.value, fps: FPS, config: { damping: 16, stiffness: 190 } }))
const s0Wire = computed(() =>
  interpolate(localFrame.value, [12, 46], [0, 1], { easing: Easing.easeOutCubic }),
)
const s0Packet = computed(() =>
  interpolate(localFrame.value, [22, 62], [0, 1], { easing: Easing.easeInOutCubic }),
)

const s0Nodes = computed(() => {
  const specs: { id: string; brand: BrandKey; agent: string; branch: string; add: number; del: number; delay: number }[] = [
    { id: 'c', brand: 'claude', agent: 'Claude Code', branch: 'worktree/auth-race', add: 48, del: 11, delay: 18 },
    { id: 'x', brand: 'codex', agent: 'Codex CLI', branch: 'worktree/diff-stage', add: 92, del: 24, delay: 28 },
    { id: 'p', brand: 'pi', agent: 'Pi 1.7+', branch: 'worktree/usage-agg', add: 31, del: 4, delay: 38 },
  ]
  return specs.map((item) => {
    const enter = spring({ frame: localFrame.value, fps: FPS, delay: item.delay, config: { damping: 15, stiffness: 170 } })
    const countP = interpolate(localFrame.value, [item.delay + 18, item.delay + 68], [0, 1], {
      easing: Easing.easeOutExpo,
    })
    return {
      ...item,
      enter,
      curAdd: Math.round(item.add * countP),
      curDel: Math.round(item.del * countP),
      pct: Math.round(22 + countP * 78),
    }
  })
})

/* ============================================================================
   SCENE 1: Inline Diff Annotation → Instant Revision (frames 140..279)
   ============================================================================ */
const s1Card = computed(() => spring({ frame: localFrame.value, fps: FPS, config: { damping: 17, stiffness: 180 } }))
const s1CursorX = computed(() =>
  interpolate(localFrame.value, [14, 40, 82, 98], [76, 22, 22, 74], { easing: Easing.easeInOutCubic }),
)
const s1CursorY = computed(() =>
  interpolate(localFrame.value, [14, 40, 82, 98], [76, 40, 40, 74], { easing: Easing.easeInOutCubic }),
)
const s1ClickRipple = computed(() =>
  interpolate(localFrame.value, [40, 56], [0, 1], { easing: Easing.easeOutCubic }),
)
const s1CommentSpring = computed(() =>
  spring({ frame: localFrame.value, fps: FPS, delay: 44, config: { damping: 14, stiffness: 180 } }),
)
const s1Revised = computed(() => localFrame.value >= 94)
const s1BadgeSpring = computed(() =>
  spring({ frame: localFrame.value, fps: FPS, delay: 94, config: { damping: 14, stiffness: 200 } }),
)

/* ============================================================================
   SCENE 2: Close Window → Daemon Stays Live → Reattach (frames 280..419)
   ============================================================================ */
const s2CursorX = computed(() =>
  interpolate(localFrame.value, [10, 32], [58, 12], { easing: Easing.easeInOutCubic }),
)
const s2CursorY = computed(() =>
  interpolate(localFrame.value, [10, 32], [58, 16], { easing: Easing.easeInOutCubic }),
)
const s2CursorOpacity = computed(() =>
  interpolate(localFrame.value, [6, 14, 34, 42], [0, 1, 1, 0]),
)
const s2Closed = computed(() => localFrame.value >= 34 && localFrame.value < 104)
const s2CloseProg = computed(() => {
  if (localFrame.value < 34) return 0
  if (localFrame.value < 104) {
    return spring({ frame: localFrame.value, fps: FPS, delay: 34, config: { damping: 16, stiffness: 175 } })
  }
  return 1 - spring({ frame: localFrame.value, fps: FPS, delay: 104, config: { damping: 16, stiffness: 175 } })
})
const s2BufferedCount = computed(() => {
  if (localFrame.value < 44) return 0
  if (localFrame.value < 64) return 1
  if (localFrame.value < 82) return 2
  return 3
})
const s2Reattached = computed(() => localFrame.value >= 106)

/* ============================================================================
   SCENE 3: Cross-Agent Handoff & PR Ready (frames 420..559)
   ============================================================================ */
const s3Progress = computed(() =>
  interpolate(localFrame.value, [16, 102], [0, 1], { easing: Easing.easeInOutCubic }),
)
const s3Stations = computed(() => {
  const list: { brand: BrandKey; agent: string; role: string; at: number }[] = [
    { brand: 'claude', agent: 'Claude Code', role: zh.value ? '定位竞态根因' : 'Isolate race', at: 0.05 },
    { brand: 'codex', agent: 'Codex CLI', role: zh.value ? '编写修复护栏' : 'Write fix', at: 0.48 },
    { brand: 'pi', agent: 'Pi 1.7+', role: zh.value ? '补测与留痕' : 'Tests & sign-off', at: 0.88 },
  ]
  return list.map((st, idx) => {
    const enter = spring({ frame: localFrame.value, fps: FPS, delay: idx * 8, config: { damping: 15, stiffness: 180 } })
    const lit = s3Progress.value >= st.at
    return { ...st, enter, lit }
  })
})
const s3PrSpring = computed(() =>
  spring({ frame: localFrame.value, fps: FPS, delay: 98, config: { damping: 13, stiffness: 190 } }),
)

function chapterFill(idx: number): number {
  const start = idx * SCENE_LEN
  const end = start + SCENE_LEN
  if (frame.value >= end) return 100
  if (frame.value <= start) return 0
  return ((frame.value - start) / SCENE_LEN) * 100
}

function jumpChapter(idx: number) {
  frame.value = idx * SCENE_LEN + 12
}

function togglePlay() {
  playing.value = !playing.value
}

/* 60fps requestAnimationFrame loop */
let rafId = 0
let lastTs = 0
let io: IntersectionObserver | null = null

function loop(ts: number) {
  if (!lastTs) lastTs = ts
  const dt = Math.min(ts - lastTs, 48)
  lastTs = ts

  if (playing.value && !hoverPaused.value && inView.value && !document.hidden && !reducedMotion.value) {
    frame.value = (frame.value + (dt * FPS) / 1000) % TOTAL_FRAMES
  }
  rafId = requestAnimationFrame(loop)
}

onMounted(() => {
  reducedMotion.value = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reducedMotion.value) {
    playing.value = false
    frame.value = 64
  }

  if (rootRef.value && 'IntersectionObserver' in window) {
    io = new IntersectionObserver((entries) => {
      inView.value = entries[0]?.isIntersecting ?? true
    })
    io.observe(rootRef.value)
  }

  rafId = requestAnimationFrame(loop)
})

onBeforeUnmount(() => {
  cancelAnimationFrame(rafId)
  io?.disconnect()
})
</script>

<template>
  <div ref="rootRef" class="reel-shell">
    <!-- 60fps Spring Motion Canvas (pauses on hover) -->
    <div
      class="reel-stage"
      :style="{ opacity: sceneOpacity }"
      :data-hover-paused="hoverPaused || undefined"
      @mouseenter="hoverPaused = true"
      @mouseleave="hoverPaused = false"
    >
      <!-- ==============================================================
           SCENE 0: PARALLEL WORKTREES FAN-OUT
           ============================================================== -->
      <div v-if="activeScene === 0" class="scene s0">
        <div
          class="s0-hub"
          :style="{ transform: `scale(${0.86 + s0Hub * 0.14})`, opacity: Math.min(1, s0Hub * 1.2) }"
        >
          <img :src="withBase('kona-logo.png')" alt="" width="42" height="42" />
          <b>Kona Daemon</b>
          <code>repo: kona @ 740ab9e</code>
        </div>

        <svg class="s0-wires" viewBox="0 0 120 220" preserveAspectRatio="none" aria-hidden="true">
          <path
            d="M 0 110 C 60 110, 52 34, 120 34"
            class="wire-bg"
          />
          <path
            d="M 0 110 L 120 110"
            class="wire-bg"
          />
          <path
            d="M 0 110 C 60 110, 52 186, 120 186"
            class="wire-bg"
          />
          <path
            d="M 0 110 C 60 110, 52 34, 120 34"
            class="wire-fg"
            pathLength="100"
            :stroke-dasharray="100"
            :stroke-dashoffset="100 - s0Wire * 100"
          />
          <path
            d="M 0 110 L 120 110"
            class="wire-fg"
            pathLength="100"
            :stroke-dasharray="100"
            :stroke-dashoffset="100 - s0Wire * 100"
          />
          <path
            d="M 0 110 C 60 110, 52 186, 120 186"
            class="wire-fg"
            pathLength="100"
            :stroke-dasharray="100"
            :stroke-dashoffset="100 - s0Wire * 100"
          />
          <circle
            v-if="s0Packet > 0.02 && s0Packet < 0.98"
            :cx="s0Packet * 120"
            :cy="110 - Math.sin(s0Packet * Math.PI * 0.5) * 76"
            r="3.5"
            class="wire-pkt"
          />
          <circle
            v-if="s0Packet > 0.02 && s0Packet < 0.98"
            :cx="s0Packet * 120"
            cy="110"
            r="3.5"
            class="wire-pkt"
          />
          <circle
            v-if="s0Packet > 0.02 && s0Packet < 0.98"
            :cx="s0Packet * 120"
            :cy="110 + Math.sin(s0Packet * Math.PI * 0.5) * 76"
            r="3.5"
            class="wire-pkt"
          />
        </svg>

        <div class="s0-lanes">
          <div
            v-for="node in s0Nodes"
            :key="node.id"
            class="s0-card"
            :style="{
              opacity: Math.min(1, node.enter * 1.2),
              transform: `translateX(${(1 - node.enter) * 26}px) scale(${0.95 + node.enter * 0.05})`,
            }"
          >
            <div class="s0-c-top">
              <BrandSvg :brand="node.brand" :size="17" />
              <b>{{ node.agent }}</b>
              <span class="s0-br"><GitBranch :size="11" /> {{ node.branch }}</span>
              <span class="s0-lock"><Lock :size="11" /></span>
            </div>
            <div class="s0-c-bot">
              <div class="s0-bar"><i :style="{ width: `${node.pct}%` }" /></div>
              <span class="s0-delta tabular">
                <em class="add">+{{ node.curAdd }}</em>
                <em class="del">-{{ node.curDel }}</em>
              </span>
            </div>
          </div>
        </div>
      </div>

      <!-- ==============================================================
           SCENE 1: INLINE DIFF ANNOTATION → LIVE AGENT REVISION
           ============================================================== -->
      <div v-else-if="activeScene === 1" class="scene s1">
        <div
          class="s1-win"
          :style="{ transform: `translateY(${(1 - s1Card) * 18}px) scale(${0.96 + s1Card * 0.04})` }"
        >
          <div class="s1-bar">
            <span class="s1-file">src/auth/refresh-queue.ts</span>
            <span
              v-if="s1Revised"
              class="s1-done"
              :style="{ transform: `scale(${0.8 + s1BadgeSpring * 0.2})`, opacity: Math.min(1, s1BadgeSpring) }"
            >
              <Check :size="12" />
              {{ zh ? 'Claude Code 已按批注修订' : 'Revised by Claude Code' }}
            </span>
          </div>

          <div class="s1-lines">
            <div class="s1-line"><i>41</i><code>  async refresh(loader: Loader, signal?: AbortSignal) &#123;</code></div>
            <div class="s1-line target" :class="{ revised: s1Revised }">
              <i>42</i>
              <code>
                {{
                  s1Revised
                    ? '    if (this.inflight) return withTimeoutGuard(this.inflight, signal)'
                    : '    if (this.inflight) return this.inflight'
                }}
              </code>
            </div>
            <div class="s1-line"><i>43</i><code>    this.inflight = loader().finally(() =&gt; (this.inflight = null))</code></div>
          </div>

          <!-- Springing inline comment card -->
          <div
            class="s1-comment"
            :style="{
              opacity: Math.min(1, s1CommentSpring),
              transform: `translateY(${(1 - s1CommentSpring) * 14}px) scale(${0.95 + s1CommentSpring * 0.05})`,
            }"
          >
            <MessageSquare :size="13" class="s1-cm-ic" />
            <div class="s1-cm-body">
              <strong>L42 · {{ zh ? '行级批注' : 'Inline comment' }}</strong>
              <span>
                {{
                  zh
                    ? '复用 inflight 时也透传 AbortSignal，避免调用方取消后悬空等待。'
                    : 'Forward AbortSignal when reusing inflight so canceled callers never hang.'
                }}
              </span>
            </div>
            <span class="s1-cm-chip" :class="{ done: s1Revised }">
              <BrandSvg brand="claude" :size="13" />
              <span>{{ s1Revised ? (zh ? '已应用' : 'Applied') : (zh ? '发送修订' : 'Sending…') }}</span>
            </span>
          </div>

          <!-- Animated cursor & click ripple -->
          <div
            class="s1-cursor"
            :style="{ left: `${s1CursorX}%`, top: `${s1CursorY}%` }"
          >
            <span
              v-if="s1ClickRipple > 0.01 && s1ClickRipple < 0.99"
              class="s1-ripple"
              :style="{
                transform: `translate(-50%, -50%) scale(${0.4 + s1ClickRipple * 1.9})`,
                opacity: 1 - s1ClickRipple,
              }"
            />
            <MousePointer2 :size="18" />
          </div>
        </div>
      </div>

      <!-- ==============================================================
           SCENE 2: CLOSE WINDOW → DAEMON STAYS LIVE → REATTACH
           ============================================================== -->
      <div v-else-if="activeScene === 2" class="scene s2">
        <!-- Window frame morphing down on close -->
        <div
          class="s2-win"
          :style="{
            opacity: Math.max(0, 1 - s2CloseProg * 1.25),
            transform: `translateY(${s2CloseProg * 36}px) scale(${1 - s2CloseProg * 0.16})`,
          }"
        >
          <div class="s2-bar">
            <span class="d red" />
            <span class="d amber" />
            <span class="d green" />
            <span class="s2-t">Kona — worktree/auth-race</span>
            <span v-if="s2Reattached" class="s2-re">{{ zh ? '✓ 已瞬间接回现场' : '✓ Reattached live' }}</span>
          </div>
          <div class="s2-logs">
            <div><em>00:12</em><b>Claude</b><span>{{ zh ? '写入 RefreshQueue 并发合流逻辑' : 'Wrote RefreshQueue inflight dedup' }}</span></div>
            <div><em>00:16</em><b>PTY</b><span>pnpm test tests/auth-refresh.test.ts</span></div>
            <div v-if="s2Reattached" class="hi"><em>00:21</em><b>Daemon</b><span>{{ zh ? '已无缝同步关窗期间缓存的 3 条输出' : 'Synced 3 lines buffered while window was closed' }}</span></div>
          </div>

          <div
            class="s2-cursor"
            :style="{ left: `${s2CursorX}%`, top: `${s2CursorY}%`, opacity: s2CursorOpacity }"
          >
            <MousePointer2 :size="18" />
          </div>
        </div>

        <!-- Live Daemon Capsule springing into center when window closes -->
        <div
          class="s2-capsule"
          :style="{
            opacity: Math.min(1, Math.max(0, (s2CloseProg - 0.15) * 1.3)),
            transform: `translateY(${(1 - s2CloseProg) * -18}px) scale(${0.92 + s2CloseProg * 0.08})`,
            pointerEvents: s2Closed ? 'auto' : 'none',
          }"
        >
          <div class="s2-cap-icon">
            <img :src="withBase('kona-logo.png')" alt="" width="44" height="44" />
            <span class="s2-pulse" />
          </div>
          <div class="s2-cap-copy">
            <strong>{{ zh ? '窗口已关闭 · Kona Daemon 持续托管' : 'Window closed · Kona Daemon active' }}</strong>
            <code class="tabular">
              {{
                zh
                  ? `3 个真实进程与 PTY 活跃 · 已缓存 +${s2BufferedCount} 条新输出 · 0 中断`
                  : `3 live processes & PTY · +${s2BufferedCount} buffered lines · 0 killed`
              }}
            </code>
          </div>
          <span class="s2-eq" aria-hidden="true"><i /><i /><i /><i /></span>
        </div>
      </div>

      <!-- ==============================================================
           SCENE 3: CROSS-AGENT HANDOFF → PR READY
           ============================================================== -->
      <div v-else class="scene s3">
        <div class="s3-track-wrap">
          <div class="s3-rail">
            <div class="s3-rail-fill" :style="{ width: `${s3Progress * 100}%` }" />
            <div class="s3-baton" :style="{ left: `${s3Progress * 100}%` }" />
          </div>

          <div class="s3-nodes">
            <div
              v-for="st in s3Stations"
              :key="st.agent"
              class="s3-node"
              :class="{ lit: st.lit }"
              :style="{
                opacity: Math.min(1, st.enter * 1.2),
                transform: `translateY(${(1 - st.enter) * 16}px) scale(${st.lit ? 1.03 : 0.98})`,
              }"
            >
              <BrandSvg :brand="st.brand" :size="20" />
              <b>{{ st.agent }}</b>
              <span>{{ st.role }}</span>
            </div>
          </div>
        </div>

        <div
          class="s3-pr"
          :style="{
            opacity: Math.min(1, s3PrSpring),
            transform: `translateY(${(1 - s3PrSpring) * 12}px) scale(${0.94 + s3PrSpring * 0.06})`,
          }"
        >
          <GitPullRequest :size="15" />
          <b>PR #142 Ready</b>
          <span>{{ zh ? '上下文 0 丢失 · 4/4 单测通过' : '0 lost context · 4/4 tests passing' }}</span>
        </div>
      </div>
    </div>

    <!-- Remotion-style Interactive Chapter Scrubber Bar -->
    <div class="reel-controls">
      <BButton
        variant="secondary"
        size="sm"
        icon-only
        class="reel-play-btn"
        :aria-label="playing ? (zh ? '暂停动效' : 'Pause') : (zh ? '播放动效' : 'Play')"
        @click="togglePlay"
      >
        <Pause v-if="playing" :size="13" />
        <Play v-else :size="13" />
      </BButton>

      <div class="reel-chapters">
        <button
          v-for="ch in chapters"
          :key="ch.id"
          type="button"
          class="reel-ch"
          :class="{ active: activeScene === ch.id }"
          @click="jumpChapter(ch.id)"
        >
          <span class="reel-ch-bar">
            <i :style="{ width: `${chapterFill(ch.id)}%` }" />
          </span>
          <span class="reel-ch-label">{{ ch.label }}</span>
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.reel-shell {
  background: var(--atelier-bg2);
  border: 1px solid var(--atelier-line);
  border-radius: 18px;
  padding: 20px 22px 18px;
  display: grid;
  gap: 18px;
}

.reel-stage {
  position: relative;
  min-height: 286px;
  border-radius: 14px;
  background:
    radial-gradient(ellipse 60% 70% at 50% 45%, rgba(245, 166, 35, 0.075), transparent 72%),
    #110e0c;
  border: 1px solid var(--atelier-line);
  padding: 24px;
  display: grid;
  place-items: center;
  overflow: hidden;
}

.scene {
  width: 100%;
  max-width: 860px;
}

/* Scene 0: Parallel Worktree Fan-out */
.s0 {
  display: grid;
  grid-template-columns: 186px 110px minmax(0, 1fr);
  align-items: center;
}

.s0-hub {
  background: var(--atelier-card);
  border: 1px solid rgba(245, 166, 35, 0.45);
  box-shadow: 0 0 0 4px rgba(245, 166, 35, 0.08);
  border-radius: 14px;
  padding: 18px 14px;
  text-align: center;
  display: grid;
  justify-items: center;
  gap: 6px;
}

.s0-hub img {
  display: block;
  width: 42px;
  height: 42px;
  object-fit: contain;
}

.s0-hub b {
  font-size: 14.5px;
  color: var(--atelier-ink);
}

.s0-hub code {
  font-size: 11px;
  color: var(--atelier-ink3);
}

.s0-wires {
  width: 100%;
  height: 210px;
  overflow: visible;
}

.wire-bg {
  fill: none;
  stroke: rgba(245, 240, 230, 0.12);
  stroke-width: 1.5;
}

.wire-fg {
  fill: none;
  stroke: var(--atelier-accent);
  stroke-width: 2;
  stroke-linecap: round;
}

.wire-pkt {
  fill: #fff3d6;
  filter: drop-shadow(0 0 6px rgba(245, 166, 35, 0.85));
}

.s0-lanes {
  display: grid;
  gap: 10px;
}

.s0-card {
  background: var(--atelier-card);
  border: 1px solid var(--atelier-line);
  border-radius: 12px;
  padding: 11px 14px;
  display: grid;
  gap: 8px;
}

.s0-c-top {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13.5px;
  min-width: 0;
}

.s0-c-top b {
  color: var(--atelier-ink);
  white-space: nowrap;
}

.s0-br {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--atelier-ink3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.s0-lock {
  margin-left: auto;
  color: var(--atelier-accent);
  display: inline-flex;
}

.s0-c-bot {
  display: flex;
  align-items: center;
  gap: 12px;
}

.s0-bar {
  flex: 1;
  height: 4px;
  border-radius: 99px;
  background: rgba(245, 240, 230, 0.1);
  overflow: hidden;
}

.s0-bar i {
  display: block;
  height: 100%;
  background: var(--atelier-accent);
  border-radius: 99px;
}

.s0-delta {
  font-family: var(--font-mono);
  font-size: 11.5px;
  display: inline-flex;
  gap: 5px;
}

.s0-delta em { font-style: normal; }
.s0-delta .add { color: #4ade80; }
.s0-delta .del { color: #f87171; }

/* Scene 1: Inline Diff Annotation */
.s1 {
  max-width: 720px;
}

.s1-win {
  position: relative;
  border-radius: 13px;
  background: var(--atelier-card);
  border: 1px solid var(--atelier-line-strong);
  overflow: hidden;
}

.s1-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 14px;
  background: #14110e;
  border-bottom: 1px solid var(--atelier-line);
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--atelier-ink3);
}

.s1-done {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 9px;
  border-radius: 99px;
  background: rgba(74, 222, 128, 0.16);
  color: #4ade80;
  font-family: var(--font-sans);
  font-size: 11.5px;
  font-weight: 600;
}

.s1-lines {
  padding: 8px 0;
  font-family: var(--font-mono);
  font-size: 12px;
}

.s1-line {
  display: grid;
  grid-template-columns: 36px minmax(0, 1fr);
  padding: 5px 14px 5px 6px;
  color: var(--atelier-ink2);
}

.s1-line i {
  font-style: normal;
  text-align: right;
  padding-right: 12px;
  color: var(--atelier-ink3);
}

.s1-line code {
  white-space: pre;
  overflow: hidden;
  text-overflow: ellipsis;
}

.s1-line.target {
  background: rgba(248, 113, 113, 0.14);
  color: var(--atelier-ink);
  transition: background-color 260ms ease;
}

.s1-line.target.revised {
  background: rgba(74, 222, 128, 0.15);
}

.s1-comment {
  margin: 4px 14px 14px;
  padding: 11px 13px;
  border-radius: 10px;
  background: rgba(245, 166, 35, 0.09);
  border: 1px solid rgba(245, 166, 35, 0.34);
  display: flex;
  align-items: center;
  gap: 10px;
}

.s1-cm-ic {
  color: var(--atelier-accent);
  flex: none;
}

.s1-cm-body {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 2px;
}

.s1-cm-body strong {
  font-size: 12px;
  color: var(--atelier-ink);
}

.s1-cm-body span {
  font-size: 12px;
  color: var(--atelier-ink2);
}

.s1-cm-chip {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border-radius: 8px;
  background: var(--atelier-accent);
  color: #15120f;
  font-size: 11.5px;
  font-weight: 620;
}

.s1-cm-chip.done {
  background: rgba(74, 222, 128, 0.2);
  color: #4ade80;
}

.s1-cursor,
.s2-cursor {
  position: absolute;
  pointer-events: none;
  color: #fff;
  filter: drop-shadow(0 2px 6px rgba(0, 0, 0, 0.6));
  z-index: 5;
}

.s1-ripple {
  position: absolute;
  left: 2px;
  top: 2px;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  border: 2px solid var(--atelier-accent);
}

/* Scene 2: Close Window → Daemon Survival */
.s2 {
  max-width: 640px;
  display: grid;
  place-items: center;
}

.s2 > * {
  grid-area: 1 / 1;
  width: 100%;
}

.s2-win {
  position: relative;
  border-radius: 13px;
  background: var(--atelier-card);
  border: 1px solid var(--atelier-line-strong);
  overflow: hidden;
}

.s2-bar {
  height: 34px;
  padding: 0 12px;
  display: flex;
  align-items: center;
  gap: 6px;
  background: #14110e;
  border-bottom: 1px solid var(--atelier-line);
}

.s2-bar .d {
  width: 9px;
  height: 9px;
  border-radius: 50%;
}

.s2-bar .d.red { background: #ef6b5e; }
.s2-bar .d.amber { background: #f4be4f; }
.s2-bar .d.green { background: #62c554; }

.s2-t {
  margin-left: 6px;
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--atelier-ink3);
}

.s2-re {
  margin-left: auto;
  font-size: 11.5px;
  color: #4ade80;
  font-weight: 600;
}

.s2-logs {
  padding: 14px;
  display: grid;
  gap: 8px;
  font-family: var(--font-mono);
  font-size: 12px;
}

.s2-logs > div {
  display: flex;
  gap: 10px;
  color: var(--atelier-ink2);
}

.s2-logs em { font-style: normal; color: var(--atelier-ink3); }
.s2-logs b { color: var(--atelier-accent); min-width: 52px; }
.s2-logs > div.hi span { color: #4ade80; }

.s2-capsule {
  padding: 20px 22px;
  border-radius: 15px;
  background: rgba(245, 240, 230, 0.05);
  border: 1px dashed rgba(245, 166, 35, 0.55);
  box-shadow: 0 24px 54px -18px rgba(0, 0, 0, 0.75);
  display: flex;
  align-items: center;
  gap: 16px;
}

.s2-cap-icon {
  position: relative;
  flex: none;
}

.s2-cap-icon img { display: block; width: 44px; height: 44px; object-fit: contain; }

.s2-pulse {
  position: absolute;
  right: -3px;
  bottom: -3px;
  width: 11px;
  height: 11px;
  border-radius: 50%;
  background: #4ade80;
  border: 2px solid #110e0c;
}

.s2-cap-copy {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 3px;
}

.s2-cap-copy strong { font-size: 14.5px; color: var(--atelier-ink); }
.s2-cap-copy code { font-size: 12px; color: #4ade80; }

.s2-eq {
  display: inline-flex;
  align-items: flex-end;
  gap: 3px;
  height: 15px;
}

.s2-eq i {
  width: 2.5px;
  border-radius: 2px;
  background: var(--atelier-accent);
  animation: reelEq 0.9s ease-in-out infinite;
}

.s2-eq i:nth-child(1) { height: 7px; animation-delay: 0s; }
.s2-eq i:nth-child(2) { height: 15px; animation-delay: 0.16s; }
.s2-eq i:nth-child(3) { height: 10px; animation-delay: 0.32s; }
.s2-eq i:nth-child(4) { height: 13px; animation-delay: 0.48s; }

@keyframes reelEq {
  0%, 100% { transform: scaleY(0.42); }
  50% { transform: scaleY(1); }
}

/* Scene 3: Cross-Agent Handoff */
.s3 {
  display: grid;
  gap: 24px;
  justify-items: center;
}

.s3-track-wrap {
  position: relative;
  width: 100%;
  max-width: 720px;
}

.s3-rail {
  position: absolute;
  left: 14%;
  right: 14%;
  top: 50%;
  height: 3px;
  border-radius: 99px;
  background: rgba(245, 240, 230, 0.12);
  transform: translateY(-50%);
}

.s3-rail-fill {
  height: 100%;
  border-radius: 99px;
  background: var(--atelier-accent);
}

.s3-baton {
  position: absolute;
  top: 50%;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #fff3d6;
  box-shadow: 0 0 12px rgba(245, 166, 35, 0.95);
  transform: translate(-50%, -50%);
}

.s3-nodes {
  position: relative;
  z-index: 1;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 20px;
}

.s3-node {
  background: var(--atelier-card);
  border: 1px solid var(--atelier-line);
  border-radius: 14px;
  padding: 18px 14px;
  display: grid;
  justify-items: center;
  text-align: center;
  gap: 6px;
  transition: border-color 220ms ease, box-shadow 220ms ease;
}

.s3-node.lit {
  border-color: rgba(245, 166, 35, 0.6);
  box-shadow: 0 0 0 4px rgba(245, 166, 35, 0.1);
}

.s3-node b {
  font-size: 14px;
  color: var(--atelier-ink);
}

.s3-node span {
  font-size: 12px;
  color: var(--atelier-ink3);
}

.s3-pr {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  padding: 9px 16px;
  border-radius: 99px;
  background: rgba(74, 222, 128, 0.14);
  border: 1px solid rgba(74, 222, 128, 0.36);
  color: #4ade80;
  font-size: 13px;
}

.s3-pr span {
  color: var(--atelier-ink2);
}

/* Player Footer */
.reel-controls {
  display: flex;
  align-items: center;
  gap: 14px;
}

.reel-play-btn {
  width: 34px;
  height: 34px;
  min-width: 34px;
  min-height: 34px;
  padding: 0;
  border-radius: 9px;
  flex: none;
}

.reel-chapters {
  flex: 1;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}

.reel-ch {
  border: 0;
  background: transparent;
  padding: 4px 0;
  display: grid;
  gap: 7px;
  text-align: left;
  cursor: pointer;
}

.reel-ch-bar {
  display: block;
  height: 3px;
  border-radius: 99px;
  background: rgba(245, 240, 230, 0.14);
  overflow: hidden;
}

.reel-ch-bar i {
  display: block;
  height: 100%;
  background: var(--atelier-accent);
  border-radius: 99px;
}

.reel-ch-label {
  font-size: 12px;
  color: var(--atelier-ink3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: color 160ms ease;
}

.reel-ch.active .reel-ch-label,
.reel-ch:hover .reel-ch-label {
  color: var(--atelier-ink);
}

@media (max-width: 820px) {
  .s0 {
    grid-template-columns: 1fr;
    gap: 14px;
  }
  .s0-wires {
    display: none;
  }
  .s3-nodes {
    grid-template-columns: 1fr;
    gap: 10px;
  }
  .s3-rail {
    display: none;
  }
  .reel-chapters {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
