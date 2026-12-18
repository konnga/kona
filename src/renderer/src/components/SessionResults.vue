<script setup lang="ts">
import { t, liveI18n, intlLocale } from '../i18n'
import { computed, onUnmounted, reactive, ref, shallowRef, watch } from 'vue'
import { ShieldCheck } from '@lucide/vue'
import { BButton, BDisclosureGroup, BSelectButton, BSpinner, BScrollArea } from '@buddy-ui/vue'
import type { ChatItem, Session, Snapshot } from '../../../shared/protocol'
import type { VerificationGateRun } from '../../../shared/platform-governance'
import { useAppToast } from '../toast'
import type { FileEntry } from '../../../shared/files'
import type { Task, TaskRun } from '../../../shared/tasks'
import type { RunEvidence, RunResults, RunResultTarget, TaskResultReceipt } from '../../../shared/run-results'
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
const files = ref<FileEntry[]>([]), error = ref(''), loading = ref(false), answerLoading = ref(false)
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
const artifacts = computed(() => (receipt.value?.files ?? report.value?.artifacts ?? []).slice(0, fileLimit.value))
const completed = computed(() => !!result.value && result.value.run.status !== 'running')
const failedEvidence = computed(() => result.value?.evidence.filter(item => item.exitCode !== null && item.exitCode !== 0 || item.state === 'failed').length ?? 0)
const states = liveI18n(() => ({ running: t('正在执行'), completed: t('本轮执行已结束'), cancelled: t('本轮已停止'), failed: t('本轮执行失败') }))
const changes = liveI18n(() => ({ added: t('新增'), modified: t('修改'), deleted: t('删除'), reported: t('文件记录') }))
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
  else { generation++; listGeneration++; loading.value = false; snapshotOpen.value = false }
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
  <BScrollArea class="session-results" :class="{ 'has-task': currentTask }" :label="t('执行结果')">
    <div class="result-context">
      <h2 class="result-heading">{{ report?.task?.title ?? session.title }}</h2>
      <div class="result-run-picker"><BSelectButton v-if="runs.length" v-model="selectedRun" :disabled="actionBusy" :label="t('执行记录')" :options="runs.map(run => ({ value: run.id, label: runLabel(run) }))" /><BButton v-if="hasEarlier" size="sm" variant="ghost" :disabled="historyLoading" @click="earlier">{{ t('更早的执行') }}</BButton><BButton size="sm" variant="ghost" :disabled="loading || actionBusy" @click="refresh">{{ t('刷新结果') }}</BButton></div>
      <p v-if="error" role="alert" class="inspection-error">{{ error }}</p>
      <BSpinner v-if="loading" :label="t('读取执行结果')" />
      <template v-else-if="result">
        <p class="result-run-state" :data-state="result.run.status" role="status">{{ states[result.run.status] }}<time v-if="result.run.endedAt">{{ new Date(result.run.endedAt).toLocaleString(intlLocale()) }}</time></p>
        <p v-if="report?.state === 'interrupted'" class="inspection-error">{{ t('后台曾中断，未取得执行结束版本。') }}</p>
        <p v-else-if="!report || report.state === 'unavailable'" class="muted">{{ t('此运行没有可用的文件采集记录。') }}</p>
        <p v-for="notice in report?.notices" :key="notice" class="muted">{{ notice }}</p>
        <section v-if="artifacts.length" class="result-artifacts" :aria-label="t('本轮文件')">
          <h3>{{ receipt ? receipt.state === 'accepted' ? t('已接受的任务结果') : t('待验收文件') : t('本轮文件') }}</h3>
          <div v-for="file in artifacts" :key="file.path" class="result-artifact-row">
            <BButton size="sm" variant="ghost" :disabled="!file.snapshot && !file.after && file.current !== 'changed'" @click="openArtifact(file.path, file.snapshot)">{{ file.path }}</BButton>
            <span>{{ changes[file.change] }}</span><span v-if="file.current === 'changed' || file.current === 'missing'" class="artifact-stale">{{ file.current === 'missing' ? t('当前已不存在') : t('当前版本已变化') }}</span>
          </div>
          <BButton v-if="(receipt?.files.length ?? report?.artifacts.length ?? 0) > artifacts.length" size="sm" variant="ghost" @click="fileLimit += 50">{{ t('显示更多文件') }}</BButton>
          <p class="result-scope">{{ receipt ? t('验收记录保留当时确认的文件版本。') : t('执行前后的目录变化和 Agent 文件记录，可能包含外部修改。') }}</p>
        </section>
        <p v-else-if="report?.state === 'captured' && report.before?.complete && report.after?.complete" class="muted">{{ t('本轮未发现文件变化。') }}</p>
        <BDisclosureGroup v-if="receipt && report?.artifacts.length" v-model:open="originalFilesOpen" variant="plain" :label="t('本轮原文件记录')"><BButton v-for="file in report.artifacts" :key="file.path" :disabled="!file.snapshot" variant="ghost" size="sm" @click="openOriginal(file.path)">{{ file.path }}</BButton></BDisclosureGroup>
        <p v-for="notice in receipt?.notices" :key="notice" class="muted">{{ notice }}</p>
        <div class="result-actions">
          <BButton size="sm" @click="emit('files')">{{ t('查看文件') }}</BButton>
          <BButton size="sm" variant="ghost" @click="emit('changes')">{{ t('查看改动') }}</BButton>
          <BButton size="sm" variant="ghost" :disabled="!available || runningGates" @click="runGates"><ShieldCheck aria-hidden="true" />{{ runningGates ? t('门禁检查中…') : t('运行质量门禁') }}</BButton>
          <span v-if="sessionTokensTotal" class="muted result-tokens-badge">{{ t('累计') }} {{ sessionTokensTotal.toLocaleString() }} tokens</span>
        </div>
        <section v-if="gateRuns.length" class="result-gates" :aria-label="t('质量门禁结果')">
          <div v-for="gate in gateRuns" :key="gate.gateId" class="result-gate-item" :data-passed="gate.passed || undefined">
            <div class="result-gate-head">
              <strong>{{ gate.name }}</strong>
              <span>{{ gate.passed ? t('通过 · {0}ms', { 0: gate.durationMs }) : t('失败（退出码 {0}）', { 0: gate.exitCode }) }}</span>
            </div>
            <pre v-if="!gate.passed && gate.output" class="result-gate-output">{{ gate.output.slice(0, 1200) }}</pre>
          </div>
        </section>
        <BDisclosureGroup v-if="report?.replies.length || report?.nativeTurnId" :open="answerOpen" variant="plain" :label="t('本轮回复')" @update:open="readAnswer">
          <BSpinner v-if="answerLoading" :label="t('读取本轮回复')" /><div v-else class="result-answer"><MarkdownMessage v-for="item in answers" :key="item.id" :text="item.text" /><p v-if="!answers.length" class="muted">{{ t('当前缓存和原生历史中没有匹配的正文。') }}</p></div>
        </BDisclosureGroup>
        <BDisclosureGroup v-if="result.evidence.length" v-model:open="evidenceOpen" variant="plain" class="result-evidence" :data-failed="failedEvidence || undefined" :label="failedEvidence ? t('执行依据 · {0} 项失败', { 0: failedEvidence }) : t('执行依据')">
          <div v-for="item in result.evidence" :key="item.key" class="run-evidence" :data-failed="item.exitCode !== null && item.exitCode !== 0 || item.state === 'failed' || undefined">
            <BDisclosureGroup :open="expanded.has(item.key)" variant="plain" :label="evidenceLabel(item)" @update:open="readEvidence(item, $event)">
              <p v-if="sourceErrors.get(item.key)" role="alert" class="inspection-error">{{ sourceErrors.get(item.key) }}</p>
              <template v-else-if="source.has(item.key)"><pre v-if="source.get(item.key)?.command">{{ source.get(item.key)?.command }}</pre><pre>{{ source.get(item.key)?.output }}</pre></template>
              <BSpinner v-else :label="t('读取原执行记录')" />
              <p v-if="source.get(item.key)?.truncated" class="muted">{{ t('原记录较长，当前显示开头部分。') }}</p>
            </BDisclosureGroup>
          </div>
          <p class="result-scope">{{ t('退出码和工具状态来自 Agent 协议；不等同于目标已验收。') }}</p>
        </BDisclosureGroup>
        <BDisclosureGroup v-model:open="filesOpen" variant="plain" :label="t('工作目录文件')"><BScrollArea class="result-files" :label="t('工作目录文件列表')"><BButton v-for="file in files" :key="file.path" variant="ghost" size="sm" @click="emit('files', file.path)">{{ file.name }}</BButton></BScrollArea></BDisclosureGroup>
        <section v-if="report?.task && (!currentTask || currentTask.goal !== report.task.goal)" class="result-run-goal"><h3>{{ t('执行时的目标') }}</h3><p>{{ report.task.goal }}</p></section>
        <BDisclosureGroup v-if="report?.task?.plan" v-model:open="runPlanOpen" variant="plain" :label="t('执行时的计划')"><p class="task-copy">{{ report.task.plan }}</p></BDisclosureGroup>
      </template>
      <p v-else-if="!runs.length" class="muted">{{ t('此会话尚无执行记录。') }}</p>
    </div>
    <div v-if="task" v-show="currentTask && result" class="result-task-details"><TaskDetails :task="task" :snapshot="snapshot" :available="available && completed" embedded result-mode @busy-change="actionBusy = $event"
      @open-session="emit('openSession', $event)" @continue-session="emit('continueSession', $event)" @execute="emit('execute', $event)" @review-files="emit('changes')"
      @plan-feedback="emit('planFeedback', $event)" @task-feedback="emit('taskFeedback', $event)" /></div>
    <RunArtifactPreview v-model:open="snapshotOpen" :session-id="session.id" :run-id="selectedRun" :path="snapshotPath" :recorded-at="receiptPreview ? receipt?.capturedAt ?? null : report?.after?.sampledAt ?? null" :task-id="receiptPreview ? receipt?.taskId ?? '' : ''" :receipt-id="receiptPreview ? receipt?.id ?? '' : ''" @current-file="emit('files', $event)" />
  </BScrollArea>
