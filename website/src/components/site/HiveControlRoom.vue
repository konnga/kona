<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { BButton, BChip, BProgress, BScrollArea, BSegmentedControl } from '@buddy-ui/vue'
import {
  AppWindow,
  ArrowRight,
  Check,
  GitBranch,
  Lock,
  MonitorOff,
  Plus,
  RotateCcw,
  ShieldAlert,
  Terminal,
} from '@lucide/vue'
import type { BrandKey } from '../../data/brands'
import type { Locale, SiteContent } from '../../i18n/content'
import { withBase } from '../../utils/url'
import BrandSvg from '../buddy/BrandSvg.vue'
import KonaMotionReel from './KonaMotionReel.vue'

type HiveMode = 'reel' | 'worktree' | 'daemon' | 'handoff'

interface WorktreeCell {
  id: string
  branch: string
  brand: BrandKey
  agent: string
  task: string
  added: number
  removed: number
  progress: number
  status: 'running' | 'approval' | 'done'
  approvalCmd?: string
}

interface DaemonLog {
  id: number
  time: string
  source: string
  text: string
  whileClosed: boolean
}

const props = defineProps<{
  lang: Locale
  content: SiteContent['hive']
}>()

const zh = computed(() => props.lang === 'zh')
const mode = ref<HiveMode>('reel')

const modeOptions = computed(() => [
  { value: 'reel', label: props.content.modes.reel },
  { value: 'worktree', label: props.content.modes.worktree },
  { value: 'daemon', label: props.content.modes.daemon },
  { value: 'handoff', label: props.content.modes.handoff },
])

const modeModel = computed({
  get: () => mode.value,
  set: (v: string) => {
    mode.value = v as HiveMode
  },
})

/* ============================================================================
   Mode 1: Interactive Parallel Worktree Hive Cells
   ============================================================================ */
function buildInitialCells(): WorktreeCell[] {
  return [
    {
      id: 'wt-1',
      branch: 'worktree/auth-race',
      brand: 'claude',
      agent: 'Claude Code',
      task: zh.value ? '合并并发 token 刷新锁并补边界测试' : 'Deduplicate concurrent token refresh locks',
      added: 48,
      removed: 11,
      progress: 86,
      status: 'running',
    },
    {
      id: 'wt-2',
      branch: 'worktree/diff-stage',
      brand: 'codex',
      agent: 'Codex CLI',
      task: zh.value ? '支持按块与单行暂存并生成 patch' : 'Implement hunk & single-line git staging',
      added: 92,
      removed: 24,
      progress: 100,
      status: 'done',
    },
    {
      id: 'wt-3',
      branch: 'worktree/usage-agg',
      brand: 'pi',
      agent: 'Pi 1.7+',
      task: zh.value ? '聚合本地多来源日志生成年度热力图' : 'Aggregate multi-source logs into heatmap',
      added: 31,
      removed: 4,
      progress: 58,
      status: 'approval',
      approvalCmd: 'write src/service/usage-adapters/aggregate.ts',
    },
  ]
}

const cells = ref<WorktreeCell[]>(buildInitialCells())
const extraSpawned = ref(false)

const pendingApprovalCount = computed(() => cells.value.filter((c) => c.status === 'approval').length)

function approveCell(id: string) {
  const cell = cells.value.find((c) => c.id === id)
  if (!cell || cell.status !== 'approval') return
  cell.status = 'running'
  cell.progress = 78
  setTimeout(() => {
    cell.progress = 100
    cell.status = 'done'
    cell.added += 16
  }, 520)
}

function spawnExtraWorktree() {
  if (extraSpawned.value) return
  extraSpawned.value = true
  cells.value.push({
    id: 'wt-4',
    branch: 'worktree/pty-resize',
    brand: 'deepseek',
    agent: 'DeepSeek Harness',
    task: zh.value ? '窗口重连后自动恢复 PTY cols/rows' : 'Sync PTY cols/rows on window reconnect',
    added: 19,
    removed: 3,
    progress: 42,
    status: 'running',
  })
}

function resetCells() {
  extraSpawned.value = false
  cells.value = buildInitialCells()
}

/* ============================================================================
   Mode 2: Close-Window Survival Live Test
   ============================================================================ */
