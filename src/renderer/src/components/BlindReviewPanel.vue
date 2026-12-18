<script setup lang="ts">
import { t, liveI18n } from '../i18n'
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { Check, CheckCircle2, FileText, GitCompare, MessageSquare, Play, RefreshCw, RotateCw, Trash2 } from '@lucide/vue'
import { BButton, BCheckbox, BScrollArea, BSegmentedControl, BSelectButton, BSpinner, BTextArea, BTextField } from '@buddy-ui/vue'
import type { AgentId, Snapshot } from '../../../shared/protocol'
import type { BlindReviewMode, BlindReviewSession } from '../../../shared/orchestration'
import { agentCanStart } from '../../../shared/agent-setup'
import AgentIcon from './AgentIcon.vue'
import { useAppToast } from '../toast'

const props = defineProps<{ snapshot: Snapshot; available: boolean }>()
const emit = defineEmits<{
  openSession: [id: string]
  openTask: [id: string]
  sendToCompare: [payload: { projectId: string; title: string; prompt: string }]
  changed: []
}>()

const toast = useAppToast()
const sessions = ref<BlindReviewSession[]>([])
const loading = ref(false)
const creating = ref(false)
const error = ref('')

const mode = ref<BlindReviewMode>('roundtable')
const projectId = ref(props.snapshot.projects[0]?.id ?? '')
const title = ref('')
const topic = ref('')
const anonymous = ref(true)
const selectedAgents = reactive<AgentId[]>([])
const continueNotes = reactive<Record<string, string>>({})
const busyId = ref('')
let pollTimer: ReturnType<typeof setInterval> | undefined

const eligibleAgents = computed(() =>
  props.snapshot.agents.filter(a => a.supported && a.transport !== 'application'),
)
const readyAgents = computed(() => eligibleAgents.value.filter(agentCanStart))
const unavailableAgents = computed(() => eligibleAgents.value.filter(a => !agentCanStart(a)))
const showUnavailable = ref(false)

watch(() => props.snapshot.projects, list => {
  if (!projectId.value && list.length) projectId.value = list[0]!.id
}, { immediate: true })

watch(readyAgents, list => {
  if (!selectedAgents.length && list.length >= 2) {
    selectedAgents.push(list[0]!.id, list[1]!.id)
  }
}, { immediate: true })

function toggleAgent(id: AgentId) {
  const idx = selectedAgents.indexOf(id)
  if (idx >= 0) selectedAgents.splice(idx, 1)
  else if (selectedAgents.length < 5) selectedAgents.push(id)
}

async function load() {
  if (!window.desktop?.blindReviews) return
  loading.value = true
  try {
    sessions.value = await window.desktop.blindReviews()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('无法加载盲审讨论记录。')
  } finally {
    loading.value = false
  }
}

async function start() {
  if (!window.desktop?.blindReviewCreate || !projectId.value || !topic.value.trim() || selectedAgents.length < 2) return
  creating.value = true
  error.value = ''
  try {
    const members = selectedAgents.map((agentId, index) => ({
      agentId,
      role: mode.value === 'review'
        ? (index === 0 ? 'author' as const : 'reviewer' as const)
        : (index === 0 ? 'chair' as const : 'participant' as const),
    }))
    const created = await window.desktop.blindReviewCreate({
      projectId: projectId.value,
      title: title.value.trim(),
      topic: topic.value.trim(),
      mode: mode.value,
      anonymous: anonymous.value,
      members,
    })
    sessions.value = [created, ...sessions.value]
    title.value = ''
    topic.value = ''
    toast.notify({
      title: mode.value === 'review' ? t('已启动只读起草与盲审') : t('已启动多 Agent 盲答讨论'),
      tone: 'success',
      duration: 3500,
    })
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('启动讨论失败。')
  } finally {
    creating.value = false
  }
}

