<script setup lang="ts">
import { t, liveI18n, intlLocale } from '../i18n'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { Check, GitCompare, Play, RefreshCw, ShieldCheck, Trophy } from '@lucide/vue'
import { BButton, BCheckbox, BScrollArea, BSelectButton, BSpinner, BTextArea, BTextField } from '@buddy-ui/vue'
import type { AgentId, Snapshot, WorkspaceChanges } from '../../../shared/protocol'
import type { CompareRun, VerificationGateRun } from '../../../shared/platform-governance'
import { agentCanStart } from '../../../shared/agent-setup'
import AgentIcon from './AgentIcon.vue'
import { useAppToast } from '../toast'

const props = defineProps<{ snapshot: Snapshot; available: boolean; prefill?: { projectId: string; title: string; prompt: string } | null }>()
const emit = defineEmits<{ openSession: [id: string]; changed: [] }>()
const toast = useAppToast()

const compares = ref<CompareRun[]>([])
const loading = ref(false)
const creating = ref(false)
const error = ref('')

const projectId = ref(props.snapshot.projects[0]?.id ?? '')
const title = ref('')
const prompt = ref('')
const selectedAgents = reactive<AgentId[]>([])
const archiveOthers = ref(true)

const candidateChanges = reactive<Record<string, WorkspaceChanges | null>>({})
const candidateGates = reactive<Record<string, VerificationGateRun[]>>({})
const runningGates = reactive<Record<string, boolean>>({})

const eligibleAgents = computed(() => props.snapshot.agents.filter(agent => agent.supported && agent.transport !== 'application'))
const readyAgents = computed(() => eligibleAgents.value.filter(agentCanStart))
const unavailableAgents = computed(() => eligibleAgents.value.filter(agent => !agentCanStart(agent)))
const showUnavailable = ref(false)

watch(() => props.snapshot.projects, projects => {
  if (!projectId.value && projects.length) projectId.value = projects[0]!.id
}, { immediate: true })

watch(() => props.prefill, next => {
  if (!next) return
  projectId.value = next.projectId
  title.value = next.title
  prompt.value = next.prompt
}, { immediate: true })

watch(readyAgents, list => {
  if (!selectedAgents.length && list.length >= 2) {
    selectedAgents.push(list[0]!.id, list[1]!.id)
  }
}, { immediate: true })

function toggleAgent(id: AgentId) {
  const idx = selectedAgents.indexOf(id)
  if (idx >= 0) selectedAgents.splice(idx, 1)
  else if (selectedAgents.length < 4) selectedAgents.push(id)
}

async function load() {
  if (!window.desktop?.platformCompares) return
  loading.value = true
  error.value = ''
  try {
    compares.value = await window.desktop.platformCompares()
    void hydrateCandidates(compares.value)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('无法加载对比列表。')
  } finally {
    loading.value = false
  }
}

async function hydrateCandidates(list: CompareRun[]) {
  if (!window.desktop) return
  for (const run of list.slice(0, 6)) {
    for (const c of run.candidates) {
      void window.desktop.changes(c.sessionId).then(res => { candidateChanges[c.sessionId] = res }).catch(() => { candidateChanges[c.sessionId] = null })
      void window.desktop.platformGateRuns(c.sessionId).then(res => { candidateGates[c.sessionId] = res }).catch(() => {})
    }
  }
}

async function startCompare() {
  if (!window.desktop?.platformCreateCompare || !projectId.value || !prompt.value.trim() || selectedAgents.length < 2) return
  creating.value = true
  error.value = ''
  try {
    const created = await window.desktop.platformCreateCompare({
      projectId: projectId.value,
      title: title.value.trim(),
      prompt: prompt.value.trim(),
      candidates: selectedAgents.map(agentId => ({ agentId })),
    })
    compares.value = [created, ...compares.value]
    title.value = ''
    prompt.value = ''
    emit('changed')
    toast.notify({ title: t('已启动 {0} 个 Agent 并行对比', { 0: created.candidates.length }), tone: 'success', duration: 4000 })
    void hydrateCandidates([created])
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('无法启动并行对比。')
  } finally {
    creating.value = false
  }
}

