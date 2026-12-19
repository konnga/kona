<script setup lang="ts">
import { t, liveI18n, intlLocale } from '../i18n'
import { computed, onUnmounted, reactive, ref, shallowRef, watch } from 'vue'
import { AlertCircle, CheckCircle2, CircleSlash, ClipboardCheck, Clock3, Coins, File, FileText, FolderOpen, GitCompare, Info, RefreshCw, ShieldCheck } from '@lucide/vue'
import { BButton, BContentUnavailable, BDisclosureGroup, BScrollArea, BSelectButton, BSkeleton } from '@buddy-ui/vue'
import type { ChatItem, Session, Snapshot } from '../../../shared/protocol'
import type { VerificationGateRun } from '../../../shared/platform-governance'
import { useAppToast } from '../toast'
import type { FileEntry } from '../../../shared/files'
import type { Task, TaskRun } from '../../../shared/tasks'
import type { RunArtifactChange, RunEvidence, RunResults, RunResultTarget, TaskResultReceipt } from '../../../shared/run-results'
import type { PlanFeedback } from '../plan-feedback'
import TaskDetails from './TaskDetails.vue'
import RunArtifactPreview from './RunArtifactPreview.vue'
import MarkdownMessage from './MarkdownMessage.vue'

const props = defineProps<{ open: boolean; session: Session; task: Task | null; snapshot: Snapshot; available: boolean; items: ChatItem[]; target?: RunResultTarget | null }>()
const emit = defineEmits<{
  files: [path?: string]; changes: []; openSession: [id: string]; continueSession: [id: string]; execute: [task: Task]
  planFeedback: [value: PlanFeedback]; taskFeedback: [value: { sessionId: string; text: string }]
}>()
const runs = ref<TaskRun[]>([]), selectedRun = ref(''), result = shallowRef<RunResults | null>(null)
const hasEarlier = ref(false), historyLoading = ref(false), runPlanOpen = ref(false), historyCursor = ref('')
const receipt = shallowRef<TaskResultReceipt | null>(null), receiptPreview = ref(false), actionBusy = ref(false)
const files = ref<FileEntry[]>([]), error = ref(''), loading = ref(false), refreshing = ref(false), answerLoading = ref(false)
const originalFilesOpen = ref(false)
const filesOpen = ref(false), answerOpen = ref(false), evidenceOpen = ref(false), fileLimit = ref(50)
const answers = ref<ChatItem[]>([]), snapshotPath = ref(''), snapshotOpen = ref(false)
const expanded = reactive(new Set<string>()), source = reactive(new Map<string, RunEvidence>()), sourceErrors = reactive(new Map<string, string>())
const toast = useAppToast()
const gateRuns = ref<VerificationGateRun[]>([])
const runningGates = ref(false)
const sessionTokensTotal = ref<number | null>(null)

async function loadGatesAndMetrics() {
  if (!window.desktop) return
  void window.desktop.platformGateRuns?.(props.session.id).then(list => { gateRuns.value = list }).catch(() => {})
  void window.desktop.sessionMetrics?.(props.session.id, false).then(m => { sessionTokensTotal.value = m.usage.tokens?.total ?? null }).catch(() => { sessionTokensTotal.value = null })
}