async function continueRound(item: BlindReviewSession) {
  if (!window.desktop?.blindReviewContinue || busyId.value) return
  busyId.value = item.id
  try {
    const updated = await window.desktop.blindReviewContinue(item.id, continueNotes[item.id] ?? '')
    continueNotes[item.id] = ''
    sessions.value = sessions.value.map(s => s.id === updated.id ? updated : s)
    toast.notify({ title: item.mode === 'review' ? t('已开始下一版修订与盲审') : t('已开启新一轮讨论'), duration: 3000 })
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('继续讨论失败。')
  } finally {
    busyId.value = ''
  }
}

async function removeReview(id: string) {
  if (!window.desktop?.blindReviewDelete) return
  await window.desktop.blindReviewDelete(id)
  sessions.value = sessions.value.filter(s => s.id !== id)
}

async function createTaskFromConclusion(item: BlindReviewSession) {
  if (!window.desktop?.createTask || !item.conclusion.trim()) return
  const agent = readyAgents.value[0]?.id ?? item.members[0]?.agentId ?? 'codex'
  try {
    const task = await window.desktop.createTask({
      projectId: item.projectId,
      agentId: agent,
      title: item.title,
      goal: item.topic,
      plan: item.conclusion,
      isolated: true,
      historyMode: 'local',
    })
    emit('changed')
    toast.notify({ title: t('已根据讨论结论创建任务'), tone: 'success', duration: 3500 })
    emit('openTask', task.id)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('创建任务失败。')
  }
}

function projectName(id: string) {
  return props.snapshot.projects.find(p => p.id === id)?.name ?? id
}

const stageLabels: Record<string, string> = liveI18n(() => ({
  blind: t('第 1 轮 · 独立盲答'),
  critique: t('交叉互评'),
  summary: t('主持人综合结论'),
  draft: t('方案初稿'),
  review: t('独立盲审'),
  revise: t('修订版本'),
}))

onMounted(() => {
  void load()
  pollTimer = setInterval(() => {
    if (!document.hidden && sessions.value.some(s => s.status === 'running')) void load()
  }, 2500)
})
onUnmounted(() => { clearInterval(pollTimer) })
</script>

