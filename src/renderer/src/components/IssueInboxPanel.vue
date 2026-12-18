<script setup lang="ts">
import { t } from '../i18n'
import { computed, onMounted, ref, watch } from 'vue'
import { ExternalLink, FileText, Inbox, MessageSquare, RefreshCw, Send } from '@lucide/vue'
import { BButton, BScrollArea, BSearchField, BSegmentedControl, BSelectButton, BTextArea, BTextField } from '@buddy-ui/vue'
import type { Snapshot } from '../../../shared/protocol'
import type { InboxIssue, InboxProvider } from '../../../shared/phase3'
import { agentCanStart } from '../../../shared/agent-setup'
import { useAppToast } from '../toast'

const props = defineProps<{ snapshot: Snapshot; available: boolean }>()
const emit = defineEmits<{ openTask: [id: string]; changed: [] }>()
const toast = useAppToast()

const provider = ref<InboxProvider>('github')
const projectId = ref(props.snapshot.projects[0]?.id ?? '')
const query = ref('')
const issues = ref<InboxIssue[]>([])
const note = ref('')
const loading = ref(false)
const linearConfigured = ref(false)
const linearKeyDraft = ref('')
const commentIssue = ref<InboxIssue | null>(null)
const commentText = ref('')
const commenting = ref(false)

watch(() => props.snapshot.projects, list => {
  if (!projectId.value && list.length) projectId.value = list[0]!.id
}, { immediate: true })

const filtered = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return issues.value
  return issues.value.filter(i =>
    `${i.number} ${i.title} ${i.body} ${i.labels.join(' ')} ${i.author}`.toLowerCase().includes(q),
  )
})

const noteInfo = computed(() => {
  const raw = note.value.trim()
  if (!raw) return null
  if (/spawn gh ENOENT/i.test(raw)) {
    return {
      title: t('未检测到 GitHub CLI (gh)'),
      detail: t('安装 gh 并执行 gh auth login 后即可同步当前仓库的 Issues。'),
    }
  }
  return { title: t('无法同步事项'), detail: raw }
})

async function refresh() {
  if (!projectId.value || !window.desktop?.inboxList) return
  loading.value = true
  note.value = ''
  try {
    if (provider.value === 'linear') {
      linearConfigured.value = (await window.desktop.inboxLinearStatus()).configured
    }
    const res = await window.desktop.inboxList(projectId.value, provider.value)
    issues.value = res.issues
    note.value = res.note
  } catch (cause) {
    note.value = cause instanceof Error ? cause.message : t('读取收件箱失败。')
    issues.value = []
  } finally {
    loading.value = false
  }
}

async function saveLinearKey() {
  if (!window.desktop?.inboxSaveLinearKey) return
  const res = await window.desktop.inboxSaveLinearKey(linearKeyDraft.value)
  linearConfigured.value = res.configured
  linearKeyDraft.value = ''
  toast.notify({ title: res.configured ? t('Linear API Key 已保存') : t('已清除 Linear API Key'), tone: 'success', duration: 2500 })
  await refresh()
}

async function promoteToTask(issue: InboxIssue) {
  if (!window.desktop?.createTask) return
  const agent = props.snapshot.agents.find(a => a.supported && agentCanStart(a))?.id ?? 'codex'
  try {
    const task = await window.desktop.createTask({
      projectId: issue.projectId,
      agentId: agent,
      title: `${issue.number} ${issue.title}`.slice(0, 180),
      goal: t('来源：{0}\n\n{1}', { 0: issue.url, 1: issue.body || issue.title }),
      plan: '',
      isolated: true,
      historyMode: 'local',
    })
    emit('changed')
    toast.notify({ title: t('已将 {0} 转为独立 Worktree 任务', { 0: issue.number }), tone: 'success', duration: 3500 })
    emit('openTask', task.id)
  } catch (cause) {
    note.value = cause instanceof Error ? cause.message : t('创建任务失败。')
  }
}

async function sendComment() {
  if (!commentIssue.value || !commentText.value.trim() || !window.desktop?.inboxCommentGitHub) return
  commenting.value = true
  try {
    const res = await window.desktop.inboxCommentGitHub(commentIssue.value.projectId, commentIssue.value.number, commentText.value)
    toast.notify({ title: res.ok ? t('已回写评论到 GitHub Issue') : t('回写失败'), description: res.message, tone: res.ok ? 'success' : 'error', duration: 4000 })
    if (res.ok) {
      commentIssue.value = null
      commentText.value = ''
    }
  } finally {
    commenting.value = false
  }
}

function openExternal(url: string) {
  void window.desktop?.openExternal(url)
}

watch([projectId, provider], () => { void refresh() })
onMounted(() => { void refresh() })
</script>