async function runGates() {
  if (!window.desktop?.platformRunGates || runningGates.value) return
  runningGates.value = true
  try {
    const runs = await window.desktop.platformRunGates(props.session.id)
    gateRuns.value = runs
    if (!runs.length) {
      toast.notify({ title: t('当前项目未配置质量门禁命令（可在设置 → 项目中配置）'), duration: 4000 })
    } else {
      const passed = runs.filter(r => r.passed).length
      toast.notify({ title: t('质量门禁完成：{0} / {1} 通过', { 0: passed, 1: runs.length }), tone: passed === runs.length ? 'success' : 'error', duration: 4000 })
    }
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('质量门禁运行失败。')
  } finally {
    runningGates.value = false
  }
}
const report = computed(() => result.value?.report)
const latest = computed(() => props.snapshot.latestRuns?.find(run => run.sessionId === props.session.id) ?? props.task?.latestRun)
const currentTask = computed(() => props.task?.currentSessionId === props.session.id && props.task.latestRun?.id === selectedRun.value ? props.task : null)
const totalArtifacts = computed(() => receipt.value?.files.length ?? report.value?.artifacts.length ?? 0)
const artifacts = computed(() => (receipt.value?.files ?? report.value?.artifacts ?? []).slice(0, fileLimit.value))
const completed = computed(() => !!result.value && result.value.run.status !== 'running')
const failedEvidence = computed(() => result.value?.evidence.filter(item => item.exitCode !== null && item.exitCode !== 0 || item.state === 'failed').length ?? 0)
const showSkeleton = computed(() => loading.value || (refreshing.value && !result.value && !runs.value.length))
const states = liveI18n(() => ({ running: t('正在执行'), completed: t('本轮执行已结束'), cancelled: t('本轮已停止'), failed: t('本轮执行失败') }))
const changes = liveI18n(() => ({ added: t('新增'), modified: t('修改'), deleted: t('删除'), reported: t('文件记录') }))
const statusTone = (status: TaskRun['status']) => status === 'completed' ? 'success' : status === 'running' ? 'accent' : status === 'failed' ? 'danger' : 'neutral'
const changeTone = (change: RunArtifactChange) => change === 'added' ? 'success' : change === 'modified' ? 'accent' : change === 'deleted' ? 'danger' : 'neutral'
const runLabel = (run: TaskRun) => {
  const text = new Date(run.startedAt).toLocaleString(intlLocale())
  return runs.value.filter(other => new Date(other.startedAt).toLocaleString(intlLocale()) === text).length > 1 ? `${text} · ${run.id.slice(0, 6)}` : text
}
const evidenceLabel = (item: RunEvidence) => `${item.command?.slice(0, 110) || (item.kind === 'command' ? t('执行命令') : item.kind === 'file' ? t('文件操作') : item.tool === 'tool' ? t('工具调用') : item.tool)} · ${item.exitCode !== null ? t('退出 ') + item.exitCode : { running: t('运行中'), completed: t('已完成'), failed: t('失败'), cancelled: t('已取消'), unknown: t('未确认结束') }[item.state]}`
let generation = 0, listGeneration = 0
function api() { if (!window.desktop) throw new Error(t('请在桌面应用中查看结果。')); return window.desktop }
async function load(runId: string) {
  const id = props.session.id, seq = ++generation
  if (result.value?.run.id !== runId) result.value = null
  receipt.value = null; answers.value = []; error.value = ''; loading.value = true; answerLoading.value = false
  source.clear(); sourceErrors.clear(); expanded.clear(); fileLimit.value = 50; answerOpen.value = false
  if (!runId) { loading.value = false; return }
  try {
    const value = await api().runResults(id, runId)
    if (seq === generation && props.session.id === id) {
      result.value = value
      const taskId = props.task?.id ?? value.report?.task?.id
      if (taskId) { const record = await api().taskResultReceipt(taskId, runId); if (seq === generation) receipt.value = record }
    }
  } catch (cause) { if (seq === generation) error.value = cause instanceof Error ? cause.message : t('结果读取失败。') }
  finally { if (seq === generation) loading.value = false }
}
async function refresh() {
  const id = props.session.id, seq = ++listGeneration
  refreshing.value = true
  try {
    const [history, listing] = await Promise.all([api().sessionRuns(id), api().listFiles(id, '', false)])
    if (seq !== listGeneration || id !== props.session.id || !props.open) return
    if (!runs.value.length) { hasEarlier.value = history.length === 50; historyCursor.value = history.at(-1)?.id ?? '' }
    runs.value = [...history, ...runs.value.filter(run => !history.some(latest => latest.id === run.id))]; files.value = listing.entries.filter(entry => entry.kind === 'file').slice(0, 12)
    let preferred = selectedRun.value
    if (!preferred) { try { preferred = localStorage.getItem('kona.resultRun.' + id) ?? '' } catch {} }
    if (preferred && !runs.value.some(run => run.id === preferred)) {
      try { const old = await api().runResults(id, preferred); if (seq !== listGeneration || id !== props.session.id) return; runs.value.push(old.run) } catch { preferred = '' }
    }
    const next = runs.value.some(run => run.id === preferred) ? preferred : history[0]?.id ?? ''
    if (next === selectedRun.value) await load(next)
    else selectedRun.value = next
  } catch (cause) { if (seq === listGeneration) error.value = cause instanceof Error ? cause.message : t('结果读取失败。') }
  finally { if (seq === listGeneration) refreshing.value = false }
}
async function earlier() {
  const id = props.session.id, last = historyCursor.value, seq = ++listGeneration
  if (!last || historyLoading.value) return
  historyLoading.value = true
  try { const page = await api().sessionRuns(id, last); if (seq === listGeneration && id === props.session.id) { runs.value.push(...page.filter(run => !runs.value.some(existing => existing.id === run.id))); hasEarlier.value = page.length === 50; historyCursor.value = page.at(-1)?.id ?? last } }
  catch (cause) { if (seq === listGeneration) error.value = cause instanceof Error ? cause.message : t('执行历史读取失败。') }
  finally { historyLoading.value = false }
}
watch(selectedRun, runId => {
  snapshotOpen.value = false; evidenceOpen.value = false
  if (runs.value.some(run => run.id === runId && run.sessionId === props.session.id)) { try { localStorage.setItem('kona.resultRun.' + props.session.id, runId) } catch {} }
  if (props.open) void load(runId)
})
watch(() => props.session.id, () => { selectedRun.value = ''; runs.value = []; result.value = null; filesOpen.value = false; snapshotOpen.value = false })
watch([() => props.open, () => props.session.id, () => latest.value?.id, () => latest.value?.status, () => props.task?.revision], ([open]) => {
  if (open) { void refresh(); void loadGatesAndMetrics() }
  else { generation++; listGeneration++; loading.value = false; refreshing.value = false; snapshotOpen.value = false }
}, { immediate: true })
watch(() => props.target, target => { if (target?.sessionId === props.session.id) selectedRun.value = target.runId }, { immediate: true })
async function readAnswer(open: boolean) {
  answerOpen.value = open
  if (!open || answers.value.length || !selectedRun.value) return
  const seq = generation, id = props.session.id, runId = selectedRun.value
  answerLoading.value = true
  try { const value = await api().runAnswer(id, runId); if (seq === generation) answers.value = value }
  catch (cause) { if (seq === generation) error.value = cause instanceof Error ? cause.message : t('原生回复读取失败。') }
  finally { if (seq === generation) answerLoading.value = false }
}
async function readEvidence(item: RunEvidence, open: boolean) {
  if (!open) { expanded.delete(item.key); return }
  expanded.add(item.key)
  if (source.has(item.key)) return
  const seq = generation, id = props.session.id, runId = selectedRun.value
  try { const value = await api().runEvidence(id, runId, item.key); if (seq === generation) source.set(item.key, value) }
  catch (cause) { if (seq === generation) sourceErrors.set(item.key, cause instanceof Error ? cause.message : t('原工具记录不可读取。')) }
}
function openOriginal(path: string) { receiptPreview.value = false; snapshotPath.value = path; snapshotOpen.value = true }
function openArtifact(path: string, snapshot: boolean) {
  if (snapshot || receipt.value?.files.some(file => file.path === path && file.after)) { receiptPreview.value = !!receipt.value; snapshotPath.value = path; snapshotOpen.value = true }
  else emit('files', path)
}
onUnmounted(() => { generation++; listGeneration++ })
</script>
<template>
  <BScrollArea class="session-results" :class="{ 'has-task': currentTask, 'is-empty': !showSkeleton && !result && !runs.length }" :label="t('执行结果')">
    <div class="result-context">
      <header class="result-header">
        <h2 class="result-heading">{{ report?.task?.title ?? session.title }}</h2>
        <div class="result-run-picker">
          <BSelectButton v-if="runs.length" v-model="selectedRun" :disabled="actionBusy" :label="t('执行记录')" :options="runs.map(run => ({ value: run.id, label: runLabel(run) }))" />
          <BButton v-if="hasEarlier" size="sm" variant="ghost" :disabled="historyLoading" @click="earlier">{{ t('更早的执行') }}</BButton>
          <BButton size="sm" variant="ghost" icon-only class="result-refresh-btn" :aria-label="t('刷新结果')" :title="t('刷新结果')" :disabled="loading || refreshing || actionBusy" @click="refresh">
            <RefreshCw aria-hidden="true" :class="{ 'is-spinning': loading || refreshing }" />
          </BButton>
        </div>
      </header>
      <div v-if="error" role="alert" class="result-banner" data-tone="danger">
        <AlertCircle aria-hidden="true" class="result-banner-icon" />
        <span>{{ error }}</span>
      </div>
      <div v-if="showSkeleton" class="result-skeleton" role="status" :aria-label="t('读取执行结果')">
        <div class="result-skeleton-summary">
          <BSkeleton shape="rectangle" class="result-skeleton-pill" :label="t('读取执行结果')" />
          <BSkeleton shape="text" :lines="1" class="result-skeleton-time" :label="t('读取执行结果')" />
          <div class="result-skeleton-actions">
            <BSkeleton shape="rectangle" class="result-skeleton-btn" :label="t('读取执行结果')" />
            <BSkeleton shape="rectangle" class="result-skeleton-btn" :label="t('读取执行结果')" />
          </div>
        </div>
        <div class="result-skeleton-card">
          <BSkeleton shape="text" :lines="1" class="result-skeleton-heading" :label="t('读取执行结果')" />
          <div v-for="width in ['62%', '48%', '74%']" :key="width" class="result-skeleton-row">
            <BSkeleton shape="rectangle" class="result-skeleton-icon" :label="t('读取执行结果')" />
            <BSkeleton shape="text" :lines="1" :style="{ width }" :label="t('读取执行结果')" />
            <BSkeleton shape="rectangle" class="result-skeleton-tag" :label="t('读取执行结果')" />
          </div>
        </div>
      </div>
      <template v-else-if="result">
        <div class="result-summary-bar">
          <div class="result-run-state" :data-state="result.run.status" role="status">
            <span class="sheet-pill result-status-pill" :data-tone="statusTone(result.run.status)">
              <RefreshCw v-if="result.run.status === 'running'" aria-hidden="true" class="result-status-icon is-spinning" />
              <CheckCircle2 v-else-if="result.run.status === 'completed'" aria-hidden="true" class="result-status-icon" />
              <CircleSlash v-else-if="result.run.status === 'cancelled'" aria-hidden="true" class="result-status-icon" />
              <AlertCircle v-else aria-hidden="true" class="result-status-icon" />
              {{ states[result.run.status] }}
            </span>
            <time v-if="result.run.endedAt" class="result-meta-item">
              <Clock3 aria-hidden="true" />
              {{ new Date(result.run.endedAt).toLocaleString(intlLocale()) }}
            </time>
            <span v-if="sessionTokensTotal" class="result-meta-item result-tokens-badge">
              <Coins aria-hidden="true" />
              {{ t('累计') }} {{ sessionTokensTotal.toLocaleString() }} tokens
            </span>
          </div>
          <div class="result-actions">
            <BButton size="sm" variant="secondary" @click="emit('files')"><FolderOpen aria-hidden="true" />{{ t('查看文件') }}</BButton>
            <BButton size="sm" variant="secondary" @click="emit('changes')"><GitCompare aria-hidden="true" />{{ t('查看改动') }}</BButton>
            <BButton size="sm" variant="ghost" :disabled="!available || runningGates" @click="runGates"><ShieldCheck aria-hidden="true" />{{ runningGates ? t('门禁检查中…') : t('运行质量门禁') }}</BButton>
          </div>
        </div>

        <div v-if="report?.state === 'interrupted'" class="result-banner" data-tone="danger">
          <AlertCircle aria-hidden="true" class="result-banner-icon" />
          <span>{{ t('后台曾中断，未取得执行结束版本。') }}</span>
        </div>
        <div v-else-if="!report || report.state === 'unavailable'" class="result-banner" data-tone="neutral">
          <Info aria-hidden="true" class="result-banner-icon" />
          <span>{{ t('此运行没有可用的文件采集记录。') }}</span>
        </div>
        <div v-for="notice in report?.notices" :key="`report-${notice}`" class="result-banner" data-tone="neutral">
          <Info aria-hidden="true" class="result-banner-icon" />
          <span>{{ notice }}</span>
        </div>
        <div v-for="notice in receipt?.notices" :key="`receipt-${notice}`" class="result-banner" data-tone="neutral">
          <Info aria-hidden="true" class="result-banner-icon" />
          <span>{{ notice }}</span>
        </div>

        <section v-if="gateRuns.length" class="result-gates" :aria-label="t('质量门禁结果')">
          <div v-for="gate in gateRuns" :key="gate.gateId" class="result-gate-item" :data-passed="gate.passed || undefined">
            <div class="result-gate-head">
              <span class="result-gate-title">
                <CheckCircle2 v-if="gate.passed" aria-hidden="true" class="result-gate-icon" />
                <AlertCircle v-else aria-hidden="true" class="result-gate-icon" />
                <strong>{{ gate.name }}</strong>
              </span>
              <span class="result-gate-meta">{{ gate.passed ? t('通过 · {0}ms', { 0: gate.durationMs }) : t('失败（退出码 {0}）', { 0: gate.exitCode }) }}</span>
            </div>
            <pre v-if="!gate.passed && gate.output" class="result-gate-output">{{ gate.output.slice(0, 1200) }}</pre>
          </div>
        </section>

        <section v-if="artifacts.length" class="result-artifacts result-card" :aria-label="t('本轮文件')">
          <header class="result-card-head">
            <h3>{{ receipt ? receipt.state === 'accepted' ? t('已接受的任务结果') : t('待验收文件') : t('本轮文件') }}</h3>
            <span class="result-card-count">{{ totalArtifacts }}</span>
          </header>
          <div class="result-artifact-list">
            <div v-for="file in artifacts" :key="file.path" class="result-artifact-row">
              <BButton size="sm" variant="ghost" class="result-artifact-link" :disabled="!file.snapshot && !file.after && file.current !== 'changed'" @click="openArtifact(file.path, file.snapshot)">
                <FileText aria-hidden="true" class="result-artifact-icon" />
                <span class="result-artifact-path">{{ file.path }}</span>
              </BButton>
              <div class="result-artifact-meta">
                <span v-if="file.current === 'changed' || file.current === 'missing'" class="sheet-pill" data-tone="warning">{{ file.current === 'missing' ? t('当前已不存在') : t('当前版本已变化') }}</span>
                <span class="sheet-pill result-change-pill" :data-tone="changeTone(file.change)">{{ changes[file.change] }}</span>
              </div>
            </div>
          </div>
          <footer class="result-card-footer">
            <p class="result-scope">{{ receipt ? t('验收记录保留当时确认的文件版本。') : t('执行前后的目录变化和 Agent 文件记录，可能包含外部修改。') }}</p>
            <BButton v-if="totalArtifacts > artifacts.length" size="sm" variant="ghost" @click="fileLimit += 50">{{ t('显示更多文件') }}</BButton>
          </footer>
        </section>
        <div v-else-if="report?.state === 'captured' && report.before?.complete && report.after?.complete" class="result-empty-files">
          <CheckCircle2 aria-hidden="true" />
          <span>{{ t('本轮未发现文件变化。') }}</span>
        </div>

        <section v-if="report?.task && (!currentTask || currentTask.goal !== report.task.goal)" class="result-run-goal result-card">
          <header class="result-card-head"><h3>{{ t('执行时的目标') }}</h3></header>
          <p class="result-goal-body">{{ report.task.goal }}</p>
        </section>

        <div class="result-disclosures">
          <BDisclosureGroup v-if="receipt && report?.artifacts.length" v-model:open="originalFilesOpen" :label="t('本轮原文件记录')">
            <div class="result-file-chips">
              <BButton v-for="file in report.artifacts" :key="file.path" :disabled="!file.snapshot" variant="ghost" size="sm" @click="openOriginal(file.path)">
                <FileText aria-hidden="true" />{{ file.path }}
              </BButton>
            </div>
          </BDisclosureGroup>

          <BDisclosureGroup v-if="report?.replies.length || report?.nativeTurnId" :open="answerOpen" :label="t('本轮回复')" @update:open="readAnswer">
            <BSkeleton v-if="answerLoading" shape="text" :lines="3" :label="t('读取本轮回复')" />
            <div v-else class="result-answer">
              <MarkdownMessage v-for="item in answers" :key="item.id" :text="item.text" />
              <p v-if="!answers.length" class="muted">{{ t('当前缓存和原生历史中没有匹配的正文。') }}</p>
            </div>
          </BDisclosureGroup>

          <BDisclosureGroup v-if="result.evidence.length" v-model:open="evidenceOpen" class="result-evidence" :data-failed="failedEvidence || undefined" :label="failedEvidence ? t('执行依据 · {0} 项失败', { 0: failedEvidence }) : t('执行依据')">
            <div class="result-evidence-list">
              <div v-for="item in result.evidence" :key="item.key" class="run-evidence" :data-failed="item.exitCode !== null && item.exitCode !== 0 || item.state === 'failed' || undefined">
                <BDisclosureGroup :open="expanded.has(item.key)" variant="plain" :label="evidenceLabel(item)" @update:open="readEvidence(item, $event)">
                  <p v-if="sourceErrors.get(item.key)" role="alert" class="inspection-error">{{ sourceErrors.get(item.key) }}</p>
                  <div v-else-if="source.has(item.key)" class="run-evidence-output">
                    <pre v-if="source.get(item.key)?.command" class="run-evidence-cmd">{{ source.get(item.key)?.command }}</pre>
                    <pre class="run-evidence-log">{{ source.get(item.key)?.output }}</pre>
                  </div>
                  <BSkeleton v-else shape="text" :lines="2" :label="t('读取原执行记录')" />
                  <p v-if="source.get(item.key)?.truncated" class="muted result-truncated">{{ t('原记录较长，当前显示开头部分。') }}</p>
                </BDisclosureGroup>
              </div>
            </div>
            <p class="result-scope">{{ t('退出码和工具状态来自 Agent 协议；不等同于目标已验收。') }}</p>
          </BDisclosureGroup>

          <BDisclosureGroup v-if="files.length" v-model:open="filesOpen" :label="t('工作目录文件')">
            <BScrollArea class="result-files" :label="t('工作目录文件列表')">
              <BButton v-for="file in files" :key="file.path" variant="ghost" size="sm" @click="emit('files', file.path)">
                <File aria-hidden="true" />{{ file.name }}
              </BButton>
            </BScrollArea>
          </BDisclosureGroup>

          <BDisclosureGroup v-if="report?.task?.plan" v-model:open="runPlanOpen" :label="t('执行时的计划')">
            <p class="task-copy">{{ report.task.plan }}</p>
          </BDisclosureGroup>
        </div>
      </template>
      <div v-else-if="!runs.length" class="result-empty-wrap">
        <BContentUnavailable class="result-empty" :title="t('此会话尚无执行记录。')">
          <template #icon><ClipboardCheck aria-hidden="true" /></template>
        </BContentUnavailable>
      </div>
    </div>
    <div v-if="task" v-show="currentTask && result" class="result-task-details"><TaskDetails :task="task" :snapshot="snapshot" :available="available && completed" embedded result-mode @busy-change="actionBusy = $event"
      @open-session="emit('openSession', $event)" @continue-session="emit('continueSession', $event)" @execute="emit('execute', $event)" @review-files="emit('changes')"
      @plan-feedback="emit('planFeedback', $event)" @task-feedback="emit('taskFeedback', $event)" /></div>
    <RunArtifactPreview v-model:open="snapshotOpen" :session-id="session.id" :run-id="selectedRun" :path="snapshotPath" :recorded-at="receiptPreview ? receipt?.capturedAt ?? null : report?.after?.sampledAt ?? null" :task-id="receiptPreview ? receipt?.taskId ?? '' : ''" :receipt-id="receiptPreview ? receipt?.id ?? '' : ''" @current-file="emit('files', $event)" />
  </BScrollArea>
