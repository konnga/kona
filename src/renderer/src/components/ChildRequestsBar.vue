<script setup lang="ts">
import { t, liveI18n } from '../i18n'
import { computed, onUnmounted, reactive, ref, watch } from 'vue'
import { Bot, Check, CornerDownRight, ExternalLink, HelpCircle, Send, ShieldAlert, Square, X } from '@lucide/vue'
import { BButton, BTextField } from '@buddy-ui/vue'
import type { Session, Snapshot } from '../../../shared/protocol'
import type { ChildPendingApproval, OrchestrationWorker } from '../../../shared/orchestration'
import { useAppToast } from '../toast'

const props = defineProps<{
  session: Session
  snapshot: Snapshot
  available: boolean
  active: boolean
}>()
const emit = defineEmits<{ openSession: [id: string]; changed: [] }>()
const toast = useAppToast()

const workers = ref<OrchestrationWorker[]>([])
const approvals = ref<ChildPendingApproval[]>([])
const busy = reactive(new Set<string>())
const replyDrafts = reactive<Record<string, string>>({})
const redirectOpenId = ref<string | null>(null)
const redirectNote = ref('')

let pollTimer: ReturnType<typeof setInterval> | undefined

const openQuestions = computed(() =>
  workers.value.flatMap(worker =>
    worker.questions
      .filter(q => !q.answer)
      .map(question => ({ worker, question })),
  ),
)

const activeOrRecentWorkers = computed(() => {
  const running = workers.value.filter(w => !['completed', 'failed', 'cancelled'].includes(w.status))
  const recent = workers.value.filter(w => ['completed', 'failed', 'cancelled'].includes(w.status)).slice(0, 3)
  return [...running, ...recent]
})

const hasBarContent = computed(() =>
  approvals.value.length > 0 || openQuestions.value.length > 0 || activeOrRecentWorkers.value.length > 0,
)

async function refresh() {
  if (!window.desktop || !props.active || !props.session?.id) return
  try {
    const [nextWorkers, nextApprovals] = await Promise.all([
      window.desktop.orchestrationWorkers?.(props.session.id) ?? Promise.resolve([]),
      window.desktop.orchestrationChildApprovals?.(props.session.id) ?? Promise.resolve([]),
    ])
    workers.value = nextWorkers
    approvals.value = nextApprovals
  } catch {}
}

watch([() => props.session.id, () => props.active, () => props.snapshot.sessions], () => {
  clearInterval(pollTimer)
  if (props.active && props.session.id) {
    void refresh()
    pollTimer = setInterval(() => {
      if (!document.hidden && props.active) void refresh()
    }, 1800)
  }
}, { immediate: true })

onUnmounted(() => { clearInterval(pollTimer) })

async function answerChildApproval(item: ChildPendingApproval, allowed: boolean) {
  if (!window.desktop || busy.has(item.requestId)) return
  busy.add(item.requestId)
  try {
    await window.desktop.answer({ sessionId: item.childSessionId, requestId: item.requestId, allowed })
    toast.notify({ title: allowed ? t('已允许 {0} 的请求', { 0: item.childTitle }) : t('已拒绝 {0} 的请求', { 0: item.childTitle }), tone: allowed ? 'success' : 'info', duration: 2500 })
    await refresh()
    emit('changed')
  } catch (cause) {
    toast.notify({ title: cause instanceof Error ? cause.message : t('审批操作失败'), tone: 'error', duration: 4000 })
  } finally {
    busy.delete(item.requestId)
  }
}

async function replyQuestion(workerId: string, questionId: string, text: string) {
  const answer = text.trim()
  if (!answer || !window.desktop?.orchestrationReplyQuestion || busy.has(questionId)) return
  busy.add(questionId)
  try {
    await window.desktop.orchestrationReplyQuestion(workerId, questionId, answer, 'user')
    replyDrafts[questionId] = ''
    toast.notify({ title: t('已答复子 Agent 并恢复执行'), tone: 'success', duration: 2500 })
    await refresh()
    emit('changed')
  } catch (cause) {
    toast.notify({ title: cause instanceof Error ? cause.message : t('答复失败'), tone: 'error', duration: 4000 })
  } finally {
    busy.delete(questionId)
  }
}

async function forwardToParent(workerId: string, questionId: string) {
  if (!window.desktop?.orchestrationForwardQuestionToParent || busy.has(`fwd:${questionId}`)) return
  busy.add(`fwd:${questionId}`)
  try {
    await window.desktop.orchestrationForwardQuestionToParent(workerId, questionId)
    toast.notify({ title: t('已转交主会话 Agent 评估并作答'), duration: 3000 })
    emit('changed')
  } catch (cause) {
    toast.notify({ title: cause instanceof Error ? cause.message : t('转交失败'), tone: 'error', duration: 4000 })
  } finally {
    busy.delete(`fwd:${questionId}`)
  }
}

