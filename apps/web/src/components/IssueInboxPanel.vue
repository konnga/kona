<script setup lang="ts">
import { t, intlLocale, liveI18n } from '../i18n'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import {
  Archive,
  ArchiveRestore,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  FileText,
  Folder,
  GitBranch,
  GitPullRequest,
  Image as ImageIcon,
  Inbox,
  KeyRound,
  Lightbulb,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Trash2,
} from '@lucide/vue'
import { BButton, BScrollArea, BSearchField, BSegmentedControl, BSelectButton, BSheet, BSkeleton, BTextArea, BTextField } from '@buddy-ui/vue'
import type { Snapshot } from '@kona/shared/protocol'
import type { GitHubInboxKind, InboxComment, InboxIssue, InboxProvider, LocalIdea, LocalIdeaStatus } from '@kona/shared/phase3'
import { agentCanStart } from '@kona/shared/agent-setup'
import { markdownExcerpt } from '../markdown'
import MarkdownMessage from './MarkdownMessage.vue'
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
  { value: 'local', label: t('灵感') },
  { value: 'github', label: 'GitHub' },
  { value: 'linear', label: 'Linear' },
]))
const githubKind = ref<GitHubInboxKind>('issues')
const githubKindOptions = [
  { value: 'issues', label: 'Issues' },
  { value: 'pulls', label: 'Pull Requests' },
] as const

// External issues state (GitHub / Linear)
const projectId = ref(props.snapshot.projects[0]?.id ?? '')
const query = ref('')
const issues = ref<InboxIssue[]>([])
const note = ref('')
const loading = ref(false)
let listLoadGeneration = 0
const linearConfigured = ref(false)
const linearKeyDraft = ref('')
const githubTokenConfigured = ref(false)
const githubTokenOpen = ref(false)
const githubTokenDraft = ref('')
const commentIssue = ref<InboxIssue | null>(null)
const commentText = ref('')
const commenting = ref(false)

// Issue detail drawer state
const detailIssue = ref<InboxIssue | null>(null)
const detailOpen = computed({
  get: () => Boolean(detailIssue.value),
  set: (value: boolean) => { if (!value) detailIssue.value = null },
})
const detailComments = ref<InboxComment[]>([])
const detailCommentsLoading = ref(false)
const detailCommentsNote = ref('')
const detailCommentText = ref('')
const detailCommenting = ref(false)
const imageCache = reactive<Record<string, { state: 'loading' | 'ready' | 'error'; dataUrl?: string }>>({})
let detailLoadGeneration = 0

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
    `${i.number} ${i.title} ${i.body} ${i.labels.join(' ')} ${i.author} ${i.headRef ?? ''} ${i.baseRef ?? ''}`.toLowerCase().includes(q),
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
  const emptyNotes = new Set([
    t('当前仓库没有未关闭的 GitHub Issues。'),
    t('当前仓库没有未关闭的 GitHub Pull Requests。'),
    t('Linear 中没有活跃的未完成事项。'),
  ])
  if (emptyNotes.has(raw) || /未关闭的 GitHub (Issues|Pull Requests)|没有活跃的未完成事项/.test(raw)) {
    return { title: t('暂无未关闭事项'), detail: raw, needsGithubToken: false }
  }
  const needsGithubToken = source.value === 'github' && /GitHub Token|私有仓库|无权访问|匿名限流|private|permission|rate limit/i.test(raw)
  return { title: t('无法同步事项'), detail: raw, needsGithubToken }
})

const HTML_IMG_RE = /<img\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'=<>`]+))[^>]*>/gi
const MD_IMG_RE = /!\[[^\]]*\]\((https?:\/\/[^\s)]+)(?:\s+"[^"]*")?\)/g

function extractImageUrls(body: string): string[] {
  if (!body) return []
  const urls: string[] = []
  const seen = new Set<string>()
  const push = (raw?: string) => {
    const trimmed = raw?.trim()
    if (!trimmed || !/^https?:\/\//i.test(trimmed) || seen.has(trimmed)) return
    seen.add(trimmed)
    urls.push(trimmed)
  }
  HTML_IMG_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = HTML_IMG_RE.exec(body)) !== null) push(match[1] ?? match[2] ?? match[3])
  MD_IMG_RE.lastIndex = 0
  while ((match = MD_IMG_RE.exec(body)) !== null) push(match[1])
  return urls.slice(0, 8)
}