</template>
<style>
.result-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 12px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--au-line);
}
.result-heading {
  flex: 1 1 180px;
  min-width: 0;
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  line-height: 1.4;
  letter-spacing: -0.01em;
  color: var(--au-text);
  overflow-wrap: anywhere;
}
.result-run-picker {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.result-run-picker .au-select-button { min-width: 0; max-width: 100%; }
.result-refresh-btn svg { width: 15px; height: 15px; }
.result-refresh-btn .is-spinning,
.result-status-icon.is-spinning { animation: result-spin 1s linear infinite; }
@keyframes result-spin { to { transform: rotate(360deg); } }

.result-summary-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 16px;
  padding: 10px 14px;
  border: 1px solid var(--au-line);
  border-radius: 12px;
  background: var(--au-surface-muted);
}
.result-run-state {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  min-width: 0;
}
.result-status-pill { gap: 5px; font-weight: 550; }
.result-status-icon { width: 13px; height: 13px; flex: none; }
.result-meta-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: var(--au-text-secondary);
  font-variant-numeric: tabular-nums;
}
.result-meta-item svg { width: 13px; height: 13px; flex: none; opacity: 0.78; }
.result-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.result-actions .au-button svg { width: 14px; height: 14px; }

.result-banner {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--au-line);
  background: var(--au-surface-muted);
  color: var(--au-text-secondary);
  font-size: 12.5px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.result-banner[data-tone='danger'] {
  border-color: color-mix(in srgb, var(--au-danger) 35%, var(--au-line));
  background: color-mix(in srgb, var(--au-danger) 7%, var(--au-surface));
  color: var(--au-danger);
}
.result-banner-icon { width: 15px; height: 15px; flex: none; margin-top: 2px; }