<template>
  <div class="blind-review-panel">
    <section class="blind-composer settings-card">
      <div class="blind-composer-head">
        <h3>{{ t('盲答讨论与方案盲审') }}</h3>
        <BButton size="sm" variant="ghost" :disabled="loading" @click="load"><RefreshCw aria-hidden="true" />{{ t('刷新') }}</BButton>
      </div>

      <BSegmentedControl
        v-model="mode"
        :label="t('讨论模式')"
        :options="[
          { value: 'roundtable', label: t('盲答方案讨论（盲答 → 互评 → 总结）') },
          { value: 'review', label: t('起草与盲审（作者起草 → 独立盲审 → 修订）') },
        ]"
      />

      <div class="blind-form-grid">
        <div class="blind-field">
          <span class="blind-field-label">{{ t('关联项目') }}</span>
          <BSelectButton
            v-model="projectId"
            :label="t('关联项目')"
            :options="snapshot.projects.map(p => ({ value: p.id, label: p.name }))"
            :disabled="!available || creating"
          />
        </div>
        <BTextField v-model="title" :label="t('议题标题（可选）')" :placeholder="t('如：多租户缓存失效方案选型')" :disabled="!available || creating" />
      </div>

      <BTextArea
        v-model="topic"
        :label="mode === 'review' ? t('方案起草需求') : t('讨论议题')"
        :placeholder="mode === 'review' ? t('描述需要作者起草并由其他 Agent 盲审的设计或改动需求…') : t('输入需要多个 Agent 独立分析与辩论的技术议题…')"
        :rows="3"
        :disabled="!available || creating"
      />

      <div class="blind-member-picker">
        <div class="blind-member-head">
          <span class="muted">
            {{ t('参与 Agent（2–5 个，首位为') }}{{ mode === 'review' ? t('作者') : t('主持人') }}）
          </span>
          <button
            v-if="unavailableAgents.length"
            type="button"
            class="blind-unavailable-toggle"
            :aria-expanded="showUnavailable"
            @click="showUnavailable = !showUnavailable"
          >
            {{ showUnavailable ? t('收起未就绪') : t('未就绪 ({0})', { 0: unavailableAgents.length }) }}
          </button>
        </div>
        <div v-if="readyAgents.length" class="blind-agent-chips">
          <button
            v-for="agent in readyAgents"
            :key="agent.id"
            type="button"
            class="blind-agent-chip"
            :aria-pressed="selectedAgents.includes(agent.id)"
            :disabled="!selectedAgents.includes(agent.id) && selectedAgents.length >= 5"
            @click="toggleAgent(agent.id)"
          >
            <AgentIcon :agent="agent.id" />
            <span>{{ agent.name }}</span>
            <small v-if="selectedAgents[0] === agent.id">{{ mode === 'review' ? t('作者') : t('主持人') }}</small>
            <small v-else-if="selectedAgents.includes(agent.id)">{{ mode === 'review' ? t('评审') : t('成员') }}</small>
            <Check v-if="selectedAgents.includes(agent.id)" class="blind-chip-check" aria-hidden="true" />
          </button>
        </div>
        <p v-else class="muted blind-no-ready">{{ t('当前没有可用的 CLI Agent，请先在「设置 → Agent」中安装并配置。') }}</p>
        <div v-if="showUnavailable && unavailableAgents.length" class="blind-agent-chips blind-agent-chips-muted">
          <span v-for="agent in unavailableAgents" :key="agent.id" class="blind-agent-chip" data-disabled="true">
            <AgentIcon :agent="agent.id" />
            <span>{{ agent.name }}</span>
          </span>
        </div>
      </div>

      <div class="blind-composer-actions">
        <BCheckbox v-model="anonymous" :label="t('匿名互评（成员间以「成员 A / B / C」称呼，避免模型偏见）')" />
        <BButton variant="primary" size="sm" :disabled="!available || creating || !projectId || !topic.trim() || selectedAgents.length < 2" @click="start">
          <BSpinner v-if="creating" size="sm" :label="t('启动中')" />
          <Play v-else aria-hidden="true" />
          {{ mode === 'review' ? t('开始起草盲审') : t('开始盲答讨论') }}
        </BButton>
      </div>
    </section>

    <p v-if="error" role="alert" class="inspection-error">{{ error }}</p>

    <BScrollArea :label="t('盲审讨论列表')" class="blind-list-scroll">
      <div v-if="!loading && !sessions.length" class="blind-empty settings-card">
        <MessageSquare aria-hidden="true" />
        <strong>{{ t('暂无盲审讨论记录') }}</strong>
        <p class="muted">{{ t('在上方填写议题并选择至少 2 个 Agent 即可开始。') }}</p>
      </div>
      <div v-else class="blind-sessions">
        <article v-for="item in sessions" :key="item.id" class="blind-session-card settings-card">
          <header class="blind-session-head">
            <div>
              <strong><MessageSquare aria-hidden="true" />{{ item.title }}</strong>
              <span class="muted">
                {{ projectName(item.projectId) }} · {{ item.mode === 'review' ? t('起草盲审') : t('盲答讨论') }} {{ t('· 第') }} {{ item.round }} {{ t('轮') }}
                <template v-if="item.anonymous"> {{ t('· 匿名互评') }}</template>
              </span>
            </div>
            <div class="blind-session-status">
              <BSpinner v-if="item.status === 'running'" size="sm" :label="t('讨论进行中')" />
              <span class="blind-status-pill" :data-status="item.status">
                {{ item.status === 'running' ? t('进行中') : item.status === 'completed' ? t('已定稿') : item.status === 'paused' ? t('待修订 / 继续') : t('失败') }}
              </span>
              <BButton size="sm" variant="ghost" @click="removeReview(item.id)"><Trash2 aria-hidden="true" /></BButton>
            </div>
          </header>

          <p class="blind-topic">{{ item.topic }}</p>

          <div class="blind-posts">
            <div v-for="post in item.posts" :key="post.id" class="blind-post" :data-stage="post.stage">
              <div class="blind-post-meta">
                <span class="blind-stage-tag">{{ stageLabels[post.stage] ?? post.stage }}</span>
                <strong>{{ post.label }}</strong>
                <span v-if="item.anonymous" class="muted">({{ post.anonymousLabel }})</span>
                <span v-if="post.verdict" class="blind-verdict" :data-verdict="post.verdict">
                  <CheckCircle2 v-if="post.verdict === 'approve'" aria-hidden="true" />
                  {{ post.verdict === 'approve' ? t('结论：通过') : t('结论：需修改') }}
                </span>
              </div>
              <pre class="blind-post-content">{{ post.content }}</pre>
            </div>
          </div>

          <div v-if="item.status !== 'running'" class="blind-session-footer">
            <form class="blind-continue-form" @submit.prevent="continueRound(item)">
              <BTextField
                :model-value="continueNotes[item.id] ?? ''"
                :label="t('补充追问或修订要求')"
                hidden-label
                :placeholder="item.mode === 'review' ? t('可选补充修改意见，然后点击修订下一版…') : t('输入补充追问开启新一轮讨论…')"
                @update:model-value="continueNotes[item.id] = $event"
              />
              <BButton size="sm" variant="ghost" type="submit" :disabled="!available || busyId === item.id">
                <RotateCw aria-hidden="true" />{{ item.mode === 'review' ? t('修订下一版并盲审') : t('追加一轮讨论') }}
              </BButton>
            </form>
            <div v-if="item.conclusion" class="blind-conclusion-actions">
              <BButton size="sm" variant="primary" :disabled="!available" @click="createTaskFromConclusion(item)">
                <FileText aria-hidden="true" />{{ t('据此新建任务') }}
              </BButton>
              <BButton size="sm" variant="ghost" :disabled="!available" @click="emit('sendToCompare', { projectId: item.projectId, title: item.title, prompt: t('{0}\n\n已评审确认方案：\n{1}', { 0: item.topic, 1: item.conclusion }) })">
                <GitCompare aria-hidden="true" />{{ t('转入多 Agent 对比开发') }}
              </BButton>
            </div>
          </div>
        </article>
      </div>
    </BScrollArea>
  </div>