async function runGatesFor(sessionId: string) {
  if (!window.desktop?.platformRunGates || runningGates[sessionId]) return
  runningGates[sessionId] = true
  try {
    const runs = await window.desktop.platformRunGates(sessionId)
    candidateGates[sessionId] = runs
    if (!runs.length) toast.notify({ title: t('该项目尚未配置质量门禁命令（可在设置 → 项目中添加）'), duration: 4000 })
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('门禁执行失败。')
  } finally {
    runningGates[sessionId] = false
  }
}

async function pickWinner(compareId: string, sessionId: string) {
  if (!window.desktop?.platformPickCompareWinner) return
  error.value = ''
  try {
    const updated = await window.desktop.platformPickCompareWinner(compareId, sessionId, archiveOthers.value)
    compares.value = compares.value.map(item => item.id === updated.id ? updated : item)
    emit('changed')
    toast.notify({ title: t('已采纳胜出方案'), tone: 'success', duration: 3500 })
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('采纳失败。')
  }
}

function sessionOf(id: string) {
  return props.snapshot.sessions.find(s => s.id === id)
}

function projectName(id: string) {
  return props.snapshot.projects.find(p => p.id === id)?.name ?? id
}

const stateLabels: Record<string, string> = liveI18n(() => ({
  idle: t('已完成 / 就绪'),
  starting: t('启动中'),
  running: t('运行中'),
  awaiting: t('等待确认'),
  stopping: t('停止中'),
  error: t('失败'),
}))

onMounted(() => { void load() })
</script>