.result-card {
  border: 1px solid var(--au-line);
  border-radius: 12px;
  background: var(--au-surface);
  overflow: hidden;
}
.result-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 14px;
  background: var(--au-surface-muted);
  border-bottom: 1px solid var(--au-line);
}
.result-card-head h3 {
  margin: 0;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--au-text);
}
.result-card-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 18px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--au-surface);
  border: 1px solid var(--au-line);
  color: var(--au-text-secondary);
  font-size: 11px;
  font-weight: 550;
  font-variant-numeric: tabular-nums;
}
.result-artifact-list { display: flex; flex-direction: column; }
.result-artifact-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 10px;
  padding: 4px 12px 4px 6px;
  border-bottom: 1px solid var(--au-line);
  transition: background-color 0.12s ease;
}
.result-artifact-row:last-child { border-bottom: 0; }
.result-artifact-row:hover { background: var(--au-item-hover); }
.result-artifact-link {
  flex: 1 1 180px;
  min-width: 0;
  justify-content: flex-start;
  text-align: left;
  font-family: var(--au-font-mono);
  font-size: 12.5px;
}
.result-artifact-link:hover:not(:disabled) { background: transparent; }
.result-artifact-icon { width: 14px; height: 14px; flex: none; color: var(--au-text-secondary); }
.result-artifact-path { overflow-wrap: anywhere; white-space: normal; }
.result-artifact-meta {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  flex: none;
}
.result-change-pill { font-size: 11px; padding: 1px 8px; }
.result-card-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 14px;
  background: var(--au-surface-muted);
  border-top: 1px solid var(--au-line);
}
.result-card-footer .result-scope { margin: 0; }
.result-empty-files {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 11px 14px;
  border: 1px solid var(--au-line);
  border-radius: 12px;
  background: var(--au-surface-muted);
  color: var(--au-text-secondary);
  font-size: 12.5px;
}
.result-empty-files svg { width: 15px; height: 15px; flex: none; color: var(--au-success-text, var(--au-success)); }