async function stopWorker(workerId: string) {
  if (!window.desktop?.orchestrationStopWorker || busy.has(workerId)) return
  busy.add(workerId)
  try {
    await window.desktop.orchestrationStopWorker(workerId)
    await refresh()
    emit('changed')
  } finally {
    busy.delete(workerId)
  }
}

async function submitRedirect(workerId: string) {
  const note = redirectNote.value.trim()
  if (!note || !window.desktop?.orchestrationRedirectWorker || busy.has(`redir:${workerId}`)) return
  busy.add(`redir:${workerId}`)
  try {
    await window.desktop.orchestrationRedirectWorker(workerId, note)
    redirectOpenId.value = null
    redirectNote.value = ''
    toast.notify({ title: t('已打断子 Agent 并发送纠偏说明'), tone: 'success', duration: 3000 })
    await refresh()
    emit('changed')
  } catch (cause) {
    toast.notify({ title: cause instanceof Error ? cause.message : t('纠偏失败'), tone: 'error', duration: 4000 })
  } finally {
    busy.delete(`redir:${workerId}`)
  }
}

const statusLabels: Record<OrchestrationWorker['status'], string> = liveI18n(() => ({
  queued: t('排队中'),
  running: t('运行中'),
  awaiting_caller: t('等待答复'),
  awaiting_approval: t('等待审批'),
  completed: t('已完成'),
  failed: t('失败'),
  cancelled: t('已停止'),
}))

defineExpose({ refresh })
</script>