const windowClosed = ref(false)
const uptimeSec = ref(18)
const bgCapturedCount = ref(0)
let logSeq = 4

const daemonLogs = ref<DaemonLog[]>([
  { id: 1, time: '00:08', source: 'Claude', text: zh.value ? '已定位 refresh-queue.ts 中的重复刷新竞态' : 'Isolated duplicate refresh race in refresh-queue.ts', whileClosed: false },
  { id: 2, time: '00:13', source: 'PTY', text: 'pnpm test tests/auth-refresh.test.ts  (running...)', whileClosed: false },
  { id: 3, time: '00:17', source: 'Codex', text: zh.value ? 'worktree/diff-stage 变更已就绪，等待行级审阅' : 'worktree/diff-stage ready for inline diff review', whileClosed: false },
])

const STREAM_POOL = computed(() =>
  zh.value
    ? [
        { source: 'Claude', text: '写入 inflight Promise 复用与 finally 清理逻辑' },
        { source: 'PTY', text: '✓ auth-refresh.test.ts (4 passed · 118ms)' },
        { source: 'Daemon', text: '已保存本轮快照 snapshot #09 · 0 进程中断' },
        { source: 'Pi', text: '热力图聚合完成：365 天记录 / 0 错误' },
      ]
    : [
        { source: 'Claude', text: 'Wrote inflight Promise dedup and finally cleanup' },
        { source: 'PTY', text: '✓ auth-refresh.test.ts (4 passed · 118ms)' },
        { source: 'Daemon', text: 'Saved turn snapshot #09 · 0 interrupted runs' },
        { source: 'Pi', text: 'Heatmap aggregated: 365 days / 0 errors' },
      ],
)

const formattedUptime = computed(() => {
  const m = String(Math.floor(uptimeSec.value / 60)).padStart(2, '0')
  const s = String(uptimeSec.value % 60).padStart(2, '0')
  return `${m}:${s}`
})

function pushDaemonLog(whileClosed: boolean) {
  const sample = STREAM_POOL.value[logSeq % STREAM_POOL.value.length]!
  const entry: DaemonLog = {
    id: logSeq++,
    time: formattedUptime.value,
    source: sample.source,
    text: sample.text,
    whileClosed,
  }
  daemonLogs.value = [...daemonLogs.value.slice(-4), entry]
  if (whileClosed) {
    bgCapturedCount.value += 1
  }
}

let closePulseTimer: ReturnType<typeof setTimeout> | null = null

function toggleWindow(next?: boolean) {
  const target = typeof next === 'boolean' ? next : !windowClosed.value
  windowClosed.value = target
  if (closePulseTimer) {
    clearTimeout(closePulseTimer)
    closePulseTimer = null
  }
  if (target) {
    closePulseTimer = setTimeout(() => {
      if (windowClosed.value) pushDaemonLog(true)
    }, 900)
  } else {
    bgCapturedCount.value = 0
  }
}

/* ============================================================================
   Mode 3: Cross-Agent Context Handoff Rail
   ============================================================================ */
const activeStage = ref(0)