.result-gates { display: grid; gap: 8px; }
.result-gate-item {
  display: grid;
  gap: 8px;
  padding: 10px 14px;
  border: 1px solid color-mix(in srgb, var(--au-danger) 36%, var(--au-line));
  border-radius: 12px;
  background: color-mix(in srgb, var(--au-danger) 6%, var(--au-surface));
}
.result-gate-item[data-passed] {
  border-color: color-mix(in srgb, var(--au-success) 36%, var(--au-line));
  background: color-mix(in srgb, var(--au-success) 7%, var(--au-surface));
}
.result-gate-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  font-size: 12.5px;
}
.result-gate-title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}
.result-gate-icon { width: 15px; height: 15px; flex: none; color: var(--au-danger); }
.result-gate-item[data-passed] .result-gate-icon { color: var(--au-success-text, var(--au-success)); }
.result-gate-meta {
  font-size: 12px;
  color: var(--au-text-secondary);
  font-variant-numeric: tabular-nums;
}
.result-gate-output {
  margin: 0;
  padding: 10px 12px;
  border: 1px solid var(--au-line);
  border-radius: 8px;
  background: var(--au-bg);
  font: 12px/1.55 var(--au-font-mono);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 200px;
  overflow-y: auto;
}

.result-goal-body {
  margin: 0;
  padding: 12px 14px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-size: 13px;
  line-height: 1.65;
  color: var(--au-text);
}

