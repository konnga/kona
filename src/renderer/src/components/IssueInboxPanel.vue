<script setup lang="ts">
import { t, intlLocale, liveI18n } from '../i18n'
import { computed, onMounted, ref, watch } from 'vue'
import {
  Archive,
  ArchiveRestore,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileText,
  Folder,
  Inbox,
  Lightbulb,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Trash2,
} from '@lucide/vue'
import { BButton, BScrollArea, BSearchField, BSegmentedControl, BSelectButton, BTextArea, BTextField } from '@buddy-ui/vue'
import type { Snapshot } from '../../../shared/protocol'
import type { InboxIssue, InboxProvider, LocalIdea, LocalIdeaStatus } from '../../../shared/phase3'
import { agentCanStart } from '../../../shared/agent-setup'
import { useAppToast } from '../toast'

type InboxSource = 'local' | InboxProvider
type IdeaStatusFilter = 'open' | 'all'

const props = defineProps<{ snapshot: Snapshot; available: boolean; refreshKey?: number }>()
const emit = defineEmits<{
  openTask: [id: string]
  promoteIdea: [idea: { id: string; title: string; body: string; projectId: string | null }]
  changed: []
}>()
const toast = useAppToast()

const source = ref<InboxSource>('local')
const sourceOptions = liveI18n(() => ([
  { value: 'local', label: t('本地想法') },
  { value: 'github', label: 'GitHub Issues' },
  { value: 'linear', label: 'Linear' },
]))

// External issues state (GitHub / Linear)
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

// Local ideas state
const ideas = ref<LocalIdea[]>([])
const ideasLoading = ref(false)
const ideaProjectFilter = ref('all')
const ideaStatusFilter = ref<IdeaStatusFilter>('open')
const draftTitle = ref('')
const draftBody = ref('')
const draftProjectId = ref('none')
const draftTags = ref('')
const draftExpanded = ref(false)
const draftSaving = ref(false)
const ideaError = ref('')

// Inline edit & delete confirm state
const editingId = ref<string | null>(null)
const editTitle = ref('')
const editBody = ref('')
const editProjectId = ref('none')
const editTags = ref('')
const editSaving = ref(false)
const confirmingDeleteId = ref<string | null>(null)

const projectNameById = computed(() => new Map(props.snapshot.projects.map(p => [p.id, p.name])))
const existingTaskIds = computed(() => new Set((props.snapshot.tasks ?? []).map(task => task.id)))

const ideaFilterProjectOptions = computed(() => [
  { value: 'all', label: t('所有项目') },
  { value: 'none', label: t('未归属项目') },
  ...props.snapshot.projects.map(p => ({ value: p.id, label: p.name })),
])
const ideaAssignProjectOptions = computed(() => [
  { value: 'none', label: t('暂不归属项目') },
  ...props.snapshot.projects.map(p => ({ value: p.id, label: p.name })),
])
const ideaStatusOptions = liveI18n(() => ([
  { value: 'open', label: t('待实现') },
  { value: 'all', label: t('全部') },
]))

watch(() => props.snapshot.projects, list => {
  if (!projectId.value && list.length) projectId.value = list[0]!.id
}, { immediate: true })

watch(ideaProjectFilter, value => {
  if (value !== 'all' && value !== 'none' && !draftExpanded.value) {
    draftProjectId.value = value
  } else if (value === 'none' && !draftExpanded.value) {
    draftProjectId.value = 'none'
  }
})

const filteredIssues = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return issues.value
  return issues.value.filter(i =>
    `${i.number} ${i.title} ${i.body} ${i.labels.join(' ')} ${i.author}`.toLowerCase().includes(q),
  )
})

const filteredIdeas = computed(() => {
  const q = query.value.trim().toLowerCase()
  return ideas.value.filter(idea => {
    if (ideaStatusFilter.value === 'open' && idea.status !== 'open') return false
    if (ideaProjectFilter.value === 'none' && idea.projectId !== null) return false
    if (ideaProjectFilter.value !== 'all' && ideaProjectFilter.value !== 'none' && idea.projectId !== ideaProjectFilter.value) return false
    if (!q) return true
    const projectName = idea.projectId ? projectNameById.value.get(idea.projectId) ?? '' : ''
    return `${idea.title} ${idea.body} ${idea.tags.join(' ')} ${projectName}`.toLowerCase().includes(q)
  })
})