<template>
  <div class="compare-panel">
    <section class="compare-composer settings-card">
      <div class="compare-composer-head">
        <h3>{{ t('多 Agent 并行对比') }}</h3>
        <BButton size="sm" variant="ghost" :disabled="loading" @click="load"><RefreshCw aria-hidden="true" />{{ t('刷新') }}</BButton>
      </div>
      <div class="compare-form-grid">
        <div class="compare-field">
          <span class="compare-field-label">{{ t('目标项目') }}</span>
          <BSelectButton
            v-model="projectId"
            :label="t('目标项目')"
            :placeholder="t('选择项目')"
            :options="snapshot.projects.map(p => ({ value: p.id, label: p.name }))"
            :disabled="!available || creating"
          />
        </div>
        <BTextField v-model="title" :label="t('对比名称（可选）')" :placeholder="t('如：优化设置页布局')" :disabled="!available || creating" />
      </div>
      <BTextArea v-model="prompt" :label="t('共同任务目标')" :placeholder="t('描述需要多个 Agent 并行求解的同一任务…')" :rows="3" :disabled="!available || creating" />
      <div class="compare-agent-picker">
        <div class="compare-agent-head">
          <span class="compare-agent-picker-label">{{ t('选择 2–4 个 Agent（已选') }} {{ selectedAgents.length }}）</span>
          <button
            v-if="unavailableAgents.length"
            type="button"
            class="compare-unavailable-toggle"
            :aria-expanded="showUnavailable"
            @click="showUnavailable = !showUnavailable"
          >
            {{ showUnavailable ? t('收起未就绪') : t('未就绪 ({0})', { 0: unavailableAgents.length }) }}
          </button>
        </div>
        <div v-if="readyAgents.length" class="compare-agent-chips">
          <button
            v-for="agent in readyAgents"
            :key="agent.id"
            type="button"
            class="compare-agent-chip"
            :aria-pressed="selectedAgents.includes(agent.id)"
            :disabled="!selectedAgents.includes(agent.id) && selectedAgents.length >= 4"
            @click="toggleAgent(agent.id)"
          >
            <AgentIcon :agent="agent.id" />
            <span>{{ agent.name }}</span>
            <Check v-if="selectedAgents.includes(agent.id)" class="compare-chip-check" aria-hidden="true" />
          </button>
        </div>
        <p v-else class="muted compare-no-ready">{{ t('当前没有可用的 CLI Agent，请先在「设置 → Agent」中安装并配置。') }}</p>
        <div v-if="showUnavailable && unavailableAgents.length" class="compare-agent-chips compare-agent-chips-muted">
          <span v-for="agent in unavailableAgents" :key="agent.id" class="compare-agent-chip" data-disabled="true">
            <AgentIcon :agent="agent.id" />
            <span>{{ agent.name }}</span>
          </span>
        </div>
      </div>
      <div class="compare-composer-actions">
        <BCheckbox v-model="archiveOthers" :label="t('采纳胜出方案时自动归档其余候选会话')" />
        <BButton variant="primary" size="sm" :disabled="!available || creating || !projectId || !prompt.trim() || selectedAgents.length < 2" @click="startCompare">
          <BSpinner v-if="creating" size="sm" :label="t('正在启动')" />
          <Play v-else aria-hidden="true" />
          {{ t('启动并行对比') }}
        </BButton>
      </div>
    </section>

    <p v-if="error" role="alert" class="inspection-error">{{ error }}</p>

    <BScrollArea :label="t('对比记录')" class="compare-list-scroll">
      <div v-if="!loading && !compares.length" class="compare-empty settings-card">
        <GitCompare aria-hidden="true" />
        <strong>{{ t('暂无并行对比记录') }}</strong>
        <p class="muted">{{ t('在上方填写任务目标并选择至少 2 个 Agent 即可在独立副本中并行执行。') }}</p>
      </div>
      <div v-else class="compare-runs">
        <article v-for="run in compares" :key="run.id" class="compare-run-card settings-card">
          <header class="compare-run-header">
            <div>
              <strong><GitCompare aria-hidden="true" />{{ run.title }}</strong>
              <span class="muted">{{ projectName(run.projectId) }} · {{ new Date(run.createdAt).toLocaleString(intlLocale()) }}</span>
            </div>
            <span v-if="run.winnerSessionId" class="compare-winner-pill"><Trophy aria-hidden="true" />{{ t('已采纳胜出方案') }}</span>
          </header>
          <p class="compare-prompt">{{ run.prompt }}</p>
          <div class="compare-candidates">
            <div
              v-for="candidate in run.candidates"
              :key="candidate.sessionId"
              class="compare-candidate"
              :data-winner="run.winnerSessionId === candidate.sessionId || undefined"
            >
              <div class="compare-candidate-top">
                <strong>{{ candidate.label }}</strong>
                <span class="compare-candidate-state">{{ stateLabels[sessionOf(candidate.sessionId)?.state ?? 'idle'] ?? t('未知') }}</span>
              </div>
              <div class="compare-candidate-meta">
                <span v-if="candidateChanges[candidate.sessionId]">
                  {{ t('改动') }} {{ candidateChanges[candidate.sessionId]!.files.length }} {{ t('个文件') }}
                  <template v-if="candidateChanges[candidate.sessionId]!.totals">
                    (+{{ candidateChanges[candidate.sessionId]!.totals!.additions }} / -{{ candidateChanges[candidate.sessionId]!.totals!.deletions }})
                  </template>
                </span>
                <span v-else class="muted">{{ t('正在读取改动…') }}</span>
              </div>
              <div v-if="candidateGates[candidate.sessionId]?.length" class="compare-candidate-gates">
                <span
                  v-for="gate in candidateGates[candidate.sessionId]"
                  :key="gate.gateId"
                  class="gate-badge"
                  :data-passed="gate.passed || undefined"
                >
                  {{ gate.name }}：{{ gate.passed ? t('通过') : t('失败({0})', { 0: gate.exitCode }) }}
                </span>
              </div>
              <div class="compare-candidate-actions">
                <BButton size="sm" variant="ghost" @click="emit('openSession', candidate.sessionId)">{{ t('查看会话 / Diff') }}</BButton>
                <BButton size="sm" variant="ghost" :disabled="Boolean(runningGates[candidate.sessionId])" @click="runGatesFor(candidate.sessionId)">
                  <ShieldCheck aria-hidden="true" />{{ runningGates[candidate.sessionId] ? t('检查中…') : t('运行门禁') }}
                </BButton>
                <BButton
                  size="sm"
                  :variant="run.winnerSessionId === candidate.sessionId ? 'primary' : 'ghost'"
                  :disabled="!available || run.winnerSessionId === candidate.sessionId"
                  @click="pickWinner(run.id, candidate.sessionId)"
                >
                  <Trophy aria-hidden="true" />{{ run.winnerSessionId === candidate.sessionId ? t('已采纳') : t('采纳此方案') }}
                </BButton>
              </div>
            </div>
          </div>
        </article>
      </div>
    </BScrollArea>
  </div>
</template>