.result-disclosures {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.result-disclosures > .au-disclosure {
  border-radius: 12px;
  overflow: hidden;
}
.result-disclosures > .au-disclosure > .au-disclosure-trigger {
  min-height: 40px;
  padding: 9px 14px;
  border-radius: 0;
  font-size: 13px;
  font-weight: 550;
}
.result-disclosures > .au-disclosure > .au-disclosure-trigger:hover:not(:disabled) {
  background: var(--au-item-hover);
}
.result-disclosures > .au-disclosure > .au-disclosure-content {
  padding: 4px 14px 14px;
}
.result-evidence[data-failed] > .au-disclosure-trigger { color: var(--au-danger); }
.result-evidence-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.run-evidence {
  border: 1px solid var(--au-line);
  border-radius: 8px;
  background: var(--au-surface-muted);
  padding: 2px 10px;
}
.run-evidence[data-failed] {
  border-color: color-mix(in srgb, var(--au-danger) 35%, var(--au-line));
  background: color-mix(in srgb, var(--au-danger) 5%, var(--au-surface));
}
.run-evidence .au-disclosure-trigger {
  min-height: 32px;
  padding: 6px 0;
  font-size: 12px;
  font-weight: 500;
  font-family: var(--au-font-mono);
  overflow-wrap: anywhere;
}
.run-evidence[data-failed] > .au-disclosure > .au-disclosure-trigger { color: var(--au-danger); }
.run-evidence-output {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-bottom: 8px;
}
.run-evidence-cmd,
.run-evidence-log {
  margin: 0;
  padding: 8px 10px;
  border-radius: 6px;
  border: 1px solid var(--au-line);
  background: var(--au-bg);
  font: 12px/1.55 var(--au-font-mono);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.run-evidence-cmd { color: var(--au-text); font-weight: 500; }
.run-evidence-log { color: var(--au-text-secondary); max-height: 260px; overflow-y: auto; }
.result-truncated { margin: 4px 0 6px; font-size: 11.5px; }

.result-answer { padding: 4px 0 2px; font-size: 13.5px; }
.result-scope { margin: 10px 0 0; color: var(--au-text-secondary); font-size: 12px; line-height: 1.55; }

.result-file-chips,
.result-files > .au-scroll-area-viewport > .au-scroll-area-content {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}
.result-files { max-height: 160px; }
.result-file-chips .au-button,
.result-files .au-button {
  max-width: 100%;
  overflow-wrap: anywhere;
  white-space: normal;
  border: 1px solid var(--au-line);
  background: var(--au-surface-muted);
  font-size: 12px;
}
.result-file-chips .au-button svg,
.result-files .au-button svg { width: 13px; height: 13px; color: var(--au-text-secondary); flex: none; }

.result-skeleton { display: flex; flex-direction: column; gap: 14px; }
.result-skeleton-summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 14px;
  padding: 12px 14px;
  border: 1px solid var(--au-line);
  border-radius: 12px;
  background: var(--au-surface-muted);
}
.result-skeleton-pill { width: 96px; height: 22px; border-radius: 999px; }
.result-skeleton-time { width: 136px; }
.result-skeleton-actions { display: flex; gap: 6px; margin-left: auto; }
.result-skeleton-btn { width: 76px; height: 28px; border-radius: 8px; }
.result-skeleton-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px;
  border: 1px solid var(--au-line);
  border-radius: 12px;
  background: var(--au-surface);
}
.result-skeleton-heading { width: 112px; }
.result-skeleton-row { display: flex; align-items: center; gap: 10px; }
.result-skeleton-icon { width: 16px; height: 16px; border-radius: 4px; flex: none; }
.result-skeleton-tag { width: 44px; height: 18px; border-radius: 999px; margin-left: auto; flex: none; }

.result-task-details, .result-task-details > .panel-frame-inline { display: contents; }
.result-task-details .panel-frame-content {
  flex: none;
  width: 100%;
  max-width: 860px;
  margin-inline: auto;
  padding: 20px 24px;
  border-top: 1px solid var(--au-line);
  box-sizing: border-box;
}
.result-task-details .panel-frame-footer { position: sticky; bottom: 0; z-index: 1; margin-top: auto; background: var(--au-surface); }

@media (max-width: 767px) {
  .result-task-details .panel-frame-content { padding: 16px; }
  .result-skeleton-actions { margin-left: 0; }
}
</style>