const openIdeaCount = computed(() => ideas.value.filter(i => i.status === 'open').length)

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

function parseTags(raw: string): string[] {
  return [...new Set(raw.split(/[,，、\s]+/).map(item => item.trim()).filter(Boolean))].slice(0, 12)
}

function formatIdeaTime(timestamp: number): string {
  try {
    const now = Date.now()
    const diffMin = Math.floor((now - timestamp) / 60000)
    if (diffMin < 1) return t('刚刚')
    if (diffMin < 60) return t('{0} 分钟前', { 0: diffMin })
    const diffHour = Math.floor(diffMin / 60)
    if (diffHour < 24) return t('{0} 小时前', { 0: diffHour })
    return new Intl.DateTimeFormat(intlLocale(), { month: 'short', day: 'numeric' }).format(new Date(timestamp))
  } catch {
    return ''
  }
}

function cleanError(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : fallback
}

async function refreshIdeas() {
  if (!window.desktop?.inboxIdeasList) return
  ideasLoading.value = true
  ideaError.value = ''
  try {
    ideas.value = await window.desktop.inboxIdeasList()
  } catch (cause) {
    ideaError.value = cleanError(cause, t('读取本地想法失败。'))
  } finally {
    ideasLoading.value = false
  }
}

async function refreshExternal() {
  if (source.value === 'local') return
  if (!projectId.value || !window.desktop?.inboxList) return
  loading.value = true
  note.value = ''
  try {
    if (source.value === 'linear') {
      linearConfigured.value = (await window.desktop.inboxLinearStatus()).configured
    }
    const res = await window.desktop.inboxList(projectId.value, source.value)
    issues.value = res.issues
    note.value = res.note
  } catch (cause) {
    note.value = cleanError(cause, t('读取收件箱失败。'))
    issues.value = []
  } finally {
    loading.value = false
  }
}

async function refresh() {
  if (source.value === 'local') await refreshIdeas()
  else await refreshExternal()
}

async function saveDraft() {
  const title = draftTitle.value.trim()
  if (!title || draftSaving.value || !props.available || !window.desktop?.inboxIdeaSave) return
  draftSaving.value = true
  ideaError.value = ''
  try {
    const resolvedProjectId = draftExpanded.value
      ? (draftProjectId.value === 'none' ? null : draftProjectId.value)
      : (ideaProjectFilter.value !== 'all' && ideaProjectFilter.value !== 'none' ? ideaProjectFilter.value : null)
    const saved = await window.desktop.inboxIdeaSave({
      title,
      body: draftBody.value.trim(),
      projectId: resolvedProjectId,
      tags: parseTags(draftTags.value),
    })
    ideas.value = [saved, ...ideas.value.filter(i => i.id !== saved.id)]
    draftTitle.value = ''
    draftBody.value = ''
    draftTags.value = ''
    draftExpanded.value = false
    if (ideaStatusFilter.value !== 'open' && ideaStatusFilter.value !== 'all') ideaStatusFilter.value = 'open'
  } catch (cause) {
    ideaError.value = cleanError(cause, t('保存本地想法失败。'))
  } finally {
    draftSaving.value = false
  }
}

function onDraftTitleKeydown(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    void saveDraft()
  }
}

function onDraftBodyKeydown(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return
  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
    event.preventDefault()
    void saveDraft()
  }
}

function beginEdit(idea: LocalIdea) {
  confirmingDeleteId.value = null
  editingId.value = idea.id
  editTitle.value = idea.title
  editBody.value = idea.body
  editProjectId.value = idea.projectId && projectNameById.value.has(idea.projectId) ? idea.projectId : 'none'
  editTags.value = idea.tags.join(', ')
}

function cancelEdit() {
  editingId.value = null
  editTitle.value = ''
  editBody.value = ''
  editTags.value = ''
}