function stripImageMarkup(body: string): string {
  return body
    .replace(/<img\b[^>]*>/gi, '')
    .replace(/!\[[^\]]*\]\(https?:\/\/[^\s)]+(?:\s+"[^"]*")?\)/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function issueSummary(body: string): string {
  if (!body.trim()) return ''
  const withoutImages = stripImageMarkup(body)
  const plain = markdownExcerpt(withoutImages).replace(/\s+/g, ' ').trim()
  if (!plain) return ''
  return plain.length > 220 ? `${plain.slice(0, 220)}…` : plain
}

function issueImageCount(body: string): number {
  return extractImageUrls(body).length
}

function issuePreviewImages(body: string): string[] {
  return extractImageUrls(body).slice(0, 4)
}

const detailImages = computed(() => detailIssue.value ? extractImageUrls(detailIssue.value.body) : [])
const detailBodyMarkdown = computed(() => detailIssue.value ? stripImageMarkup(detailIssue.value.body) : '')

function loadRemoteImages(targetProjectId: string, urls: string[]) {
  if (!window.desktop?.inboxIssueImage) return
  for (const url of urls) {
    const existing = imageCache[url]
    if (existing && (existing.state === 'loading' || existing.state === 'ready')) continue
    imageCache[url] = { state: 'loading' }
    void window.desktop.inboxIssueImage(targetProjectId, url).then(res => {
      if (res?.dataUrl) imageCache[url] = { state: 'ready', dataUrl: res.dataUrl }
      else imageCache[url] = { state: 'error' }
    }).catch(() => {
      imageCache[url] = { state: 'error' }
    })
  }
}

async function openIssueDetail(issue: InboxIssue) {
  detailIssue.value = issue
  detailComments.value = []
  detailCommentsNote.value = ''
  detailCommentText.value = ''
  loadRemoteImages(issue.projectId, extractImageUrls(issue.body))
  if (issue.provider === 'github') {
    await refreshDetailComments(issue)
  }
}

async function refreshDetailComments(issue: InboxIssue) {
  if (!window.desktop?.inboxGitHubComments) return
  const seq = ++detailLoadGeneration
  detailCommentsLoading.value = true
  detailCommentsNote.value = ''
  try {
    const res = await window.desktop.inboxGitHubComments(issue.projectId, issue.number, issue.kind)
    if (seq !== detailLoadGeneration) return
    detailComments.value = res.comments
    detailCommentsNote.value = res.note
    for (const item of res.comments) {
      loadRemoteImages(issue.projectId, extractImageUrls(item.body))
    }
  } catch (cause) {
    if (seq === detailLoadGeneration) {
      detailCommentsNote.value = cleanError(cause, t('读取评论失败。'))
    }
  } finally {
    if (seq === detailLoadGeneration) detailCommentsLoading.value = false
  }
}

async function sendDetailComment() {
  const issue = detailIssue.value
  if (!issue || !detailCommentText.value.trim() || !window.desktop?.inboxCommentGitHub) return
  detailCommenting.value = true
  try {
    const res = await window.desktop.inboxCommentGitHub(issue.projectId, issue.number, detailCommentText.value, issue.kind)
    const successTitle = issue.kind === 'pull_request' ? t('已回写评论到 GitHub Pull Request') : t('已回写评论到 GitHub Issue')
    toast.notify({ title: res.ok ? successTitle : t('回写失败'), description: res.message, tone: res.ok ? 'success' : 'error', duration: 4000 })
    if (res.ok) {
      detailCommentText.value = ''
      await refreshDetailComments(issue)
    }
  } finally {
    detailCommenting.value = false
  }
}

function parseTags(raw: string): string[] {
  return [...new Set(raw.split(/[,，、\s]+/).map(item => item.trim()).filter(Boolean))].slice(0, 12)
}

function formatTime(value: number | string): string {
  const timestamp = typeof value === 'number' ? value : Date.parse(value)
  if (!Number.isFinite(timestamp)) return ''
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
    ideaError.value = cleanError(cause, t('读取灵感失败。'))
  } finally {
    ideasLoading.value = false
  }
}

async function refreshExternal() {
  if (source.value === 'local') return
  if (!projectId.value || !window.desktop?.inboxList) return
  const seq = ++listLoadGeneration
  const currentSource = source.value
  const currentKind = currentSource === 'github' ? githubKind.value : undefined
  loading.value = true
  note.value = ''
  try {
    if (currentSource === 'linear') {
      linearConfigured.value = (await window.desktop.inboxLinearStatus()).configured
    } else if (currentSource === 'github' && window.desktop.inboxGitHubStatus) {
      githubTokenConfigured.value = (await window.desktop.inboxGitHubStatus()).configured
    }
    const res = await window.desktop.inboxList(projectId.value, currentSource, currentKind)
    if (seq !== listLoadGeneration) return
    issues.value = res.issues
    note.value = res.note
    for (const issue of res.issues) {
      loadRemoteImages(issue.projectId, issuePreviewImages(issue.body))
    }
  } catch (cause) {
    if (seq !== listLoadGeneration) return
    note.value = cleanError(cause, t('读取收件箱失败。'))
    issues.value = []
  } finally {
    if (seq === listLoadGeneration) loading.value = false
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
    ideaError.value = cleanError(cause, t('保存灵感失败。'))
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
    ideaError.value = cleanError(cause, t('更新灵感失败。'))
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
    ideaError.value = cleanError(cause, t('删除灵感失败。'))
  }
}