const handoffStages = computed(() => [
  {
    step: '01',
    brand: 'claude' as BrandKey,
    agent: 'Claude Code',
    role: zh.value ? '排查与定位根因' : 'Investigate root cause',
    summary: zh.value
      ? '读取错误堆栈与本地日志，确认高并发刷新时未缓存 inflight Promise，并发现 cleanupWorktree 缺少 managedByKona 护栏。'
      : 'Inspected logs and stack traces, confirming missing inflight Promise dedup and an unguarded cleanupWorktree path.',
    files: ['src/auth/refresh-queue.ts', 'src/service/worktree.ts'],
    nextLabel: zh.value ? '打包现场移交给 Codex' : 'Hand off context to Codex',
  },
  {
    step: '02',
    brand: 'codex' as BrandKey,
    agent: 'Codex CLI',
    role: zh.value ? '编写修复与护栏' : 'Implement fix & guards',
    summary: zh.value
      ? '直接继承 Claude Code 的诊断结论与行号锚点，无需重新解释背景；完成 RefreshQueue 合流与 .kona/worktrees/ 前缀校验。'
      : 'Inherits Claude Code’s diagnosis and exact file anchors with zero re-prompting; implements RefreshQueue dedup and worktree path guards.',
    files: ['src/auth/refresh-queue.ts (+14 -3)', 'src/service/worktree.ts (+9 -2)'],
    nextLabel: zh.value ? '移交给 Pi 补测验收' : 'Hand off to Pi for tests',
  },
  {
    step: '03',
    brand: 'pi' as BrandKey,
    agent: 'Pi 1.7+',
    role: zh.value ? '补齐单测与验收留痕' : 'Add tests & record sign-off',
    summary: zh.value
      ? '继承当前 Worktree 未提交 Diff 与终端状态，补充并发竞态单测并跑完离线验证，生成本轮文件快照供人工验收。'
      : 'Continues on the active worktree diff and PTY state, adds race condition tests, runs offline checks, and saves a turn snapshot.',
    files: ['tests/auth-refresh.test.ts (+42)', 'Snapshot #12 · 4/4 passed'],
    nextLabel: zh.value ? '回到阶段 01 重看' : 'Restart from stage 01',
  },
])

function advanceHandoff() {
  activeStage.value = (activeStage.value + 1) % handoffStages.value.length
}

/* Timers & external event hook */
let timer: ReturnType<typeof setInterval> | null = null
let onSimClose: (() => void) | null = null

onMounted(() => {
  timer = setInterval(() => {
    uptimeSec.value += 1
    if (mode.value === 'daemon' && uptimeSec.value % 3 === 0) {
      pushDaemonLog(windowClosed.value)
    }
  }, 1000)

  onSimClose = () => {
    mode.value = 'daemon'
    toggleWindow(true)
  }
  document.addEventListener('kona:sim-close-window', onSimClose)
})

onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
  if (closePulseTimer) clearTimeout(closePulseTimer)
  if (onSimClose) document.removeEventListener('kona:sim-close-window', onSimClose)
})
</script>