async function saveEdit() {
  const id = editingId.value
  const title = editTitle.value.trim()
  if (!id || !title || editSaving.value || !window.desktop?.inboxIdeaSave) return
  editSaving.value = true
  ideaError.value = ''
  try {
    const updated = await window.desktop.inboxIdeaSave({
      id,
      title,
      body: editBody.value.trim(),
      projectId: editProjectId.value === 'none' ? null : editProjectId.value,
      tags: parseTags(editTags.value),
    })
    ideas.value = [updated, ...ideas.value.filter(item => item.id !== updated.id)]
    cancelEdit()
  } catch (cause) {
    ideaError.value = cleanError(cause, t('更新本地想法失败。'))
  } finally {
    editSaving.value = false
  }
}

async function setStatus(idea: LocalIdea, status: LocalIdeaStatus) {
  if (!window.desktop?.inboxIdeaStatus) return
  confirmingDeleteId.value = null
  ideaError.value = ''
  try {
    const updated = await window.desktop.inboxIdeaStatus(idea.id, status)
    ideas.value = ideas.value.map(item => item.id === updated.id ? updated : item)
  } catch (cause) {
    ideaError.value = cleanError(cause, t('更新状态失败。'))
  }
}

async function deleteIdea(id: string) {
  if (!window.desktop?.inboxIdeaDelete) return
  ideaError.value = ''
  try {
    await window.desktop.inboxIdeaDelete(id)
    ideas.value = ideas.value.filter(item => item.id !== id)
    confirmingDeleteId.value = null
    if (editingId.value === id) cancelEdit()
  } catch (cause) {
    ideaError.value = cleanError(cause, t('删除本地想法失败。'))
  }
}

function promoteIdea(idea: LocalIdea) {
  if (!props.snapshot.projects.length) {
    ideaError.value = t('请先添加一个项目，再将想法转为任务。')
    return
  }
  emit('promoteIdea', {
    id: idea.id,
    title: idea.title,
    body: idea.body,
    projectId: idea.projectId && projectNameById.value.has(idea.projectId) ? idea.projectId : null,
  })
}