</template>

<style scoped>
.blind-review-panel { display: flex; flex-direction: column; gap: 16px; flex: 1; min-height: 0; }
.blind-composer { display: grid; gap: 12px; padding: 16px; }
.blind-composer-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.blind-composer-head h3 { margin: 0 0 4px; font-size: 15px; }
.blind-composer-head p { margin: 0; font-size: 12px; }
.blind-form-grid { display: grid; grid-template-columns: minmax(0, 220px) minmax(0, 1fr); align-items: end; gap: 10px; }
.blind-field { display: grid; gap: 6px; min-width: 0; }
.blind-field-label { font-size: 12px; font-weight: 500; color: var(--au-text-secondary); line-height: 1.4; }
.blind-field :deep(.au-select-button) { width: 100%; }
.blind-member-picker { display: grid; gap: 8px; font-size: 12px; }
.blind-member-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.blind-unavailable-toggle {
  border: 0; padding: 2px 4px; background: transparent;
  color: var(--au-text-secondary); font: inherit; font-size: 12px; cursor: pointer;
}
.blind-unavailable-toggle:hover { color: var(--au-text); }
.blind-no-ready { margin: 0; font-size: 12px; }
.blind-agent-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.blind-agent-chips-muted { padding-top: 2px; }
.blind-agent-chip {
  display: inline-flex; align-items: center; gap: 6px;
  height: 30px; padding: 0 11px;
  border: 1px solid var(--au-line); border-radius: 999px;
  background: var(--au-bg); color: var(--au-text-secondary);
  font-size: 12px; cursor: pointer;
  transition: border-color .14s ease, background-color .14s ease, color .14s ease;
}
.blind-agent-chip[aria-pressed='true'] {
  border-color: var(--au-accent);
  background: var(--au-accent-subtle, var(--au-selection-surface));
  color: var(--au-text); font-weight: 600;
}
.blind-agent-chip:disabled, .blind-agent-chip[data-disabled] { opacity: 0.45; cursor: default; }
.blind-agent-chip :is(svg, img) { width: 14px; height: 14px; flex: none; }
.blind-chip-check { width: 12px; height: 12px; color: var(--au-accent); }
.blind-agent-chip small { padding: 1px 6px; border-radius: 999px; background: var(--au-surface-muted); font-size: 12px; font-weight: 500; }
.blind-empty {
  display: grid; justify-items: center; gap: 6px;
  padding: 36px 20px; text-align: center;
}
.blind-empty svg { width: 22px; height: 22px; color: var(--au-text-tertiary); margin-bottom: 2px; }
.blind-empty strong { font-size: 14px; font-weight: 550; }
.blind-empty p { margin: 0; font-size: 12px; }
.blind-composer-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
.blind-list-scroll { flex: 1; min-height: 0; }
.blind-sessions { display: grid; gap: 14px; }
.blind-session-card { display: grid; gap: 12px; padding: 16px; }
.blind-session-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.blind-session-head strong { display: inline-flex; align-items: center; gap: 6px; font-size: 14px; }
.blind-session-head span.muted { display: block; font-size: 12px; margin-top: 2px; }
.blind-session-status { display: flex; align-items: center; gap: 6px; }
.blind-status-pill { padding: 2px 8px; border-radius: 999px; font-size: 12px; background: var(--au-surface-muted); }
.blind-status-pill[data-status='completed'] { background: color-mix(in srgb, var(--au-success) 14%, transparent); color: var(--au-success); }
.blind-status-pill[data-status='paused'] { background: color-mix(in srgb, var(--au-warning) 14%, transparent); color: var(--au-warning); }
.blind-status-pill[data-status='failed'] { background: color-mix(in srgb, var(--au-danger) 14%, transparent); color: var(--au-danger); }
.blind-topic { margin: 0; font-size: 13px; color: var(--au-text-secondary); white-space: pre-wrap; }
.blind-posts { display: grid; gap: 8px; }
.blind-post { display: grid; gap: 6px; padding: 10px 12px; border: 1px solid var(--au-line); border-radius: 8px; background: var(--au-bg); }
.blind-post[data-stage='summary'] { border-color: var(--au-accent-border, var(--au-line)); background: var(--au-accent-subtle, var(--au-bg)); }
.blind-post-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 12px; }
.blind-stage-tag { padding: 1px 7px; border-radius: 5px; background: var(--au-surface-muted); color: var(--au-text-secondary); font-size: 12px; }
.blind-verdict { display: inline-flex; align-items: center; gap: 4px; margin-left: auto; padding: 1px 8px; border-radius: 999px; font-size: 12px; background: color-mix(in srgb, var(--au-warning) 14%, transparent); color: var(--au-warning); }
.blind-verdict[data-verdict='approve'] { background: color-mix(in srgb, var(--au-success) 14%, transparent); color: var(--au-success); }
.blind-verdict svg { width: 12px; height: 12px; }
.blind-post-content { margin: 0; font: 12px/1.55 var(--au-font); white-space: pre-wrap; overflow-wrap: anywhere; max-height: 260px; overflow-y: auto; }
.blind-session-footer { display: grid; gap: 10px; border-top: 1px solid var(--au-line); padding-top: 10px; }
.blind-continue-form { display: flex; align-items: center; gap: 8px; }
.blind-continue-form > :first-child { flex: 1; min-width: 0; }
.blind-conclusion-actions { display: flex; flex-wrap: wrap; gap: 8px; }
@media (max-width: 767px) { .blind-form-grid { grid-template-columns: minmax(0, 1fr); } }
</style>