<template>
  <section id="hive" class="hive-band">
    <!-- Subtle architectural honeycomb coordinate flourish -->
    <svg class="hive-hex-art" viewBox="0 0 360 320" fill="none" aria-hidden="true">
      <path
        d="M60 20 L110 48 L110 104 L60 132 L10 104 L10 48 Z
           M160 20 L210 48 L210 104 L160 132 L110 104 L110 48 Z
           M260 20 L310 48 L310 104 L260 132 L210 104 L210 48 Z
           M110 104 L160 132 L160 188 L110 216 L60 188 L60 132 Z
           M210 104 L260 132 L260 188 L210 216 L160 188 L160 132 Z
           M160 188 L210 216 L210 272 L160 300 L110 272 L110 216 Z"
        stroke="currentColor"
        stroke-width="1"
      />
    </svg>

    <div class="hive-inner">
      <div class="hive-head">
        <div class="hive-head-copy">
          <h2>{{ content.title }}</h2>
          <p>{{ content.subtitle }}</p>
        </div>

        <BSegmentedControl
          v-model="modeModel"
          :options="modeOptions"
          :label="content.title"
          class="hive-seg"
        />
      </div>

      <Transition name="kw-view" mode="out-in">
      <!-- ================================================================
           MODE 0: 60FPS REMOTION-STYLE SPRING MOTION REEL
           ================================================================ -->
      <KonaMotionReel v-if="mode === 'reel'" key="reel" :lang="lang" />

      <!-- ================================================================
           MODE 1: PARALLEL WORKTREE CELLS
           ================================================================ -->
      <div v-else-if="mode === 'worktree'" key="worktree" class="hive-panel">
        <div class="hive-bar">
          <div class="hive-bar-l">
            <span class="pulse-dot" />
            <code>repo: kona @ 740ab9e</code>
            <span class="hive-sep">·</span>
            <span class="hive-stat tabular">
              {{ zh ? `${cells.length} 间独立 Worktree` : `${cells.length} isolated worktrees` }}
            </span>
            <BChip
              v-if="pendingApprovalCount > 0"
              :label="zh ? `${pendingApprovalCount} 项待审批` : `${pendingApprovalCount} approval`"
              tone="warning"
            />
            <BChip
              v-else
              :label="zh ? '审批已清空' : 'All approved'"
              tone="success"
            />
          </div>

          <div class="hive-bar-r">
            <BButton
              v-if="!extraSpawned"
              variant="secondary"
              size="sm"
              class="hive-sm-btn"
              @click="spawnExtraWorktree"
            >
              <Plus :size="13" />
              <span>{{ zh ? '派发新 Worktree' : 'Spawn worktree' }}</span>
            </BButton>
            <BButton
              variant="ghost"
              size="sm"
              icon-only
              :aria-label="zh ? '重置演练' : 'Reset'"
              @click="resetCells"
            >
              <RotateCcw :size="14" />
            </BButton>
          </div>
        </div>

        <div class="cells-grid">
          <article
            v-for="cell in cells"
            :key="cell.id"
            class="wt-cell"
            :class="`is-${cell.status}`"
          >
            <div class="wt-top">
              <span class="wt-branch">
                <GitBranch :size="12" />
                <code>{{ cell.branch }}</code>
              </span>
              <span class="wt-lock" :title="zh ? '独立目录写锁保护' : 'Isolated directory write-lock'">
                <Lock :size="11" />
              </span>
            </div>

            <div class="wt-agent">
              <BrandSvg :brand="cell.brand" :size="16" />
              <b>{{ cell.agent }}</b>
              <span class="wt-delta tabular">
                <i class="add">+{{ cell.added }}</i>
                <i class="del">-{{ cell.removed }}</i>
              </span>
            </div>

            <p class="wt-task">{{ cell.task }}</p>

            <div v-if="cell.status === 'approval'" class="wt-approval">
              <div class="wt-app-cmd">
                <ShieldAlert :size="13" />
                <code>{{ cell.approvalCmd }}</code>
              </div>
              <BButton
                variant="primary"
                size="sm"
                class="wt-app-btn"
                @click="approveCell(cell.id)"
              >
                <Check :size="13" />
                <span>{{ zh ? '在总览中允许一次' : 'Allow once' }}</span>
              </BButton>
            </div>

            <div v-else class="wt-foot">
              <BProgress
                :value="cell.progress"
                :max="100"
                :label="cell.branch"
                class="hive-prog"
              />
              <span class="wt-pct tabular">
                {{
                  cell.status === 'done'
                    ? (zh ? '可审 Diff' : 'Diff ready')
                    : `${cell.progress}%`
                }}
              </span>
            </div>
          </article>
        </div>
      </div>

      <!-- ================================================================
           MODE 2: CLOSE-WINDOW SURVIVAL INTERACTIVE TEST
           ================================================================ -->
      <div v-else-if="mode === 'daemon'" key="daemon" class="hive-panel daemon-split">
        <div class="daemon-left">
          <h3>
            {{
              windowClosed
                ? (zh ? '窗口已关闭，但后台活没停。' : 'Window closed. Nothing stopped.')
                : (zh ? '点一下红灯，试试把窗口关掉。' : 'Click the red dot and close the window.')
            }}
          </h3>
          <p>
            {{
              windowClosed
                ? (zh
                  ? '右侧的 Kona Daemon 仍在持续托管全部子进程与 PTY，每秒记录新输出。随时重新打开窗口，瞬间接回完整现场。'
                  : 'Kona Daemon keeps every child process and PTY running in the background. Reopen the window anytime to reattach without losing a single line.')
                : (zh
                  ? '桌面窗口只是连接到本地 Daemon 的轻量视图。关掉窗口释放内存与桌面空间，正在跑的 Claude Code、Codex 与终端进程毫发无损。'
                  : 'The desktop window is a thin client over the local daemon. Close it to clear your screen while Claude Code, Codex, and your PTYs keep running untouched.')
            }}
          </p>

          <div class="daemon-actions">
            <BButton
              variant="primary"
              size="md"
              class="hive-cta"
              @click="toggleWindow()"
            >
              <AppWindow v-if="windowClosed" :size="15" />
              <MonitorOff v-else :size="15" />
              <span>
                {{
                  windowClosed
                    ? (zh ? '重新打开窗口，接回现场' : 'Reopen window & reattach')
                    : (zh ? '模拟关闭窗口' : 'Simulate closing window')
                }}
              </span>
            </BButton>
          </div>

          <div class="daemon-metrics tabular">
            <div>
              <b>{{ formattedUptime }}</b>
              <span>{{ zh ? 'Daemon 连续运行' : 'Daemon uptime' }}</span>
            </div>
            <div>
              <b>3</b>
              <span>{{ zh ? '托管活跃进程' : 'Hosted processes' }}</span>
            </div>
            <div>
              <b>0</b>
              <span>{{ zh ? '中断次数' : 'Killed runs' }}</span>
            </div>
          </div>
        </div>

        <div class="daemon-stage" :data-closed="windowClosed">
          <!-- Open Window View -->
          <div class="mini-win">
            <div class="mw-bar">
              <button
                type="button"
                class="dot red"
                :aria-label="zh ? '关闭窗口' : 'Close window'"
                :title="zh ? '点我模拟关闭窗口' : 'Click to simulate closing window'"
                @click="toggleWindow(true)"
              />
              <span class="dot amber" />
              <span class="dot green" />
              <span class="mw-title">Kona — worktree/auth-race</span>
              <span class="mw-clock tabular">{{ formattedUptime }}</span>
            </div>

            <BScrollArea class="mw-logs" :label="zh ? '后台实时输出流' : 'Live daemon stream'">
              <div class="log-list">
                <div v-for="log in daemonLogs" :key="log.id" class="log-row">
                  <span class="log-t tabular">{{ log.time }}</span>
                  <span class="log-src">{{ log.source }}</span>
                  <span class="log-txt">{{ log.text }}</span>
                  <span v-if="log.whileClosed" class="log-bg">bg</span>
                </div>
              </div>
            </BScrollArea>
          </div>

          <!-- Closed Window -> Live Daemon Capsule -->
          <div class="daemon-capsule">
            <div class="cap-top">
              <div class="cap-icon">
                <img :src="withBase('kona-logo.png')" alt="" width="44" height="44" />
                <span class="cap-pulse" />
              </div>
              <div class="cap-copy">
                <strong>{{ zh ? '窗口已关闭 · Kona Daemon 持续托管中' : 'Window closed · Kona Daemon active' }}</strong>
                <code>
                  {{
                    zh
                      ? `3 个真实进程与 PTY 活跃中 · 后台已缓存 ${bgCapturedCount} 条新输出`
                      : `3 live processes & PTY · ${bgCapturedCount} new lines buffered`
                  }}
                </code>
              </div>
              <span class="eq" aria-hidden="true"><i /><i /><i /><i /></span>
            </div>

            <div class="cap-foot">
              <span class="cap-time tabular">
                <Terminal :size="13" />
                {{ zh ? `后台运行 ${formattedUptime}` : `Daemon live ${formattedUptime}` }}
              </span>
              <BButton variant="primary" size="sm" class="hive-sm-btn" @click="toggleWindow(false)">
                {{ zh ? '重新打开窗口' : 'Reopen window' }}
              </BButton>
            </div>
          </div>
        </div>
      </div>

      <!-- ================================================================
           MODE 3: CROSS-AGENT CONTEXT HANDOFF
           ================================================================ -->
      <div v-else key="handoff" class="hive-panel">
        <div class="handoff-rail">
          <button
            v-for="(st, idx) in handoffStages"
            :key="st.step"
            type="button"
            class="ho-step"
            :class="{ active: activeStage === idx, passed: idx < activeStage }"
            @click="activeStage = idx"
          >
            <span class="ho-num tabular">{{ st.step }}</span>
            <BrandSvg :brand="st.brand" :size="18" />
            <div class="ho-meta">
              <b>{{ st.agent }}</b>
              <span>{{ st.role }}</span>
            </div>
          </button>
        </div>

        <div class="ho-detail">
          <div class="ho-detail-main">
            <div class="ho-who">
              <BrandSvg :brand="handoffStages[activeStage]!.brand" :size="20" />
              <strong>{{ handoffStages[activeStage]!.agent }}</strong>
              <span>— {{ handoffStages[activeStage]!.role }}</span>
            </div>
            <p>{{ handoffStages[activeStage]!.summary }}</p>
            <div class="ho-files">
              <code v-for="f in handoffStages[activeStage]!.files" :key="f">{{ f }}</code>
            </div>
          </div>

          <div class="ho-detail-act">
            <BButton variant="primary" size="md" class="hive-cta" @click="advanceHandoff">
              <span>{{ handoffStages[activeStage]!.nextLabel }}</span>
              <ArrowRight :size="15" />
            </BButton>
          </div>
        </div>
      </div>
      </Transition>
    </div>
  </section>