<style scoped>
.compare-panel { display: flex; flex-direction: column; gap: 16px; flex: 1; min-height: 0; }
.compare-composer { display: grid; gap: 12px; padding: 16px; }
.compare-composer-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.compare-composer-head h3 { margin: 0 0 4px; font-size: 15px; }
.compare-composer-head p { margin: 0; font-size: 12px; }
.compare-form-grid { display: grid; grid-template-columns: minmax(0, 220px) minmax(0, 1fr); align-items: end; gap: 10px; }
.compare-field { display: grid; gap: 6px; min-width: 0; }
.compare-field-label { font-size: 12px; font-weight: 500; color: var(--au-text-secondary); line-height: 1.4; }
.compare-field :deep(.au-select-button) { width: 100%; }
.compare-agent-picker { display: grid; gap: 8px; }
.compare-agent-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.compare-agent-picker-label { font-size: 12px; color: var(--au-text-secondary); }
.compare-unavailable-toggle {
  border: 0; padding: 2px 4px; background: transparent;
  color: var(--au-text-secondary); font: inherit; font-size: 12px; cursor: pointer;
}
.compare-unavailable-toggle:hover { color: var(--au-text); }
.compare-no-ready { margin: 0; font-size: 12px; }
.compare-agent-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.compare-agent-chips-muted { padding-top: 2px; }
.compare-agent-chip {
  display: inline-flex; align-items: center; gap: 6px;
  height: 30px; padding: 0 11px;
  border: 1px solid var(--au-line); border-radius: 999px;
  background: var(--au-bg); color: var(--au-text-secondary);
  font-size: 12px; cursor: pointer;
  transition: border-color .14s ease, background-color .14s ease, color .14s ease;
}
.compare-agent-chip[aria-pressed='true'] {
  border-color: var(--au-accent);
  background: var(--au-accent-subtle, var(--au-selection-surface));
  color: var(--au-text); font-weight: 600;
}
.compare-agent-chip:disabled, .compare-agent-chip[data-disabled] { opacity: 0.45; cursor: default; }
.compare-agent-chip :is(svg, img) { width: 14px; height: 14px; flex: none; }
.compare-chip-check { width: 12px; height: 12px; color: var(--au-accent); }
.compare-composer-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
.compare-list-scroll { flex: 1; min-height: 0; }
.compare-empty {
  display: grid; justify-items: center; gap: 6px;
  padding: 36px 20px; text-align: center;
}
.compare-empty svg { width: 22px; height: 22px; color: var(--au-text-tertiary); margin-bottom: 2px; }
.compare-empty strong { font-size: 14px; font-weight: 550; }
.compare-empty p { margin: 0; font-size: 12px; }
.compare-runs { display: grid; gap: 14px; }
.compare-run-card { display: grid; gap: 12px; padding: 16px; }
.compare-run-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.compare-run-header strong { display: inline-flex; align-items: center; gap: 6px; font-size: 14px; }
.compare-run-header span.muted { display: block; font-size: 12px; margin-top: 2px; }
.compare-winner-pill { display: inline-flex; align-items: center; gap: 5px; padding: 3px 9px; border-radius: 999px; background: color-mix(in srgb, var(--au-success) 14%, transparent); color: var(--au-success); font-size: 12px; font-weight: 500; }
.compare-winner-pill svg { width: 13px; height: 13px; }
.compare-prompt { margin: 0; font-size: 13px; color: var(--au-text-secondary); white-space: pre-wrap; max-height: 72px; overflow: hidden; }
.compare-candidates { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 10px; }
.compare-candidate { display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid var(--au-line); border-radius: 10px; background: var(--au-bg); }
.compare-candidate[data-winner] { border-color: var(--au-accent); background: var(--au-accent-subtle, var(--au-selection-surface)); }
.compare-candidate-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 13px; }
.compare-candidate-state { font-size: 12px; color: var(--au-text-secondary); }
.compare-candidate-meta { font-size: 12px; color: var(--au-text-secondary); }
.compare-candidate-gates { display: flex; flex-wrap: wrap; gap: 4px; }
.gate-badge { padding: 2px 7px; border-radius: 999px; font-size: 12px; background: color-mix(in srgb, var(--au-danger) 14%, transparent); color: var(--au-danger); }
.gate-badge[data-passed] { background: color-mix(in srgb, var(--au-success) 14%, transparent); color: var(--au-success); }
.compare-candidate-actions { display: flex; flex-wrap: wrap; gap: 4px; margin-top: auto; }
@media (max-width: 767px) { .compare-form-grid { grid-template-columns: minmax(0, 1fr); } }
</style>