<template>
  <div v-if="hasBarContent" class="child-requests-bar" :aria-label="t('子 Agent 协作与审批')">
    <!-- 1. Pending Child Tool Approvals (never auto-delegated, always human decision inline above parent composer) -->
    <div v-for="item in approvals" :key="`${item.childSessionId}:${item.requestId}`" class="child-card child-card-approval" role="region" :aria-label="t('子 Agent 审批：{0}', { 0: item.childTitle })">
      <div class="child-card-head">
        <span class="child-card-badge approval"><ShieldAlert aria-hidden="true" />{{ t('子 Agent 需审批') }}</span>
        <strong>{{ item.childTitle }}</strong>
        <span class="muted">{{ item.agentId }}</span>
        <BButton size="sm" variant="ghost" class="child-jump" @click="emit('openSession', item.childSessionId)">
          <ExternalLink aria-hidden="true" />{{ t('查看') }}
        </BButton>
      </div>
      <p class="child-card-body">{{ item.title }}<template v-if="item.target"> · <code>{{ item.target }}</code></template></p>
      <div class="child-card-actions">
        <template v-if="item.kind === 'approval'">
          <BButton size="sm" variant="primary" :disabled="!available || busy.has(item.requestId)" @click="answerChildApproval(item, true)"><Check aria-hidden="true" />{{ t('允许') }}</BButton>
          <BButton size="sm" variant="ghost" :disabled="!available || busy.has(item.requestId)" @click="answerChildApproval(item, false)"><X aria-hidden="true" />{{ t('拒绝') }}</BButton>
        </template>
        <BButton v-else size="sm" @click="emit('openSession', item.childSessionId)">{{ t('前往回答问题') }}</BButton>
      </div>
    </div>

    <!-- 2. Open Clarifying Questions from Workers (ask_caller) -->
    <div v-for="{ worker, question } in openQuestions" :key="question.id" class="child-card child-card-question">
      <div class="child-card-head">
        <span class="child-card-badge question"><HelpCircle aria-hidden="true" />{{ t('子 Agent 提问') }}</span>
        <strong>{{ worker.title }}</strong>
        <span class="muted">{{ worker.agentId }}</span>
        <BButton size="sm" variant="ghost" class="child-jump" :disabled="!available || busy.has(`fwd:${question.id}`)" @click="forwardToParent(worker.id, question.id)">
          <Bot aria-hidden="true" />{{ t('转交主 Agent 回答') }}
        </BButton>
      </div>
      <p class="child-card-body">{{ question.question }}</p>
      <div v-if="question.options.length" class="child-option-chips">
        <BButton v-for="opt in question.options" :key="opt" size="sm" variant="ghost" :disabled="!available || busy.has(question.id)" @click="replyQuestion(worker.id, question.id, opt)">{{ opt }}</BButton>
      </div>
      <form class="child-reply-form" @submit.prevent="replyQuestion(worker.id, question.id, replyDrafts[question.id] ?? '')">
        <BTextField
          :model-value="replyDrafts[question.id] ?? ''"
          :label="t('答复子 Agent')"
          hidden-label
          :placeholder="t('直接答复后自动恢复子 Agent 执行…')"
          :disabled="!available || busy.has(question.id)"
          @update:model-value="replyDrafts[question.id] = $event"
        />
        <BButton size="sm" type="submit" :disabled="!available || !(replyDrafts[question.id] ?? '').trim() || busy.has(question.id)"><Send aria-hidden="true" />{{ t('发送') }}</BButton>
      </form>
    </div>

    <!-- 3. Active & Recent Workers Strip -->
    <div v-if="activeOrRecentWorkers.length" class="child-workers-strip">
      <div v-for="worker in activeOrRecentWorkers" :key="worker.id" class="child-worker-chip" :data-status="worker.status">
        <div class="child-worker-row">
          <span class="child-worker-dot" />
          <button type="button" class="child-worker-name" @click="emit('openSession', worker.childSessionId)">
            <strong>{{ worker.title }}</strong>
            <span class="muted">{{ worker.agentId }} · {{ worker.mode === 'worktree' ? 'Worktree' : t('只读') }} · {{ statusLabels[worker.status] }}</span>
            <code v-if="worker.worktreeBranch">{{ worker.worktreeBranch }} ({{ worker.commitCount ?? 0 }} {{ t('提交)') }}</code>
          </button>
          <div class="child-worker-btns">
            <BButton
              v-if="worker.status === 'running' || worker.status === 'awaiting_approval'"
              size="sm"
              variant="ghost"
              @click="redirectOpenId = redirectOpenId === worker.id ? null : worker.id"
            >
              <CornerDownRight aria-hidden="true" />{{ t('纠偏') }}
            </BButton>
            <BButton
              v-if="worker.status === 'running' || worker.status === 'queued' || worker.status === 'awaiting_approval'"
              size="sm"
              variant="ghost"
              :disabled="busy.has(worker.id)"
              @click="stopWorker(worker.id)"
            >
              <Square aria-hidden="true" />{{ t('停止') }}
            </BButton>
          </div>
        </div>
        <form v-if="redirectOpenId === worker.id" class="child-reply-form" @submit.prevent="submitRedirect(worker.id)">
          <BTextField v-model="redirectNote" :label="t('打断并纠偏')" hidden-label :placeholder="t('输入纠偏指令（将打断当前步骤并在原子会话继续）…')" />
          <BButton size="sm" variant="primary" type="submit" :disabled="!redirectNote.trim()">{{ t('打断并发送') }}</BButton>
        </form>
      </div>
    </div>
  </div>
</template>

<style scoped>
.child-requests-bar { display: grid; gap: 8px; margin-bottom: 8px; }
.child-card {
  display: grid; gap: 8px; padding: 10px 12px;
  border: 1px solid var(--au-line); border-radius: 10px;
  background: var(--au-surface);
}
.child-card-approval {
  border-color: color-mix(in srgb, var(--au-warning) 45%, var(--au-line));
  background: color-mix(in srgb, var(--au-warning) 7%, var(--au-surface));
}
.child-card-question {
  border-color: var(--au-accent-border, var(--au-line));
  background: var(--au-accent-subtle, var(--au-surface));
}
.child-card-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 12px; }
.child-card-badge {
  display: inline-flex; align-items: center; gap: 4px;
  padding: 1px 7px; border-radius: 999px; font-size: 12px; font-weight: 600;
}
.child-card-badge svg { width: 12px; height: 12px; }
.child-card-badge.approval { background: color-mix(in srgb, var(--au-warning) 16%, transparent); color: var(--au-warning); }
.child-card-badge.question { background: color-mix(in srgb, var(--au-accent) 16%, transparent); color: var(--au-accent-text, var(--au-text)); }
.child-jump { margin-left: auto; }
.child-card-body { margin: 0; font-size: 13px; line-height: 1.5; overflow-wrap: anywhere; }
.child-card-body code { padding: 1px 5px; border-radius: 4px; background: var(--au-bg); font: 12px var(--au-font-mono); }
.child-card-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.child-option-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.child-reply-form { display: flex; align-items: center; gap: 6px; }
.child-reply-form > :first-child { flex: 1; min-width: 0; }

.child-workers-strip { display: grid; gap: 6px; }
.child-worker-chip {
  display: grid; gap: 6px; padding: 6px 10px;
  border: 1px solid var(--au-line); border-radius: 8px;
  background: var(--au-bg);
}
.child-worker-row { display: flex; align-items: center; gap: 8px; min-width: 0; }
.child-worker-dot { width: 7px; height: 7px; border-radius: 999px; flex: none; background: var(--au-text-tertiary); }
.child-worker-chip[data-status='running'] .child-worker-dot { background: var(--au-accent); }
.child-worker-chip[data-status='awaiting_approval'] .child-worker-dot,
.child-worker-chip[data-status='awaiting_caller'] .child-worker-dot { background: var(--au-warning); }
.child-worker-chip[data-status='completed'] .child-worker-dot { background: var(--au-success); }
.child-worker-chip[data-status='failed'] .child-worker-dot { background: var(--au-danger); }
.child-worker-name {
  display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px;
  flex: 1; min-width: 0; padding: 0; border: 0; background: transparent;
  color: var(--au-text); text-align: left; font-size: 12px; cursor: pointer;
}
.child-worker-name code { font: 12px var(--au-font-mono); color: var(--au-text-secondary); }
.child-worker-btns { display: flex; align-items: center; gap: 2px; flex: none; }
</style>