</template>

<style scoped>
.hive-band {
  position: relative;
  overflow: hidden;
  background: var(--atelier-bg);
  color: var(--atelier-ink);
  border-block: 1px solid var(--atelier-line);
  padding: 120px 0;
  scroll-margin-top: 60px;
}

.hive-hex-art {
  position: absolute;
  right: -40px;
  top: -28px;
  width: 360px;
  height: 320px;
  color: var(--atelier-accent);
  opacity: 0.08;
  pointer-events: none;
}

.hive-inner {
  position: relative;
  z-index: 1;
  max-width: var(--wrap);
  margin: 0 auto;
  padding: 0 var(--gutter);
}

.hive-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 24px;
  flex-wrap: wrap;
  margin-bottom: 32px;
}

.hive-head-copy {
  max-width: 640px;
}

.hive-head h2 {
  margin: 0;
  font-size: clamp(32px, 4.4vw, 52px);
  line-height: 1.07;
  letter-spacing: -0.032em;
  font-weight: 700;
  color: var(--atelier-ink);
}

.hive-head p {
  margin: 12px 0 0;
  font-size: 16px;
  line-height: 1.62;
  color: var(--atelier-ink2);
}

.hive-panel {
  background: var(--atelier-bg2);
  border: 1px solid var(--atelier-line);
  border-radius: 18px;
  padding: 20px;
}