function promoteIdea(idea: LocalIdea) {
  if (!props.snapshot.projects.length) {
    ideaError.value = t('请先添加一个项目，再将灵感转为任务。')
    return
  }
  emit('promoteIdea', {
    id: idea.id,
    title: idea.title,
    body: idea.body,
    projectId: idea.projectId && projectNameById.value.has(idea.projectId) ? idea.projectId : null,
  })
}

async function saveGitHubToken() {
  if (!window.desktop?.inboxSaveGitHubToken) return
  const res = await window.desktop.inboxSaveGitHubToken(githubTokenDraft.value)
  githubTokenConfigured.value = res.configured
  githubTokenDraft.value = ''
  githubTokenOpen.value = false
  toast.notify({ title: res.configured ? t('GitHub Token 已保存') : t('已清除 GitHub Token'), tone: 'success', duration: 2500 })
  await refreshExternal()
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
    const baseGoal = t('来源：{0}\n\n{1}', { 0: issue.url, 1: issue.body || issue.title })
    const goal = issue.kind === 'pull_request' && issue.headRef && issue.baseRef
      ? `${t('分支：{0} → {1}', { 0: issue.headRef, 1: issue.baseRef })}\n${baseGoal}`
      : baseGoal
    const task = await window.desktop.createTask({
      projectId: issue.projectId,
      agentId: agent,
      title: `${issue.number} ${issue.title}`.slice(0, 180),
      goal,
      plan: '',
      isolated: true,
      historyMode: 'local',
    })
    detailIssue.value = null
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
    const target = commentIssue.value
    const res = await window.desktop.inboxCommentGitHub(target.projectId, target.number, commentText.value, target.kind)
    const successTitle = target.kind === 'pull_request' ? t('已回写评论到 GitHub Pull Request') : t('已回写评论到 GitHub Issue')
    toast.notify({ title: res.ok ? successTitle : t('回写失败'), description: res.message, tone: res.ok ? 'success' : 'error', duration: 4000 })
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
  listLoadGeneration++
  query.value = ''
  issues.value = []
  note.value = ''
  commentIssue.value = null
  commentText.value = ''
  void refresh()
})
watch(githubKind, () => {
  if (source.value !== 'github') return
  listLoadGeneration++
  issues.value = []
  note.value = ''
  commentIssue.value = null
  commentText.value = ''
  void refreshExternal()
})
watch(projectId, () => {
  if (source.value !== 'local') {
    listLoadGeneration++
    commentIssue.value = null
    commentText.value = ''
    void refreshExternal()
  }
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
        <BSearchField v-model="query" :label="t('搜索灵感')" hidden-label :placeholder="t('搜索灵感…')" />
      </template>
      <template v-else>
        <BSelectButton
          v-model="projectId"
          :label="t('所属项目')"
          :options="snapshot.projects.map(p => ({ value: p.id, label: p.name }))"
        />
        <BSearchField v-model="query" :label="t('搜索事项')" hidden-label :placeholder="t('搜索事项…')" />
        <BButton v-if="source === 'github'" size="sm" variant="ghost" :aria-pressed="githubTokenOpen" :disabled="!available" @click="githubTokenOpen = !githubTokenOpen">
          <KeyRound aria-hidden="true" />{{ githubTokenConfigured ? t('已配置 Token') : 'Token' }}
        </BButton>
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
            :label="t('记录灵感')"
            hidden-label
            :placeholder="t('记一个灵感，回车保存…')"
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
            :label="t('灵感详情')"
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

      <BScrollArea :label="t('灵感列表')" class="inbox-scroll">
        <div v-if="ideasLoading && !ideas.length" class="settings-card inbox-skeleton-list" aria-busy="true">
          <div v-for="n in 3" :key="n" class="inbox-row inbox-skeleton-row">
            <div class="inbox-skeleton-head">
              <BSkeleton shape="rectangle" class="inbox-skeleton-title" :label="t('正在加载灵感')" />
              <BSkeleton shape="rectangle" class="inbox-skeleton-meta" />
            </div>
            <BSkeleton shape="text" :lines="2" />
            <div class="inbox-skeleton-actions">
              <BSkeleton shape="rectangle" class="inbox-skeleton-btn" />
              <BSkeleton shape="rectangle" class="inbox-skeleton-btn-sm" />
            </div>
          </div>
        </div>
        <div v-else-if="!ideasLoading && !filteredIdeas.length" class="inbox-empty settings-card">
          <Lightbulb aria-hidden="true" />
          <strong>{{ query || ideaProjectFilter !== 'all' || (ideaStatusFilter === 'open' && ideas.length > 0) ? t('暂无匹配的灵感') : t('把灵光一闪先记在这里') }}</strong>
          <p class="muted">
            {{
              ideaStatusFilter === 'open' && !openIdeaCount && ideas.length > 0
                ? t('待实现的灵感都已处理完，切换到「全部」可查看已转任务或归档记录。')
                : t('无需马上选 Agent 或建分支，等有空时再一键转为任务实现。')
            }}
          </p>
        </div>
        <div v-else-if="filteredIdeas.length" class="settings-card">
          <div v-for="idea in filteredIdeas" :key="idea.id" class="inbox-row" :data-status="idea.status">
            <form v-if="editingId === idea.id" class="idea-edit-form" @submit.prevent="saveEdit">
              <BTextField v-model="editTitle" :label="t('灵感标题')" :maxlength="200" :disabled="editSaving" />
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
                <span class="muted inbox-meta">{{ formatTime(idea.updatedAt) }}</span>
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
      <div v-if="source === 'github'" class="inbox-subbar">
        <BSegmentedControl
          v-model="githubKind"
          :label="t('GitHub 类型')"
          :options="githubKindOptions"
        />
      </div>
      <div v-if="source === 'github' && githubTokenOpen" class="inbox-linear-bar settings-card">
        <BTextField v-model="githubTokenDraft" type="password" label="GitHub Personal Access Token" hidden-label :placeholder="githubTokenConfigured ? t('已配置 GitHub Token（输入新令牌覆盖，留空保存可清除）') : t('输入 GitHub Token (ghp_... / github_pat_...)，可选')" />
        <BButton size="sm" :disabled="!available" @click="saveGitHubToken">{{ t('保存密钥') }}</BButton>
      </div>
      <div v-if="source === 'linear'" class="inbox-linear-bar settings-card">
        <BTextField v-model="linearKeyDraft" type="password" label="Linear Personal API Key" hidden-label :placeholder="linearConfigured ? t('已配置 Linear API Key（输入新密钥覆盖，留空保存可清除）') : t('输入 Linear Personal API Key (lin_api_...)')" />
        <BButton size="sm" :disabled="!available" @click="saveLinearKey">{{ t('保存密钥') }}</BButton>
      </div>

      <BScrollArea :label="t('事项列表')" class="inbox-scroll">
        <div v-if="loading" class="settings-card inbox-skeleton-list" aria-busy="true">
          <div v-for="n in 3" :key="n" class="inbox-row inbox-skeleton-row">
            <div class="inbox-skeleton-head">
              <BSkeleton shape="rectangle" class="inbox-skeleton-num" :label="t('正在加载事项')" />
              <BSkeleton shape="rectangle" class="inbox-skeleton-title" />
              <BSkeleton shape="rectangle" class="inbox-skeleton-meta" />
            </div>
            <BSkeleton shape="text" :lines="2" />
            <div class="inbox-skeleton-actions">
              <BSkeleton shape="rectangle" class="inbox-skeleton-btn" />
              <BSkeleton shape="rectangle" class="inbox-skeleton-btn-sm" />
              <BSkeleton shape="rectangle" class="inbox-skeleton-btn-sm" />
            </div>
          </div>
        </div>
        <div v-else-if="noteInfo && !filteredIssues.length" class="inbox-empty settings-card" role="status">
          <Inbox aria-hidden="true" />
          <strong>{{ noteInfo.title }}</strong>
          <p class="muted">{{ noteInfo.detail }}</p>
          <BButton v-if="noteInfo.needsGithubToken && !githubTokenOpen" size="sm" @click="githubTokenOpen = true">
            <KeyRound aria-hidden="true" />{{ t('配置 GitHub Token') }}
          </BButton>
        </div>
        <div v-else-if="!filteredIssues.length" class="inbox-empty settings-card">
          <Inbox aria-hidden="true" />
          <strong>{{ t('暂无匹配事项') }}</strong>
          <p class="muted">{{ t('切换项目或刷新列表以获取最新事项。') }}</p>
        </div>
        <div v-else class="settings-card">
          <p v-if="note" class="muted inbox-note" role="status">{{ note }}</p>
          <div v-for="issue in filteredIssues" :key="issue.id" class="inbox-row">
            <div class="inbox-row-top">
              <code class="inbox-num" :class="{ 'inbox-num-pr': issue.kind === 'pull_request' }">
                <GitPullRequest v-if="issue.kind === 'pull_request'" aria-hidden="true" />{{ issue.number }}
              </code>
              <button type="button" class="inbox-title-link" @click="openIssueDetail(issue)">{{ issue.title }}</button>
              <span v-if="issue.draft" class="sheet-pill">Draft</span>
              <span v-if="issue.headRef && issue.baseRef" class="inbox-branch-pill">
                <GitBranch aria-hidden="true" />{{ issue.headRef }} → {{ issue.baseRef }}
              </span>
              <span v-if="typeof issue.additions === 'number' || typeof issue.deletions === 'number'" class="inbox-diff-stat">
                <span class="inbox-diff-add">+{{ issue.additions ?? 0 }}</span>
                <span class="inbox-diff-del">-{{ issue.deletions ?? 0 }}</span>
              </span>
              <span v-if="issueImageCount(issue.body)" class="idea-project-pill">
                <ImageIcon aria-hidden="true" />{{ issueImageCount(issue.body) }}
              </span>
              <span v-for="label in issue.labels.slice(0, 3)" :key="label" class="inbox-label">{{ label }}</span>
              <span class="muted inbox-meta">{{ [issue.author, formatTime(issue.updatedAt)].filter(Boolean).join(' · ') }}</span>
            </div>
            <p v-if="issueSummary(issue.body)" class="inbox-body">{{ issueSummary(issue.body) }}</p>
            <div v-if="issuePreviewImages(issue.body).length" class="inbox-thumb-strip">
              <template v-for="(imgUrl, idx) in issuePreviewImages(issue.body)" :key="imgUrl">
                <BSkeleton v-if="!imageCache[imgUrl] || imageCache[imgUrl].state === 'loading'" shape="rectangle" class="inbox-thumb-skeleton" :label="t('正在加载图片')" />
                <button
                  v-else-if="imageCache[imgUrl].state === 'ready' && imageCache[imgUrl].dataUrl"
                  type="button"
                  class="inbox-thumb-btn"
                  :title="t('查看详情')"
                  @click="openIssueDetail(issue)"
                >
                  <img :src="imageCache[imgUrl].dataUrl" :alt="t('附件图片 {0}', { 0: idx + 1 })" @error="imageCache[imgUrl] = { state: 'error' }" />
                </button>
              </template>
            </div>
            <div class="inbox-actions">
              <BButton size="sm" variant="primary" :disabled="!available" @click="promoteToTask(issue)"><FileText aria-hidden="true" />{{ t('转为任务') }}</BButton>
              <BButton size="sm" variant="ghost" @click="openIssueDetail(issue)"><Eye aria-hidden="true" />{{ t('查看详情') }}</BButton>
              <BButton v-if="issue.provider === 'github'" size="sm" variant="ghost" :disabled="!available" @click="commentIssue = commentIssue?.id === issue.id ? null : issue"><MessageSquare aria-hidden="true" />{{ t('评论回写') }}</BButton>
              <BButton size="sm" variant="ghost" @click="openExternal(issue.url)"><ExternalLink aria-hidden="true" />{{ t('打开原链接') }}</BButton>
            </div>
            <form v-if="commentIssue?.id === issue.id" class="inbox-comment-form" @submit.prevent="sendComment">
              <BTextArea
                v-model="commentText"
                :label="t('评论内容')"
                :placeholder="issue.kind === 'pull_request' ? t('输入要写回 GitHub Pull Request 的评审意见或说明…') : t('输入要写回 GitHub Issue 的进展或说明…')"
                :rows="3"
              />
              <div class="inbox-comment-actions">
                <BButton size="sm" variant="primary" type="submit" :disabled="commenting || !commentText.trim()"><Send aria-hidden="true" />{{ t('发送评论') }}</BButton>
                <BButton size="sm" variant="ghost" type="button" @click="commentIssue = null">{{ t('取消') }}</BButton>
              </div>
            </form>
          </div>
        </div>
      </BScrollArea>
    </template>

    <BSheet
      v-model:open="detailOpen"
      side="right"
      class="inbox-detail-sheet"
      :title="detailIssue ? `${detailIssue.number} ${detailIssue.title}` : ''"
      description=""
    >
      <div v-if="detailIssue" class="inbox-detail">
        <div class="inbox-detail-meta">
          <span class="sheet-pill" data-tone="accent">{{ detailIssue.draft ? 'Draft' : detailIssue.state }}</span>
          <span v-if="detailIssue.headRef && detailIssue.baseRef" class="inbox-branch-pill">
            <GitBranch aria-hidden="true" />{{ detailIssue.headRef }} → {{ detailIssue.baseRef }}
          </span>
          <span v-if="typeof detailIssue.additions === 'number' || typeof detailIssue.deletions === 'number'" class="inbox-diff-stat">
            <span class="inbox-diff-add">+{{ detailIssue.additions ?? 0 }}</span>
            <span class="inbox-diff-del">-{{ detailIssue.deletions ?? 0 }}</span>
            <span v-if="typeof detailIssue.changedFiles === 'number'" class="muted">· {{ detailIssue.changedFiles }} {{ t('个文件') }}</span>
          </span>
          <span v-if="detailIssue.author" class="muted">{{ detailIssue.author }}</span>
          <span v-if="detailIssue.updatedAt" class="muted">{{ formatTime(detailIssue.updatedAt) }}</span>
          <span v-for="label in detailIssue.labels" :key="label" class="inbox-label">{{ label }}</span>
        </div>

        <section class="sheet-card inbox-detail-body-card">
          <MarkdownMessage v-if="detailBodyMarkdown" :text="detailBodyMarkdown" />
          <p v-else-if="!detailImages.length" class="muted inbox-detail-empty-body">{{ t('该事项暂无文字描述。') }}</p>
          <div v-if="detailImages.length" class="inbox-detail-images">
            <div v-for="(imgUrl, index) in detailImages" :key="imgUrl" class="inbox-detail-image-item">
              <BSkeleton v-if="!imageCache[imgUrl] || imageCache[imgUrl].state === 'loading'" shape="rectangle" class="inbox-detail-image-skeleton" :label="t('正在加载图片')" />
              <button
                v-else-if="imageCache[imgUrl].state === 'ready' && imageCache[imgUrl].dataUrl"
                type="button"
                class="inbox-detail-image-btn"
                :title="t('打开原图')"
                @click="openExternal(imgUrl)"
              >
                <img :src="imageCache[imgUrl].dataUrl" :alt="t('附件图片 {0}', { 0: index + 1 })" @error="imageCache[imgUrl] = { state: 'error' }" />
              </button>
              <BButton v-else size="sm" variant="ghost" @click="openExternal(imgUrl)">
                <ExternalLink aria-hidden="true" />{{ t('打开附件图片 {0}', { 0: index + 1 }) }}
              </BButton>
            </div>
          </div>
        </section>

        <section v-if="detailIssue.provider === 'github'" class="inbox-detail-comments">
          <div class="inbox-detail-comments-head">
            <h3>{{ t('评论') }}<span v-if="!detailCommentsLoading" class="muted"> ({{ detailComments.length }})</span></h3>
            <BButton size="sm" variant="ghost" :disabled="detailCommentsLoading || !available" @click="refreshDetailComments(detailIssue)">
              <RefreshCw aria-hidden="true" />{{ t('刷新') }}
            </BButton>
          </div>

          <div v-if="detailCommentsLoading" class="sheet-card inbox-skeleton-list" aria-busy="true">
            <div v-for="n in 2" :key="n" class="inbox-comment-item">
              <div class="inbox-skeleton-head">
                <BSkeleton shape="rectangle" class="inbox-skeleton-author" :label="t('正在加载评论')" />
                <BSkeleton shape="rectangle" class="inbox-skeleton-meta" />
              </div>
              <BSkeleton shape="text" :lines="2" />
            </div>
          </div>
          <p v-else-if="detailCommentsNote" class="muted inbox-detail-empty-body" role="status">{{ detailCommentsNote }}</p>
          <p v-else-if="!detailComments.length" class="muted inbox-detail-empty-body">{{ t('暂无评论。') }}</p>
          <div v-else class="sheet-card inbox-comment-list">
            <div v-for="item in detailComments" :key="item.id" class="inbox-comment-item">
              <div class="inbox-comment-head">
                <strong>{{ item.author || 'GitHub' }}</strong>
                <span class="muted">{{ formatTime(item.createdAt) }}</span>
              </div>
              <MarkdownMessage v-if="stripImageMarkup(item.body)" :text="stripImageMarkup(item.body)" />
              <div v-if="extractImageUrls(item.body).length" class="inbox-detail-images">
                <div v-for="(imgUrl, idx) in extractImageUrls(item.body)" :key="imgUrl" class="inbox-detail-image-item">
                  <BSkeleton v-if="!imageCache[imgUrl] || imageCache[imgUrl].state === 'loading'" shape="rectangle" class="inbox-detail-image-skeleton" :label="t('正在加载图片')" />
                  <button
                    v-else-if="imageCache[imgUrl].state === 'ready' && imageCache[imgUrl].dataUrl"
                    type="button"
                    class="inbox-detail-image-btn"
                    :title="t('打开原图')"
                    @click="openExternal(imgUrl)"
                  >
                    <img :src="imageCache[imgUrl].dataUrl" :alt="t('附件图片 {0}', { 0: idx + 1 })" @error="imageCache[imgUrl] = { state: 'error' }" />
                  </button>
                  <BButton v-else size="sm" variant="ghost" @click="openExternal(imgUrl)">
                    <ExternalLink aria-hidden="true" />{{ t('打开附件图片 {0}', { 0: idx + 1 }) }}
                  </BButton>
                </div>
              </div>
            </div>
          </div>

          <form class="inbox-comment-form" @submit.prevent="sendDetailComment">
            <BTextArea
              v-model="detailCommentText"
              :label="t('发表评论')"
              :placeholder="detailIssue.kind === 'pull_request' ? t('输入要写回 GitHub Pull Request 的评审意见或说明…') : t('输入要写回 GitHub Issue 的进展或说明…')"
              :rows="3"
              :disabled="detailCommenting || !available"
            />
            <div class="inbox-comment-actions">
              <BButton size="sm" variant="primary" type="submit" :disabled="detailCommenting || !available || !detailCommentText.trim()">
                <Send aria-hidden="true" />{{ t('发送评论') }}
              </BButton>
            </div>
          </form>
        </section>
      </div>
      <template #footer>
        <BButton v-if="detailIssue" variant="ghost" @click="openExternal(detailIssue.url)">
          <ExternalLink aria-hidden="true" />{{ t('打开原链接') }}
        </BButton>
        <BButton v-if="detailIssue" variant="primary" :disabled="!available" @click="promoteToTask(detailIssue)">
          <FileText aria-hidden="true" />{{ t('转为任务') }}
        </BButton>
      </template>
    </BSheet>
  </div>
</template>

<style scoped>
.inbox-panel { display: flex; flex-direction: column; gap: 12px; flex: 1; min-height: 0; }
.inbox-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.inbox-toolbar .au-search-field { flex: 1; min-width: 160px; }
.inbox-subbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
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
.inbox-title-link {
  padding: 0; border: 0; background: transparent; color: var(--au-text);
  font: inherit; font-weight: 600; text-align: left; cursor: pointer;
  overflow-wrap: anywhere;
}
.inbox-title-link:hover { color: var(--au-accent-text, var(--au-accent)); text-decoration: underline; }
.inbox-title-link:focus-visible { outline: 2px solid var(--au-focus); outline-offset: 2px; border-radius: 4px; }
.idea-title { overflow-wrap: anywhere; }
.idea-project-pill {
  display: inline-flex; align-items: center; gap: 4px;
  padding: 1px 8px; border-radius: 999px;
  background: var(--au-surface-muted); color: var(--au-text-secondary);
  font-size: 11.5px; font-weight: 500;
}
.idea-project-pill svg { width: 12px; height: 12px; flex: none; }
.inbox-num { padding: 1px 6px; border-radius: 5px; background: var(--au-surface-muted); font: 12px var(--au-font-mono); }
.inbox-num-pr { display: inline-flex; align-items: center; gap: 4px; }
.inbox-num-pr svg { width: 12px; height: 12px; flex: none; color: var(--au-text-secondary); }
.inbox-branch-pill {
  display: inline-flex; align-items: center; gap: 4px;
  padding: 1px 8px; border-radius: 999px;
  background: var(--au-surface-muted); color: var(--au-text-secondary);
  font: 11.5px var(--au-font-mono); max-width: 100%; overflow-wrap: anywhere;
}
.inbox-branch-pill svg { width: 12px; height: 12px; flex: none; }
.inbox-diff-stat {
  display: inline-flex; align-items: center; gap: 4px;
  font: 11.5px var(--au-font-mono); white-space: nowrap;
}
.inbox-diff-add { color: var(--au-success-text); }
.inbox-diff-del { color: var(--au-danger); }
.inbox-label { padding: 1px 7px; border-radius: 999px; background: var(--au-accent-subtle, var(--au-surface-muted)); font-size: 11.5px; color: var(--au-text-secondary); }
.inbox-meta { margin-left: auto; font-size: 12px; white-space: nowrap; }
.inbox-body { margin: 0; font-size: 12.5px; line-height: 1.6; color: var(--au-text-secondary); white-space: pre-wrap; overflow-wrap: anywhere; }
.inbox-thumb-strip { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding-top: 2px; }
.inbox-thumb-skeleton { width: 132px; flex: none; }
.inbox-thumb-skeleton :deep(.au-skeleton-block) { min-height: 0; height: 84px; border-radius: var(--au-radius-control, 8px); }
.inbox-thumb-btn {
  display: block; padding: 0; border: 1px solid var(--au-line);
  border-radius: var(--au-radius-control, 8px); background: var(--au-surface-muted);
  overflow: hidden; cursor: pointer;
}
.inbox-thumb-btn img { display: block; height: 84px; max-width: 180px; width: auto; object-fit: cover; }
.inbox-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding-top: 2px; }
.inbox-actions :deep(.lucide) { width: 13.5px; height: 13.5px; }
.idea-delete-btn { color: var(--au-text-secondary); }
.idea-edit-form { display: grid; gap: 10px; }
.idea-edit-actions { display: flex; justify-content: flex-end; gap: 6px; }
.inbox-comment-form { display: grid; gap: 8px; margin-top: 6px; }
.inbox-comment-actions { display: flex; justify-content: flex-end; gap: 6px; }

/* Skeleton loading rows */
.inbox-skeleton-row { gap: 10px; }
.inbox-skeleton-head { display: flex; align-items: center; gap: 8px; }
.inbox-skeleton-num { width: 38px; flex: none; }
.inbox-skeleton-num :deep(.au-skeleton-block) { min-height: 0; height: 20px; border-radius: 5px; }
.inbox-skeleton-title { width: min(320px, 55%); }
.inbox-skeleton-title :deep(.au-skeleton-block) { min-height: 0; height: 18px; border-radius: 6px; }
.inbox-skeleton-author { width: 110px; flex: none; }
.inbox-skeleton-author :deep(.au-skeleton-block) { min-height: 0; height: 16px; border-radius: 5px; }
.inbox-skeleton-meta { width: 76px; margin-left: auto; flex: none; }
.inbox-skeleton-meta :deep(.au-skeleton-block) { min-height: 0; height: 14px; border-radius: 5px; }
.inbox-skeleton-actions { display: flex; align-items: center; gap: 8px; padding-top: 2px; }
.inbox-skeleton-btn { width: 84px; flex: none; }
.inbox-skeleton-btn :deep(.au-skeleton-block) { min-height: 0; height: 28px; border-radius: var(--au-radius-control, 8px); }
.inbox-skeleton-btn-sm { width: 72px; flex: none; }
.inbox-skeleton-btn-sm :deep(.au-skeleton-block) { min-height: 0; height: 28px; border-radius: var(--au-radius-control, 8px); }

/* Issue detail drawer */
.inbox-detail { display: grid; gap: 16px; min-width: 0; }
.inbox-detail-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 12.5px; }
.inbox-detail-body-card { gap: 14px; }
.inbox-detail-empty-body { margin: 0; font-size: 13px; }
.inbox-detail-images { display: grid; gap: 10px; }
.inbox-detail-image-item { min-width: 0; }
.inbox-detail-image-skeleton :deep(.au-skeleton-block) { height: 180px; border-radius: var(--au-radius-control, 8px); }
.inbox-detail-image-btn {
  display: block; width: 100%; padding: 0; border: 1px solid var(--au-line);
  border-radius: var(--au-radius-control, 8px); background: var(--au-surface-muted);
  overflow: hidden; cursor: zoom-in;
}
.inbox-detail-image-btn img { display: block; width: 100%; max-height: 420px; object-fit: contain; }
.inbox-detail-comments { display: grid; gap: 10px; min-width: 0; }
.inbox-detail-comments-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.inbox-detail-comments-head h3 { margin: 0; font-size: 13.5px; font-weight: 600; }
.inbox-comment-list { padding: 0; gap: 0; overflow: hidden; }
.inbox-comment-item { display: grid; gap: 8px; padding: 12px 14px; border-bottom: 1px solid var(--au-line); }
.inbox-comment-item:last-child { border-bottom: 0; }
.inbox-comment-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12.5px; }
</style>

<style>
.au-sheet.inbox-detail-sheet[data-side='right'] { --au-drawer-width: 680px; }
.inbox-detail-sheet .au-sheet-footer { display: flex; align-items: center; justify-content: flex-end; gap: 8px; }
</style>