</template>
<style>
.session-results { height: 100%; }
.session-results > .au-scroll-area-viewport { scroll-padding-block: 16px 90px; }
.session-results > .au-scroll-area-viewport > .au-scroll-area-content { display: flex; flex-direction: column; }
.result-context { flex: none; min-width: 0; padding: 20px; }
.result-heading { margin: 0 0 16px; font-size: 18px; line-height: 1.4; overflow-wrap: anywhere; }
.result-context > p { margin: 12px 0; font-size: 12px; color: var(--au-text-secondary); overflow-wrap: anywhere; }
.result-context > .inspection-error { color: var(--au-danger); }
.result-context > .result-run-state { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; color: var(--au-text); }
.result-run-state time { color: var(--au-text-secondary); }
.result-context > .result-run-state[data-state='failed'] { color: var(--au-danger); }
.result-run-picker, .result-actions, .result-files > .au-scroll-area-viewport > .au-scroll-area-content { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.result-run-picker { margin-bottom: 12px; }
.result-run-picker .au-select-button { min-width: 0; max-width: 100%; }
.result-context .au-disclosure { margin-top: 8px; }
.result-files { max-height: 150px; }
.result-files button { max-width: 100%; overflow-wrap: anywhere; white-space: normal; }
.result-task-details, .result-task-details > .panel-frame-inline { display: contents; }
.result-task-details .panel-frame-content { flex: none; padding: 20px; border-top: 1px solid var(--au-line); }
.result-task-details .panel-frame-footer { position: sticky; bottom: 0; z-index: 1; margin-top: auto; background: var(--au-surface); }
.result-answer { padding: 6px 0 12px; font-size: 14px; }
.result-artifacts h3, .result-run-goal h3 { margin: 12px 0 8px; font-size: 13px; }
.result-artifact-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding-block: 4px; font-size: 12px; color: var(--au-text-secondary); border-bottom: 1px solid var(--au-line); }
.result-artifact-row > .au-button { flex: 1; }
.result-artifact-row .au-button { max-width: 100%; white-space: normal; overflow-wrap: anywhere; text-align: left; justify-content: flex-start; }
.artifact-stale { color: var(--au-warning); }
.result-scope { margin: 8px 0 12px; color: var(--au-text-secondary); font-size: 12px; line-height: 1.6; }
.run-evidence .au-disclosure-trigger { overflow-wrap: anywhere; }
.run-evidence pre { white-space: pre-wrap; overflow-wrap: anywhere; font-family: var(--au-font-mono); font-size: 12px; }
.run-evidence[data-failed] > .au-disclosure { color: var(--au-warning); }
.result-evidence[data-failed] > .au-disclosure-trigger { color: var(--au-danger); }
.result-run-goal p { white-space: pre-wrap; font-size: 13px; line-height: 1.7; }
@media (max-width: 767px) {
  .result-context, .result-task-details .panel-frame-content { padding: 16px; }
}
</style>