/* Mode 1: Worktree Cells */
.hive-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding-bottom: 16px;
  margin-bottom: 16px;
  border-bottom: 1px solid var(--atelier-line);
}

.hive-bar-l {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 13px;
  color: var(--atelier-ink2);
}

.hive-bar-l code {
  color: var(--atelier-ink);
  font-size: 12.5px;
}

.hive-bar-r {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.pulse-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #4ade80;
  box-shadow: 0 0 0 0 rgba(74, 222, 128, 0.5);
  animation: pulse 1.8s infinite;
}

@keyframes pulse {
  70% { box-shadow: 0 0 0 6px transparent; }
  100% { box-shadow: 0 0 0 0 transparent; }
}

.hive-sep {
  color: var(--atelier-ink3);
}

.hive-sm-btn {
  min-height: 32px;
  height: 32px;
  padding: 0 12px;
  border-radius: 8px;
  font-size: 12.5px;
}

.hive-cta {
  height: 40px;
  padding: 0 18px;
  border-radius: 10px;
  font-size: 14px;
  font-weight: 600;
}

.cells-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
  gap: 14px;
}

.wt-cell {
  min-width: 0;
  overflow: hidden;
  background: var(--atelier-card);
  border: 1px solid var(--atelier-line);
  border-radius: 14px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 11px;
  transition: border-color 180ms ease;
}

.wt-cell.is-approval {
  border-color: rgba(245, 166, 35, 0.45);
}

.wt-cell.is-done {
  border-color: rgba(74, 222, 128, 0.28);
}

.wt-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.wt-branch {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: var(--atelier-ink2);
  background: rgba(245, 240, 230, 0.05);
  border: 1px solid var(--atelier-line);
  padding: 3px 8px;
  border-radius: 6px;
  min-width: 0;
}