<template>
  <div class="inbox-panel">
    <div class="inbox-toolbar">
      <BSegmentedControl
        v-model="provider"
        :label="t('任务来源')"
        :options="[
          { value: 'github', label: 'GitHub Issues' },
          { value: 'linear', label: 'Linear' },
        ]"
      />
      <BSelectButton
        v-model="projectId"
        :label="t('所属项目')"
        :options="snapshot.projects.map(p => ({ value: p.id, label: p.name }))"
      />
      <BSearchField v-model="query" :label="t('搜索事项')" hidden-label :placeholder="t('按标题、编号或标签筛选…')" />
      <BButton size="sm" variant="ghost" :disabled="loading || !available" @click="refresh"><RefreshCw aria-hidden="true" />{{ t('刷新') }}</BButton>
    </div>

    <div v-if="provider === 'linear'" class="inbox-linear-bar settings-card">
      <BTextField v-model="linearKeyDraft" type="password" label="Linear Personal API Key" hidden-label :placeholder="linearConfigured ? t('已配置 Linear API Key（输入新密钥覆盖，留空保存可清除）') : t('输入 Linear Personal API Key (lin_api_...)')" />
      <BButton size="sm" :disabled="!available" @click="saveLinearKey">{{ t('保存密钥') }}</BButton>
    </div>

    <BScrollArea :label="t('事项列表')" class="inbox-scroll">
      <div v-if="noteInfo && !filtered.length" class="inbox-empty settings-card" role="status">
        <Inbox aria-hidden="true" />
        <strong>{{ noteInfo.title }}</strong>
        <p class="muted">{{ noteInfo.detail }}</p>
      </div>
      <div v-else-if="!loading && !filtered.length" class="inbox-empty settings-card">
        <Inbox aria-hidden="true" />
        <strong>{{ t('暂无匹配事项') }}</strong>
        <p class="muted">{{ t('切换项目或刷新列表以获取最新事项。') }}</p>
      </div>
      <div v-else-if="filtered.length" class="settings-card">
        <p v-if="note" class="muted inbox-note" role="status">{{ note }}</p>
        <div v-for="issue in filtered" :key="issue.id" class="inbox-row">
          <div class="inbox-row-top">
            <code class="inbox-num">{{ issue.number }}</code>
            <strong>{{ issue.title }}</strong>
            <span v-for="label in issue.labels.slice(0, 3)" :key="label" class="inbox-label">{{ label }}</span>
            <span class="muted inbox-meta">{{ issue.author }}</span>
          </div>
          <p v-if="issue.body" class="inbox-body">{{ issue.body.slice(0, 260) }}</p>
          <div class="inbox-actions">
            <BButton size="sm" variant="primary" :disabled="!available" @click="promoteToTask(issue)"><FileText aria-hidden="true" />{{ t('转为任务') }}</BButton>
            <BButton v-if="issue.provider === 'github'" size="sm" variant="ghost" :disabled="!available" @click="commentIssue = commentIssue?.id === issue.id ? null : issue"><MessageSquare aria-hidden="true" />{{ t('评论回写') }}</BButton>
            <BButton size="sm" variant="ghost" @click="openExternal(issue.url)"><ExternalLink aria-hidden="true" />{{ t('打开原链接') }}</BButton>
          </div>
          <form v-if="commentIssue?.id === issue.id" class="inbox-comment-form" @submit.prevent="sendComment">
            <BTextArea v-model="commentText" :label="t('评论内容')" :placeholder="t('输入要写回 GitHub Issue 的进展或说明…')" :rows="3" />
            <div class="inbox-comment-actions">
              <BButton size="sm" variant="primary" type="submit" :disabled="commenting || !commentText.trim()"><Send aria-hidden="true" />{{ t('发送评论') }}</BButton>
              <BButton size="sm" variant="ghost" type="button" @click="commentIssue = null">{{ t('取消') }}</BButton>
            </div>
          </form>
        </div>
      </div>
    </BScrollArea>
  </div>
</template>

<style scoped>
.inbox-panel { display: flex; flex-direction: column; gap: 12px; flex: 1; min-height: 0; }
.inbox-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.inbox-toolbar .au-search-field { flex: 1; min-width: 160px; }
.inbox-linear-bar { display: flex; align-items: center; gap: 8px; padding: 10px 12px; }
.inbox-linear-bar > :first-child { flex: 1; min-width: 0; }
.inbox-note { margin: 0; padding: 10px 14px; border-bottom: 1px solid var(--au-line); font-size: 12px; }
.inbox-empty {
  display: grid; justify-items: center; gap: 6px;
  padding: 40px 20px; text-align: center;
}
.inbox-empty svg { width: 22px; height: 22px; color: var(--au-text-tertiary); margin-bottom: 2px; }
.inbox-empty strong { font-size: 14px; font-weight: 550; }
.inbox-empty p { margin: 0; max-width: 440px; font-size: 12px; line-height: 1.5; }
.inbox-scroll { flex: 1; min-height: 0; }
.inbox-row { display: grid; gap: 6px; padding: 12px 14px; border-bottom: 1px solid var(--au-line); }
.inbox-row:last-child { border-bottom: 0; }
.inbox-row-top { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 13px; }
.inbox-num { padding: 1px 6px; border-radius: 5px; background: var(--au-surface-muted); font: 12px var(--au-font-mono); }
.inbox-label { padding: 1px 7px; border-radius: 999px; background: var(--au-accent-subtle, var(--au-surface-muted)); font-size: 12px; }
.inbox-meta { margin-left: auto; font-size: 12px; }
.inbox-body { margin: 0; font-size: 12px; color: var(--au-text-secondary); white-space: pre-wrap; overflow-wrap: anywhere; }
.inbox-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.inbox-comment-form { display: grid; gap: 8px; margin-top: 6px; }
.inbox-comment-actions { display: flex; justify-content: flex-end; gap: 6px; }
</style>