async function saveLinearKey() {
  if (!window.desktop?.inboxSaveLinearKey) return
  const res = await window.desktop.inboxSaveLinearKey(linearKeyDraft.value)
  linearConfigured.value = res.configured
  linearKeyDraft.value = ''
  toast.notify({ title: res.configured ? t('Linear API Key 已保存') : t('已清除 Linear API Key'), tone: 'success', duration: 2500 })
  await refreshExternal()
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
    note.value = cleanError(cause, t('创建任务失败。'))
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

watch(source, () => {
  query.value = ''
  void refresh()
})
watch(projectId, () => {
  if (source.value !== 'local') void refreshExternal()
})
watch(() => props.refreshKey, () => {
  void refreshIdeas()
})
onMounted(() => { void refresh() })
</script>

<template>
  <div class="inbox-panel">
    <div class="inbox-toolbar">
      <BSegmentedControl
        v-model="source"
        :label="t('任务来源')"
        :options="sourceOptions"
      />
      <template v-if="source === 'local'">
        <BSelectButton
          v-model="ideaProjectFilter"
          :label="t('所属项目')"
          :options="ideaFilterProjectOptions"
        />
        <BSelectButton
          v-model="ideaStatusFilter"
          :label="t('筛选状态')"
          :options="ideaStatusOptions"
        />
        <BSearchField v-model="query" :label="t('搜索想法')" hidden-label :placeholder="t('搜索想法…')" />
      </template>
      <template v-else>
        <BSelectButton
          v-model="projectId"
          :label="t('所属项目')"
          :options="snapshot.projects.map(p => ({ value: p.id, label: p.name }))"
        />
        <BSearchField v-model="query" :label="t('搜索事项')" hidden-label :placeholder="t('按标题、编号或标签筛选…')" />
        <BButton size="sm" variant="ghost" :disabled="loading || !available" @click="refreshExternal">
          <RefreshCw aria-hidden="true" />{{ t('刷新') }}
        </BButton>
      </template>
    </div>

    <template v-if="source === 'local'">
      <div class="idea-composer settings-card">
        <div class="idea-composer-main">
          <BTextField
            v-model="draftTitle"
            :label="t('记录想法')"
            hidden-label
            :placeholder="t('记一个想法，回车保存…')"
            :maxlength="200"
            :disabled="!available || draftSaving"
            @keydown="onDraftTitleKeydown"
          />
          <div class="idea-composer-actions">
            <BButton
              size="sm"
              variant="ghost"
              class="idea-expand-toggle"
              :aria-expanded="draftExpanded"
              :disabled="!available || draftSaving"
              @click="draftExpanded = !draftExpanded"
            >
              <ChevronUp v-if="draftExpanded" aria-hidden="true" />
              <ChevronDown v-else aria-hidden="true" />
              {{ t('补充说明') }}
            </BButton>
            <BButton
              size="sm"
              variant="primary"
              :disabled="!available || draftSaving || !draftTitle.trim()"
              @click="saveDraft"
            >
              <Plus aria-hidden="true" />{{ t('记下来') }}
            </BButton>
          </div>
        </div>
        <div v-if="draftExpanded" class="idea-composer-extra">
          <BTextArea
            v-model="draftBody"
            :label="t('想法详情')"
            hidden-label
            :placeholder="t('补充背景、参考链接或预期效果…')"
            :rows="3"
            :max-rows="8"
            :maxlength="20000"
            :disabled="!available || draftSaving"
            @keydown="onDraftBodyKeydown"
          />
          <div class="idea-composer-meta">
            <BSelectButton
              v-model="draftProjectId"
              size="sm"
              :label="t('所属项目')"
              :options="ideaAssignProjectOptions"
              :disabled="!available || draftSaving"
            >
              <template #value="{ option, placeholder }">
                <Folder class="idea-prop-icon" aria-hidden="true" />
                <span :data-placeholder="!option || undefined">{{ option?.label ?? placeholder }}</span>
              </template>
            </BSelectButton>
            <BTextField
              v-model="draftTags"
              class="idea-tags-input"
              :label="t('标签')"
              hidden-label
              :placeholder="t('标签（逗号分隔，可选）')"
              :maxlength="200"
              :disabled="!available || draftSaving"
            />
          </div>
        </div>
        <p v-if="ideaError" role="alert" class="inspection-error idea-error">{{ ideaError }}</p>
      </div>

      <BScrollArea :label="t('本地想法列表')" class="inbox-scroll">
        <div v-if="!ideasLoading && !filteredIdeas.length" class="inbox-empty settings-card">
          <Lightbulb aria-hidden="true" />
          <strong>{{ query || ideaProjectFilter !== 'all' || (ideaStatusFilter === 'open' && ideas.length > 0) ? t('暂无匹配的想法') : t('把灵光一闪先记在这里') }}</strong>
          <p class="muted">
            {{
              ideaStatusFilter === 'open' && !openIdeaCount && ideas.length > 0
                ? t('待实现的想法都已处理完，切换到「全部」可查看已转任务或归档记录。')
                : t('无需马上选 Agent 或建分支，等有空时再一键转为任务实现。')
            }}
          </p>
        </div>
        <div v-else-if="filteredIdeas.length" class="settings-card">
          <div v-for="idea in filteredIdeas" :key="idea.id" class="inbox-row" :data-status="idea.status">
            <form v-if="editingId === idea.id" class="idea-edit-form" @submit.prevent="saveEdit">
              <BTextField v-model="editTitle" :label="t('想法标题')" :maxlength="200" :disabled="editSaving" />
              <BTextArea v-model="editBody" :label="t('补充说明')" :rows="3" :max-rows="8" :maxlength="20000" :disabled="editSaving" />
              <div class="idea-composer-meta">
                <BSelectButton v-model="editProjectId" size="sm" :label="t('所属项目')" :options="ideaAssignProjectOptions" :disabled="editSaving" />
                <BTextField v-model="editTags" class="idea-tags-input" :label="t('标签')" hidden-label :placeholder="t('标签（逗号分隔，可选）')" :maxlength="200" :disabled="editSaving" />
              </div>
              <div class="idea-edit-actions">
                <BButton size="sm" variant="ghost" type="button" :disabled="editSaving" @click="cancelEdit">{{ t('取消') }}</BButton>
                <BButton size="sm" variant="primary" type="submit" :disabled="editSaving || !editTitle.trim()">{{ t('保存') }}</BButton>
              </div>
            </form>
            <template v-else>
              <div class="inbox-row-top">
                <strong class="idea-title">{{ idea.title }}</strong>
                <span v-if="idea.status === 'promoted'" class="sheet-pill" data-tone="accent">{{ t('已转任务') }}</span>
                <span v-else-if="idea.status === 'archived'" class="sheet-pill">{{ t('已归档') }}</span>
                <span v-if="idea.projectId && projectNameById.get(idea.projectId)" class="idea-project-pill">
                  <Folder aria-hidden="true" />{{ projectNameById.get(idea.projectId) }}
                </span>
                <span v-for="tag in idea.tags.slice(0, 4)" :key="tag" class="inbox-label">{{ tag }}</span>
                <span class="muted inbox-meta">{{ formatIdeaTime(idea.updatedAt) }}</span>
              </div>
              <p v-if="idea.body" class="inbox-body">{{ idea.body }}</p>
              <div class="inbox-actions">
                <template v-if="idea.status === 'open'">
                  <BButton size="sm" variant="primary" :disabled="!available || !snapshot.projects.length" @click="promoteIdea(idea)">
                    <ArrowUpRight aria-hidden="true" />{{ t('转为任务') }}
                  </BButton>
                  <BButton size="sm" variant="ghost" :disabled="!available" @click="beginEdit(idea)">
                    <Pencil aria-hidden="true" />{{ t('编辑') }}
                  </BButton>
                  <BButton size="sm" variant="ghost" :disabled="!available" @click="setStatus(idea, 'archived')">
                    <Archive aria-hidden="true" />{{ t('归档') }}
                  </BButton>
                </template>
                <template v-else-if="idea.status === 'promoted'">
                  <BButton v-if="idea.taskId && existingTaskIds.has(idea.taskId)" size="sm" variant="primary" @click="emit('openTask', idea.taskId!)">
                    <FileText aria-hidden="true" />{{ t('查看任务') }}
                  </BButton>
                  <BButton size="sm" variant="ghost" :disabled="!available || !snapshot.projects.length" @click="promoteIdea(idea)">
                    <ArrowUpRight aria-hidden="true" />{{ t('再次转为任务') }}
                  </BButton>
                  <BButton size="sm" variant="ghost" :disabled="!available" @click="setStatus(idea, 'open')">
                    <ArchiveRestore aria-hidden="true" />{{ t('恢复待实现') }}
                  </BButton>
                </template>
                <template v-else>
                  <BButton size="sm" variant="ghost" :disabled="!available" @click="setStatus(idea, 'open')">
                    <ArchiveRestore aria-hidden="true" />{{ t('恢复') }}
                  </BButton>
                  <BButton size="sm" variant="ghost" :disabled="!available" @click="beginEdit(idea)">
                    <Pencil aria-hidden="true" />{{ t('编辑') }}
                  </BButton>
                </template>
                <template v-if="confirmingDeleteId === idea.id">
                  <BButton size="sm" variant="danger" :disabled="!available" @click="deleteIdea(idea.id)">{{ t('确认删除') }}</BButton>
                  <BButton size="sm" variant="ghost" @click="confirmingDeleteId = null">{{ t('取消') }}</BButton>
                </template>
                <BButton v-else size="sm" variant="ghost" class="idea-delete-btn" :disabled="!available" @click="confirmingDeleteId = idea.id">
                  <Trash2 aria-hidden="true" />{{ t('删除') }}
                </BButton>
              </div>
            </template>
          </div>
        </div>
      </BScrollArea>
    </template>

    <template v-else>
      <div v-if="source === 'linear'" class="inbox-linear-bar settings-card">
        <BTextField v-model="linearKeyDraft" type="password" label="Linear Personal API Key" hidden-label :placeholder="linearConfigured ? t('已配置 Linear API Key（输入新密钥覆盖，留空保存可清除）') : t('输入 Linear Personal API Key (lin_api_...)')" />
        <BButton size="sm" :disabled="!available" @click="saveLinearKey">{{ t('保存密钥') }}</BButton>
      </div>

      <BScrollArea :label="t('事项列表')" class="inbox-scroll">
        <div v-if="noteInfo && !filteredIssues.length" class="inbox-empty settings-card" role="status">
          <Inbox aria-hidden="true" />
          <strong>{{ noteInfo.title }}</strong>
          <p class="muted">{{ noteInfo.detail }}</p>
        </div>
        <div v-else-if="!loading && !filteredIssues.length" class="inbox-empty settings-card">
          <Inbox aria-hidden="true" />
          <strong>{{ t('暂无匹配事项') }}</strong>
          <p class="muted">{{ t('切换项目或刷新列表以获取最新事项。') }}</p>
        </div>
        <div v-else-if="filteredIssues.length" class="settings-card">
          <p v-if="note" class="muted inbox-note" role="status">{{ note }}</p>
          <div v-for="issue in filteredIssues" :key="issue.id" class="inbox-row">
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
    </template>
  </div>
</template>

<style scoped>
.inbox-panel { display: flex; flex-direction: column; gap: 12px; flex: 1; min-height: 0; }
.inbox-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.inbox-toolbar .au-search-field { flex: 1; min-width: 160px; }
.inbox-linear-bar { display: flex; align-items: center; gap: 8px; padding: 10px 12px; }
.inbox-linear-bar > :first-child { flex: 1; min-width: 0; }
.idea-composer { display: grid; gap: 10px; padding: 12px 14px; }
.idea-composer-main { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.idea-composer-main > :first-child { flex: 1 1 220px; min-width: 0; }
.idea-composer-actions { display: flex; align-items: center; gap: 6px; margin-inline-start: auto; flex: none; }
.idea-expand-toggle { color: var(--au-text-secondary); }
.idea-composer-extra { display: grid; gap: 10px; padding-top: 2px; }
.idea-composer-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.idea-tags-input { flex: 1 1 220px; min-width: 0; max-width: 340px; }
.idea-prop-icon { width: 14px; height: 14px; flex: none; color: var(--au-text-secondary); }
.idea-error { margin: 0; }
.inbox-note { margin: 0; padding: 10px 14px; border-bottom: 1px solid var(--au-line); font-size: 12px; }
.inbox-empty {
  display: grid; justify-items: center; gap: 6px;
  padding: 40px 20px; text-align: center;
}
.inbox-empty svg { width: 22px; height: 22px; color: var(--au-text-tertiary); margin-bottom: 2px; }
.inbox-empty strong { font-size: 14px; font-weight: 550; }
.inbox-empty p { margin: 0; max-width: 440px; font-size: 12px; line-height: 1.5; }
.inbox-scroll { flex: 1; min-height: 0; }
.inbox-row { display: grid; gap: 7px; padding: 13px 14px; border-bottom: 1px solid var(--au-line); }
.inbox-row:last-child { border-bottom: 0; }
.inbox-row[data-status='archived'] .idea-title { color: var(--au-text-secondary); }
.inbox-row-top { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 13.5px; }
.idea-title { overflow-wrap: anywhere; }
.idea-project-pill {
  display: inline-flex; align-items: center; gap: 4px;
  padding: 1px 8px; border-radius: 999px;
  background: var(--au-surface-muted); color: var(--au-text-secondary);
  font-size: 11.5px; font-weight: 500;
}
.idea-project-pill svg { width: 12px; height: 12px; flex: none; }
.inbox-num { padding: 1px 6px; border-radius: 5px; background: var(--au-surface-muted); font: 12px var(--au-font-mono); }
.inbox-label { padding: 1px 7px; border-radius: 999px; background: var(--au-accent-subtle, var(--au-surface-muted)); font-size: 11.5px; color: var(--au-text-secondary); }
.inbox-meta { margin-left: auto; font-size: 12px; white-space: nowrap; }
.inbox-body { margin: 0; font-size: 12.5px; line-height: 1.6; color: var(--au-text-secondary); white-space: pre-wrap; overflow-wrap: anywhere; }
.inbox-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding-top: 2px; }
.inbox-actions :deep(.lucide) { width: 13.5px; height: 13.5px; }
.idea-delete-btn { color: var(--au-text-secondary); }
.idea-edit-form { display: grid; gap: 10px; }
.idea-edit-actions { display: flex; justify-content: flex-end; gap: 6px; }
.inbox-comment-form { display: grid; gap: 8px; margin-top: 6px; }
.inbox-comment-actions { display: flex; justify-content: flex-end; gap: 6px; }
</style>