.wt-branch code {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wt-lock {
  color: var(--atelier-ink3);
  display: inline-flex;
}

.wt-agent {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
}

.wt-agent b {
  font-weight: 600;
  color: var(--atelier-ink);
}

.wt-delta {
  margin-left: auto;
  font-family: var(--font-mono);
  font-size: 12px;
  display: inline-flex;
  gap: 5px;
}

.wt-delta i {
  font-style: normal;
}

.wt-delta .add { color: #4ade80; }
.wt-delta .del { color: #f87171; }

.wt-task {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.55;
  color: var(--atelier-ink2);
  flex: 1;
}

.wt-approval {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-top: 10px;
  border-top: 1px dashed rgba(245, 166, 35, 0.35);
}

.wt-app-cmd {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--atelier-accent);
  font-size: 11.5px;
}

.wt-app-cmd svg {
  flex: none;
}

.wt-app-cmd code {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wt-app-btn {
  width: 100%;
  min-width: 0;
  min-height: 34px;
  height: 34px;
  padding: 0 10px;
  border-radius: 8px;
  font-size: 12.5px;
}

.wt-foot {
  display: flex;
  align-items: center;
  gap: 10px;
  padding-top: 6px;
}

.wt-pct {
  font-size: 12px;
  color: var(--atelier-ink2);
  white-space: nowrap;
}

.wt-cell.is-done .wt-pct {
  color: #4ade80;
}

/* Mode 2: Daemon Survival Split */
.daemon-split {
  display: grid;
  grid-template-columns: 0.9fr 1.1fr;
  gap: 28px;
  align-items: center;
  padding: 24px;
}

.daemon-left h3 {
  margin: 0;
  font-size: 22px;
  line-height: 1.25;
  letter-spacing: -0.02em;
  color: var(--atelier-ink);
}

.daemon-left p {
  margin: 12px 0 0;
  font-size: 14.5px;
  line-height: 1.65;
  color: var(--atelier-ink2);
}

.daemon-actions {
  margin-top: 20px;
}

.daemon-metrics {
  margin-top: 24px;
  padding-top: 18px;
  border-top: 1px solid var(--atelier-line);
  display: flex;
  gap: 28px;
  flex-wrap: wrap;
}

.daemon-metrics > div {
  display: flex;
  flex-direction: column;
}

.daemon-metrics b {
  font-size: 21px;
  line-height: 1.2;
  color: var(--atelier-ink);
}

.daemon-metrics span {
  font-size: 12px;
  color: var(--atelier-ink3);
}

.daemon-stage {
  display: grid;
  align-items: center;
}

.daemon-stage > * {
  grid-area: 1 / 1;
}

.mini-win {
  background: #14110e;
  border: 1px solid var(--atelier-line-strong);
  border-radius: 14px;
  overflow: hidden;
  transition: opacity 280ms var(--ease-spring), transform 360ms var(--ease-spring), filter 280ms ease;
}

.daemon-stage[data-closed='true'] .mini-win {
  opacity: 0;
  transform: translateY(24px) scale(0.88);
  filter: blur(4px);
  pointer-events: none;
}

.mw-bar {
  height: 36px;
  padding: 0 13px;
  display: flex;
  align-items: center;
  gap: 7px;
  background: #100e0c;
  border-bottom: 1px solid var(--atelier-line);
}

.dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  border: 0;
  padding: 0;
}

.dot.red {
  background: #ef6b5e;
  cursor: pointer;
  box-shadow: 0 0 0 2.5px rgba(239, 107, 94, 0.28);
  transition: transform 140ms ease;
}

.dot.red:hover { transform: scale(1.25); }
.dot.amber { background: #f4be4f; }
.dot.green { background: #62c554; }

.mw-title {
  margin-left: 6px;
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--atelier-ink3);
}

.mw-clock {
  margin-left: auto;
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: #4ade80;
}

.mw-logs {
  height: 210px;
}

.log-list {
  padding: 12px 14px;
  display: grid;
  gap: 8px;
}

.log-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.5;
}

.log-t {
  color: var(--atelier-ink3);
  flex: none;
}

.log-src {
  color: var(--atelier-accent);
  font-weight: 600;
  flex: none;
  min-width: 54px;
}

.log-txt {
  color: var(--atelier-ink);
  min-width: 0;
}

.log-bg {
  margin-left: auto;
  padding: 0 6px;
  border-radius: 4px;
  background: rgba(74, 222, 128, 0.16);
  color: #4ade80;
  font-size: 10.5px;
  flex: none;
}

.daemon-capsule {
  padding: 22px;
  border-radius: 14px;
  background: rgba(245, 240, 230, 0.04);
  border: 1px dashed rgba(245, 166, 35, 0.48);
  display: grid;
  gap: 18px;
  opacity: 0;
  transform: translateY(-12px) scale(0.95);
  pointer-events: none;
  transition: opacity 280ms var(--ease-spring), transform 360ms var(--ease-spring);
}

.daemon-stage[data-closed='true'] .daemon-capsule {
  opacity: 1;
  transform: none;
  pointer-events: auto;
}

.cap-top {
  display: flex;
  align-items: center;
  gap: 14px;
}

.cap-icon {
  position: relative;
  flex: none;
}

.cap-icon img {
  display: block;
  width: 44px;
  height: 44px;
  object-fit: contain;
}

.cap-pulse {
  position: absolute;
  right: -3px;
  bottom: -3px;
  width: 11px;
  height: 11px;
  border-radius: 50%;
  background: #4ade80;
  border: 2px solid var(--atelier-bg);
  animation: pulse 1.8s infinite;
}

.cap-copy {
  flex: 1;
  min-width: 0;
}

.cap-copy strong {
  display: block;
  font-size: 14.5px;
  color: var(--atelier-ink);
  margin-bottom: 3px;
}

.cap-copy code {
  font-size: 12px;
  color: #4ade80;
}

.eq {
  display: inline-flex;
  align-items: flex-end;
  gap: 3px;
  height: 14px;
  flex: none;
}

.eq i {
  display: block;
  width: 2.5px;
  border-radius: 2px;
  background: var(--atelier-accent);
  animation: eq 1.1s ease-in-out infinite;
}

.eq i:nth-child(1) { height: 6px; animation-delay: 0s; }
.eq i:nth-child(2) { height: 14px; animation-delay: 0.2s; }
.eq i:nth-child(3) { height: 9px; animation-delay: 0.35s; }
.eq i:nth-child(4) { height: 12px; animation-delay: 0.55s; }

@keyframes eq {
  0%, 100% { transform: scaleY(0.45); }
  50% { transform: scaleY(1); }
}

.cap-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding-top: 14px;
  border-top: 1px solid var(--atelier-line);
}

.cap-time {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-family: var(--font-mono);
  font-size: 12.5px;
  color: var(--atelier-accent);
}

/* Mode 3: Cross-Agent Handoff */
.handoff-rail {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 16px;
}

.ho-step {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 14px 16px;
  border-radius: 12px;
  border: 1px solid var(--atelier-line);
  background: var(--atelier-card);
  text-align: left;
  cursor: pointer;
  transition: border-color 180ms ease, background-color 180ms ease;
}

.ho-step.active {
  border-color: rgba(245, 166, 35, 0.58);
  background: rgba(245, 166, 35, 0.08);
}

.ho-step.passed {
  border-color: rgba(74, 222, 128, 0.28);
}

.ho-num {
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 600;
  color: var(--atelier-ink3);
}

.ho-step.active .ho-num {
  color: var(--atelier-accent);
}

.ho-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.ho-meta b {
  font-size: 14px;
  color: var(--atelier-ink);
}

.ho-meta span {
  font-size: 12px;
  color: var(--atelier-ink3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ho-detail {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  flex-wrap: wrap;
  padding: 20px;
  border-radius: 14px;
  background: var(--atelier-card);
  border: 1px solid var(--atelier-line);
}

.ho-detail-main {
  flex: 1 1 380px;
}

.ho-who {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}

.ho-who strong {
  font-size: 16px;
  color: var(--atelier-ink);
}

.ho-who span {
  font-size: 14px;
  color: var(--atelier-ink2);
}

.ho-detail-main p {
  margin: 0;
  font-size: 14.5px;
  line-height: 1.65;
  color: var(--atelier-ink2);
}

.ho-files {
  margin-top: 14px;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.ho-files code {
  font-size: 12px;
  padding: 4px 10px;
  border-radius: 7px;
  background: rgba(245, 240, 230, 0.06);
  border: 1px solid var(--atelier-line);
  color: var(--atelier-ink);
}

@media (max-width: 860px) {
  .hive-band { padding: 64px 0; }
  .daemon-split { grid-template-columns: 1fr; }
  .handoff-rail { grid-template-columns: 1fr; }
}
</style>
