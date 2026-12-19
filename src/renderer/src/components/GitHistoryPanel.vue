<script setup lang="ts">
import { t, intlLocale } from '../i18n'
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { BButton, BDisclosureGroup, BScrollArea, BSearchField, BSelectButton, BSheet, BSkeleton, BSpinner, BTextField, BVirtualList, type BVirtualListExpose, type VirtualListItem } from '@buddy-ui/vue'
import { ArrowLeftRight, ArrowRight, Cloud, Download, GitBranch, GitBranchPlus, GitCommitHorizontal, GitGraph, GitPullRequest, RefreshCw, Tag, Trash2, Upload, X } from '@lucide/vue'
import ActionButton from './ActionButton.vue'
import { useAppToast } from '../toast'
import ChangeDiffSkeleton from './ChangeDiffSkeleton.vue'
import ChangeFileTree from './ChangeFileTree.vue'
import FileEntryIcon from './FileEntryIcon.vue'
import PanelFrame from './PanelFrame.vue'
import GitRemotePanel from './GitRemotePanel.vue'
import GitPushPanel from './GitPushPanel.vue'
import PullRequestPanel from './PullRequestPanel.vue'
import WorkspaceReviewDiff from './WorkspaceReviewDiff.vue'
import { workspaceProjectId, type WorkspaceContext } from '../../../shared/workspace'
import type { GitCommit, GitComparison, GitHistoryPatch, GitLogPage, GitRepository } from '../../../shared/git-history'
import type { GitBranchAction, GitBranchPlan } from '../../../shared/git-branches'
import type { GitRemoteState } from '../../../shared/git-remotes'
import { workspaceDirtyFiles } from '../file-drafts'
import { splitSourceLines } from '../diff-highlight'
import { parseUnifiedDiff, unifiedDiffLineCounts } from '../diff-review'
import { changeScopeOptions, type ChangeScope } from '../change-workspace'
import { bottomEdgePath, buildCommitRefs, buildGitGraph, graphColX, topEdgePath, type CommitRefBadge } from '../git-graph'
const props = defineProps<{ open: boolean; session: WorkspaceContext | null; sessions: WorkspaceContext[]; embedded?: boolean; scope?: ChangeScope; turnAvailable?: boolean }>()
const emit = defineEmits<{ 'update:open': [value: boolean]; workspaceChanged: [root: string]; scope: [scope: ChangeScope] }>()
const scopeOptions = computed(() => props.scope ? changeScopeOptions(props.scope, { turnAvailable: props.turnAvailable }) : [])
function changeScope(value: string) {
  const option = scopeOptions.value.find(item => item.value === value)
  if (option) emit('scope', option.value)
}
const repository = ref<GitRepository | null>(null), selectedRef = ref('HEAD'), branchSearch = ref('')
const query = ref(''), path = ref(''), applied = ref({ search: '', path: '' })
const commits = shallowRef<GitCommit[]>([]), nextOffset = ref<number | null>(null), capped = ref(false), tracking = ref<GitLogPage['tracking']>(null)
const selected = ref<GitCommit | null>(null), parent = ref('empty'), base = ref<GitCommit | null>(null)
const comparison = ref<GitComparison | null>(null), preview = ref<GitHistoryPatch | null>(null), selectedPath = ref('')
const error = ref(''), detailError = ref(''), stale = ref(false), loading = ref(false), loadingMore = ref(false), showSkeleton = ref(false), reading = ref(false), patchLoading = ref(false), bodyOpen = ref(false)
const skeletonWidths = ['62%', '48%', '74%', '55%', '68%', '44%', '70%', '58%']
const allMode = computed(() => selectedRef.value === 'ALL')
const branch = computed(() => allMode.value ? undefined : repository.value?.branches.find(value => value.ref === selectedRef.value))
const selectedTag = computed(() => allMode.value ? undefined : (repository.value?.tags ?? []).find(value => value.ref === selectedRef.value))
const tip = computed(() => allMode.value ? (repository.value?.head ?? null) : selectedRef.value === 'HEAD' ? repository.value?.head : (branch.value?.oid ?? selectedTag.value?.oid))
const canLoadHistory = computed(() => allMode.value ? !!(repository.value?.head || repository.value?.branches.length) : !!tip.value)
const showBranchDetail = computed(() =>
  !!branch.value && (
    !!branch.value.upstream
    || extraWorktrees.value.length > 0
  ),
)
const showGraph = computed(() => !applied.value.search && !applied.value.path && commits.value.length > 0)
const graphLayout = computed(() => showGraph.value ? buildGitGraph(commits.value, repository.value?.head ?? null) : null)
const commitRefs = computed(() => buildCommitRefs(repository.value))
const repoPath = computed(() => repository.value?.root || props.session?.cwd || '')
const repoName = computed(() => repoPath.value.split(/[\\/]/).filter(Boolean).pop() || repoPath.value)
const extraWorktrees = computed(() => (branch.value?.worktrees ?? []).filter(directory => directory !== repository.value?.root))
const branchGroups = computed(() => [{ label: t('本地分支'), remote: false }, { label: t('远程分支'), remote: true }].map(group => ({ ...group, branches: repository.value?.branches.filter(branch => branch.remote === group.remote && branch.name.toLowerCase().includes(branchSearch.value.toLowerCase())) ?? [] })))
const filteredTags = computed(() => {
  const q = branchSearch.value.trim().toLowerCase()
  const tags = repository.value?.tags ?? []
  return q ? tags.filter(tag => tag.name.toLowerCase().includes(q) || tag.message.toLowerCase().includes(q)) : tags
})
interface SidebarRow {
  kind: 'all' | 'head' | 'heading' | 'empty' | 'branch' | 'tag'
  id: string
  label: string
  count?: number
  sha?: string
  current?: boolean
  worktree?: boolean
  title?: string
}
const sidebarRows = computed<SidebarRow[]>(() => {
  const repo = repository.value
  if (!repo?.isGit) return []
  const items: SidebarRow[] = []
  if (repo.head || repo.branches.length) {
    items.push({ kind: 'all', id: 'ALL', label: t('全部分支'), count: repo.branches.length })
  }
  if (repo.head) {
    items.push({ kind: 'head', id: 'HEAD', label: 'HEAD', sha: repo.head.slice(0, 7) })
  }
  for (const group of branchGroups.value) {
    if (!group.branches.length && !branchSearch.value && group.remote) continue
    items.push({ kind: 'heading', id: `heading:${group.label}`, label: group.label })
    if (!group.branches.length) {
      items.push({ kind: 'empty', id: `empty:${group.label}`, label: t('没有匹配分支。') })
    } else {
      for (const item of group.branches) {
        items.push({
          kind: 'branch',
          id: item.ref,
          label: item.name,
          current: item.ref === repo.currentRef,
          worktree: item.worktrees.length > 0,
        })
      }
    }
  }
  items.push({
    kind: 'heading',
    id: 'heading:tags',
    label: t('标签'),
    ...(repo.tags?.length ? { count: filteredTags.value.length } : {}),
  })
  if (!filteredTags.value.length) {
    items.push({ kind: 'empty', id: 'empty:tags', label: branchSearch.value ? t('没有匹配标签。') : t('暂无标签。') })
  } else {
    for (const item of filteredTags.value) {
      items.push({
        kind: 'tag',
        id: item.ref,
        label: item.name,
        sha: item.oid.slice(0, 7),
        title: item.message ? `${item.name} · ${item.message}` : item.name,
      })
    }
  }
  return items
})
const virtualSidebarItems = computed<VirtualListItem[]>(() =>
  sidebarRows.value.map(row => ({
    id: row.id,
    label: row.label,
    disabled: row.kind === 'heading' || row.kind === 'empty' || stale.value,
  })),
)
function selectSidebarRow(_item: VirtualListItem, index: number) {
  const row = sidebarRows.value[index]
  if (row && row.kind !== 'heading' && row.kind !== 'empty') void chooseBranch(row.id)
}
const branchesViewport = ref<HTMLElement>()
const branchesHeight = ref(360)
const SIDEBAR_ROW_HEIGHT = 30
let branchesResizeObserver: ResizeObserver | undefined
watch(branchesViewport, el => {
  branchesResizeObserver?.disconnect()
  branchesResizeObserver = undefined
  if (!el || typeof ResizeObserver === 'undefined') return
  const update = () => {
    const h = Math.floor(el.clientHeight)
    if (h > 0) branchesHeight.value = h
  }
  update()
  branchesResizeObserver = new ResizeObserver(update)
  branchesResizeObserver.observe(el)
}, { flush: 'post' })
const commitsViewport = ref<HTMLElement>()
const virtualList = ref<BVirtualListExpose>()
const commitsHeight = ref(420)
const COMMIT_ROW_HEIGHT = 58
let commitsResizeObserver: ResizeObserver | undefined
watch(commitsViewport, el => {
  commitsResizeObserver?.disconnect()
  commitsResizeObserver = undefined
  if (!el || typeof ResizeObserver === 'undefined') return
  const update = () => {
    const h = Math.floor(el.clientHeight)
    if (h > 0) commitsHeight.value = h
  }
  update()
  commitsResizeObserver = new ResizeObserver(update)
  commitsResizeObserver.observe(el)
}, { flush: 'post' })

const commitDateFormatter = computed(() => new Intl.DateTimeFormat(intlLocale(), { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }))
function laneColorVar(color: number) { return `var(--git-graph-${color % 6})` }
function formatCommitDate(value: string | number) {
  return commitDateFormatter.value.format(typeof value === 'number' ? value : new Date(value))
}
interface StraightSegment { x: number; color: string }
interface CurvedSegment { d: string; color: string }
interface CommitRowView {
  commit: GitCommit
  shortOid: string
  dateText: string
  isMerge: boolean
  shownRefs: CommitRefBadge[]
  overflowCount: number
  overflowTitle: string
  graph: {
    width: number
    nodeX: number
    nodeColor: string
    nodeKind: 'head' | 'merge' | 'normal'
    topStraight: StraightSegment[]
    topCurved: CurvedSegment[]
    bottomStraight: StraightSegment[]
    bottomCurved: CurvedSegment[]
  } | null
}
const commitRows = computed<CommitRowView[]>(() => {
  const list = commits.value
  const layout = graphLayout.value
  const refsMap = commitRefs.value
  return list.map((commit, index) => {
    const allRefs = refsMap.get(commit.oid) ?? []
    const shownRefs = allRefs.slice(0, 3)
    const overflow = allRefs.slice(3)
    const row = layout?.rows[index]
    let graph: CommitRowView['graph'] = null
    if (layout && row) {
      const topStraight: StraightSegment[] = []
      const topCurved: CurvedSegment[] = []
      for (const edge of row.topEdges) {
        const color = laneColorVar(edge.color)
        if (edge.fromCol === edge.toCol) topStraight.push({ x: graphColX(edge.fromCol, layout), color })
        else topCurved.push({ d: topEdgePath(edge, layout, 20), color })
      }
      const bottomStraight: StraightSegment[] = []
      const bottomCurved: CurvedSegment[] = []
      for (const edge of row.bottomEdges) {
        const color = laneColorVar(edge.color)
        if (edge.fromCol === edge.toCol) bottomStraight.push({ x: graphColX(edge.fromCol, layout), color })
        else bottomCurved.push({ d: bottomEdgePath(edge, layout, 38), color })
      }
      graph = {
        width: layout.width,
        nodeX: graphColX(row.col, layout),
        nodeColor: laneColorVar(row.color),
        nodeKind: row.nodeKind,
        topStraight,
        topCurved,
        bottomStraight,
        bottomCurved,
      }
    }
    return {
      commit,
      shortOid: commit.oid.slice(0, 8),
      dateText: formatCommitDate(commit.authoredAt),
      isMerge: commit.parents.length > 1,
      shownRefs,
      overflowCount: overflow.length,
      overflowTitle: overflow.map(item => item.label).join('、'),
      graph,
    }
  })
})
const virtualCommitItems = computed<VirtualListItem[]>(() =>
  commits.value.map(commit => ({
    id: commit.oid,
    label: commit.subject || t('（无提交说明）'),
  })),
)
function selectVirtualCommit(_item: VirtualListItem, index: number) {
  const target = commitRows.value[index]?.commit
  if (target) void inspect(target)
}
function onReachEnd() {
  if (nextOffset.value !== null && !loading.value && !loadingMore.value && !stale.value) {
    void load(true)
  }
}
const rows = computed(() => parseUnifiedDiff(preview.value?.patch ?? ''))
const diffCounts = computed(() => preview.value && !preview.value.truncated ? unifiedDiffLineCounts(preview.value.patch) : undefined)
const showDetailExtras = computed(() =>
  !!selected.value && (
    !!detailError.value
    || reading.value
    || !!selected.value.body
    || (!base.value && selected.value.parents.length > 1)
  ),
)
const actionOpen = ref(false), actionKind = ref<GitBranchAction['kind']>('create'), branchName = ref(''), startPoint = ref(''), targetRef = ref('')
const actionTitle = computed(() => ({ create: t('新建分支'), switch: t('切换分支'), delete: t('删除分支') })[actionKind.value])
const plan = ref<GitBranchPlan | null>(null), actionError = ref(''), actionBusy = ref(false), notice = ref('')
const toast = useAppToast()
const unsaved = computed(() => repository.value ? workspaceDirtyFiles(repository.value.root, props.sessions) : [])
const remoteOpen = ref(false)
const syncing = ref(false)
const pushOpen = ref(false), pushLoading = ref(false), pushState = ref<GitRemoteState | null>(null), pushSourceRef = ref(''), pushRemote = ref(''), pushTarget = ref('')
const prOpen = ref(false), prInitialRef = ref('')
const cannotWrite = computed(() => loading.value || stale.value || actionBusy.value || syncing.value || !!props.session?.archived || !!props.session && ['starting','running','awaiting','stopping'].includes(props.session.state))
const activeLocalBranch = computed(() => {
  const repo = repository.value
  if (!repo?.isGit) return null
  if (branch.value && !branch.value.remote) return branch.value
  if (repo.currentRef) return repo.branches.find(item => !item.remote && item.ref === repo.currentRef) ?? null
  return null
})
const canQuickSwitch = computed(() => !!branch.value && !branch.value.remote && branch.value.ref !== repository.value?.currentRef)
const canQuickDelete = computed(() => canQuickSwitch.value)
const canQuickSync = computed(() => !!repository.value?.isGit && !loading.value && !actionBusy.value && !syncing.value && !props.session?.archived && !(props.session && ['starting', 'running', 'awaiting', 'stopping'].includes(props.session.state)))
const canQuickPush = computed(() => !!activeLocalBranch.value && !cannotWrite.value && !pushLoading.value)
const canQuickPr = computed(() => !!activeLocalBranch.value && !!props.session && workspaceProjectId(props.session.id) === null && !loading.value && !actionBusy.value && !syncing.value && !props.session.archived)
let actionGeneration = 0
let generation = 0, detailGeneration = 0, patchGeneration = 0, checking = false, timer: ReturnType<typeof setInterval> | undefined, skeletonTimer: ReturnType<typeof setTimeout> | undefined
function clearSkeletonTimer() {
  if (skeletonTimer) { clearTimeout(skeletonTimer); skeletonTimer = undefined }
}
function scheduleSkeleton(immediate: boolean) {
  clearSkeletonTimer()
  if (immediate) {
    showSkeleton.value = true
  } else {
    skeletonTimer = setTimeout(() => {
      skeletonTimer = undefined
      if (loading.value) showSkeleton.value = true
    }, 140)
  }
}
function api() { if (!window.desktop) throw new Error(t('请在桌面应用中查看 Git 历史。')); return window.desktop }
function failure(value: unknown) { return value instanceof Error ? value.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('Git 历史读取失败。') }
function clearDetail() { detailGeneration++; patchGeneration++; selected.value = null; comparison.value = null; preview.value = null; selectedPath.value = ''; detailError.value = ''; reading.value = false; patchLoading.value = false; bodyOpen.value = false }
async function refresh() {
  const id = props.session?.id, seq = ++generation; if (!id) return
  clearDetail(); loading.value = true; error.value = ''
  scheduleSkeleton(!commits.value.length)
  try {
    const value = await api().gitRepository(id); if (seq !== generation) return
    repository.value = value; stale.value = false
    if (selectedRef.value !== 'ALL' && !value.branches.some(branch => branch.ref === selectedRef.value) && !(value.tags ?? []).some(tag => tag.ref === selectedRef.value)) selectedRef.value = value.currentRef && value.branches.some(branch => branch.ref === value.currentRef) ? value.currentRef : 'HEAD'
    await load(false)
  } catch (value) { if (seq === generation) { error.value = failure(value); stale.value = true } }
  finally {
    if (seq === generation) {
      clearSkeletonTimer()
      showSkeleton.value = false
      loading.value = false
    }
  }
}
async function load(more = false) {
  const id = props.session?.id, repo = repository.value, selectedTip = tip.value ?? null, seq = generation
  if (!more) { clearDetail() }
  if (!id || !repo?.isGit || !canLoadHistory.value || stale.value) {
    if (!more) {
      clearSkeletonTimer()
      showSkeleton.value = false
      commits.value = []
      nextOffset.value = null
      tracking.value = null
      capped.value = false
    }
    return
  }
  if (more) {
    if (loading.value || loadingMore.value) return
    loadingMore.value = true
  } else {
    loading.value = true
    scheduleSkeleton(!commits.value.length)
  }
  error.value = ''
  try {
    const value = await api().gitLog(id, { ref: selectedRef.value, tip: selectedTip, revision: repo.revision, offset: more ? nextOffset.value ?? 0 : 0, ...applied.value })
    if (seq !== generation) return
    commits.value = more ? [...commits.value, ...value.commits] : value.commits
    nextOffset.value = value.nextOffset
    capped.value = value.capped
    if (!more || value.tracking !== null) tracking.value = value.tracking
    if (!more) virtualList.value?.scrollToOffset(0)
  } catch (value) {
    if (seq === generation) {
      if (!more) { commits.value = []; nextOffset.value = null; tracking.value = null; capped.value = false }
      error.value = failure(value)
      stale.value = /已变化|正在变化/.test(error.value)
    }
  } finally {
    if (seq === generation) {
      if (more) loadingMore.value = false
      else {
        clearSkeletonTimer()
        showSkeleton.value = false
        loading.value = false
      }
    }
  }
}
async function chooseBranch(ref: string) { if (stale.value || ref === selectedRef.value) return; generation++; selectedRef.value = ref; await load() }
async function inspectOutgoing(ref: string, commit: GitCommit) {
  const id = props.session?.id; remoteOpen.value = false; selectedRef.value = ref
  query.value = ''; path.value = ''; applied.value = { search: '', path: '' }
  const seq = generation + 1; await refresh()
  if (id === props.session?.id && seq === generation && !stale.value) await inspect(commit)
}
async function filter() { if (loading.value || stale.value) return; generation++; applied.value = { search: query.value.trim(), path: path.value }; await load() }
async function inspect(commit: GitCommit) {
  selected.value = commit; parent.value = commit.parents[0] ?? 'empty'; bodyOpen.value = false
  await compare()
}
async function compare() {
  const id = props.session?.id, commit = selected.value, seq = ++detailGeneration
  patchGeneration++; preview.value = null; selectedPath.value = ''; comparison.value = null; detailError.value = ''; patchLoading.value = false
  if (!id || !commit) return
  reading.value = true
  const from = base.value?.oid ?? (parent.value === 'empty' ? null : parent.value)
  try {
    const value = await api().gitComparison(id, from, commit.oid)
    if (seq === detailGeneration) {
      comparison.value = value
      if (value.files[0]) void selectFile(value.files[0].path)
    }
  }
  catch (value) { if (seq === detailGeneration) detailError.value = failure(value) }
  finally { if (seq === detailGeneration) reading.value = false }
}
async function selectFile(path: string) {
  const id = props.session?.id, value = comparison.value, seq = ++patchGeneration
  if (!id || !value) return
  selectedPath.value = path; preview.value = null; detailError.value = ''; patchLoading.value = true
  try { const patch = await api().gitHistoryPatch(id, value.from, value.to, path); if (seq === patchGeneration) preview.value = patch }
  catch (value) { if (seq === patchGeneration) detailError.value = failure(value) }
  finally { if (seq === patchGeneration) patchLoading.value = false }
}
async function loadHistoryContext(): Promise<string[] | null> {
  const id = props.session?.id, value = comparison.value, filePath = selectedPath.value
  if (!id || !value || !filePath) return null
  const entry = value.files.find(item => item.path === filePath)
  const targetOid = entry?.status === 'D' ? value.from : value.to
  if (!targetOid) return null
  const file = await api().gitHistoryFile(id, targetOid, filePath)
  if (file.binary || file.truncated) return null
  return splitSourceLines(file.text)
}
function pinBase(commit: GitCommit | null = selected.value) {
  if (!commit) return
  base.value = commit
  if (selected.value && selected.value.oid !== commit.oid) void compare()
  else clearDetail()
}
function swapCompare() {
  if (!base.value || !selected.value || base.value.oid === selected.value.oid) return
  const prevBase = base.value
  base.value = selected.value
  selected.value = prevBase
  parent.value = prevBase.parents[0] ?? 'empty'
  void compare()
}
function clearBase() { base.value = null; if (selected.value) void compare() }
async function fileHistory() { if (!selectedPath.value) return; path.value = selectedPath.value; await filter() }
async function check() {
  if (!props.open || !props.session || document.hidden || !repository.value?.isGit || loading.value || checking || stale.value) return
  checking = true; const seq = generation
  try { const value = await api().gitRepository(props.session.id); if (seq === generation && value.revision !== repository.value?.revision) stale.value = true }
  catch { if (seq === generation) stale.value = true }
  finally { checking = false }
}
function beginCreate() {
  if (cannotWrite.value) return
  actionGeneration++; actionKind.value = 'create'; branchName.value = ''; startPoint.value = selected.value?.oid ?? tip.value ?? ''; actionError.value = ''; plan.value = null; actionOpen.value = true
}
async function syncRemote() {
  const id = props.session?.id
  if (!id || !canQuickSync.value) return
  syncing.value = true; error.value = ''; notice.value = ''
  try {
    const mode = unsaved.value.length ? 'fetch' : 'pull'
    const result = await api().gitSync(id, mode)
    notice.value = unsaved.value.length
      ? t('检测到未保存文件，仅获取远程引用，未更新本地工作目录。')
      : result.message
    toast.notify({
      title: result.status === 'updated' ? t('已同步远程最新代码') : result.status === 'up-to-date' ? t('代码已是最新') : t('已获取远程最新记录'),
      description: notice.value,
      tone: result.status === 'diverged' || result.status === 'blocked' ? 'info' : 'success',
      duration: 4500,
    })
    if (result.workspaceChanged) emit('workspaceChanged', result.root)
    await refresh()
  } catch (cause) {
    error.value = failure(cause)
  } finally {
    syncing.value = false
  }
}
async function beginQuickPush() {
  const id = props.session?.id, target = activeLocalBranch.value
  if (!id || !target || !canQuickPush.value) return
  pushLoading.value = true; error.value = ''
  try {
    const state = await api().gitRemotes(id)
    if (!state.remotes.length) {
      remoteOpen.value = true
      return
    }
    let remote = state.remotes[0]?.name ?? ''
    let remoteRef = target.ref
    if (target.upstream?.startsWith('refs/remotes/')) {
      const rest = target.upstream.slice('refs/remotes/'.length)
      const slash = rest.indexOf('/')
      if (slash > 0) {
        const remoteName = rest.slice(0, slash)
        const branchPart = rest.slice(slash + 1)
        if (state.remotes.some(item => item.name === remoteName)) {
          remote = remoteName
          if (branchPart) remoteRef = `refs/heads/${branchPart}`
        }
      }
    }
    pushState.value = state
    pushSourceRef.value = target.ref
    pushRemote.value = remote
    pushTarget.value = remoteRef
    pushOpen.value = true
  } catch (cause) {
    error.value = failure(cause)
  } finally {
    pushLoading.value = false
  }
}
function beginQuickPr() {
  const target = activeLocalBranch.value
  if (!target || !canQuickPr.value) return
  prInitialRef.value = target.ref
  prOpen.value = true
}
async function quickPushFinished() {
  await refresh()
}
async function beginSwitch() {
  if (!branch.value || branch.value.remote || cannotWrite.value) return
  actionGeneration++; actionKind.value = 'switch'; targetRef.value = branch.value.ref; actionError.value = ''; plan.value = null; actionOpen.value = true
  await prepare()
}
async function beginDelete() {
  if (!branch.value || branch.value.remote || cannotWrite.value) return
  actionGeneration++; actionKind.value = 'delete'; targetRef.value = branch.value.ref; actionError.value = ''; plan.value = null; actionOpen.value = true
  await prepare()
}
async function prepare() {
  const id = props.session?.id, repo = repository.value, seq = actionGeneration
  if (!id || !repo || actionBusy.value) return
  plan.value = null; actionError.value = ''
  if (actionKind.value === 'switch' && unsaved.value.length) { actionError.value = t('有未保存的文件，请先保存或放弃修改：{0}', { 0: unsaved.value.map(file => file.path).join('、') }); return }
  const action: GitBranchAction = actionKind.value === 'create' ? { kind: 'create', name: branchName.value.trim(), startPoint: startPoint.value } : { kind: actionKind.value, ref: targetRef.value }
  actionBusy.value = true
  try { const value = await api().prepareGitBranch(id, action, repo.revision); if (seq === actionGeneration) plan.value = value }
  catch (value) { if (seq === actionGeneration) actionError.value = failure(value) }
  finally { if (seq === actionGeneration) actionBusy.value = false }
}
async function apply() {
  const id = props.session?.id, value = plan.value, seq = actionGeneration
  if (!id || !value || actionBusy.value) return
  if (value.action.kind === 'delete' && (!value.deletion || value.deletion.blocked)) return
  if (value.action.kind === 'switch' && unsaved.value.length) { actionError.value = t('出现了未保存文件，请先保存或放弃修改，再重新检查。'); plan.value = null; return }
  actionBusy.value = true; actionError.value = ''; plan.value = null
  try {
    const result = await api().applyGitBranch(id, value.id)
    if (seq !== actionGeneration) return
    notice.value = `${result.message} ${result.ref.replace('refs/heads/', '')} · ${result.oid.slice(0, 12)}`
    selectedRef.value = result.kind === 'delete' ? value.fromRef ?? 'HEAD' : result.ref; actionOpen.value = false; await refresh()
  } catch (cause) { if (seq === actionGeneration) { actionError.value = failure(cause); stale.value = true } }
  finally {
    if (value.action.kind === 'switch') emit('workspaceChanged', value.root)
    if (seq === actionGeneration) actionBusy.value = false
  }
}
async function recheckDeletion() { const seq = actionGeneration; await refresh(); if (seq === actionGeneration && !stale.value) await prepare() }
async function recheck() { if (actionBusy.value) return; if (stale.value) await refresh(); if (!stale.value) await prepare() }
watch(branchName, () => { plan.value = null })
watch(actionOpen, open => { if (!open && !actionBusy.value) { actionGeneration++; plan.value = null } })
watch([() => props.open, () => props.session?.id], () => {
  remoteOpen.value = false
  syncing.value = false
  pushOpen.value = false; pushLoading.value = false; pushState.value = null; prOpen.value = false
  actionGeneration++; actionOpen.value = false; actionBusy.value = false; plan.value = null; actionError.value = ''; notice.value = ''
  generation++; clearSkeletonTimer(); showSkeleton.value = false; clearDetail(); repository.value = null; selectedRef.value = 'HEAD'; base.value = null; branchSearch.value = ''; query.value = ''; path.value = ''; applied.value = { search: '', path: '' }; commits.value = []; stale.value = false; error.value = ''; loading.value = false; loadingMore.value = false
  if (props.open) void refresh()
}, { immediate: true })
onMounted(() => { timer = setInterval(() => void check(), 5000); window.addEventListener('focus', check) })
onUnmounted(() => { generation++; actionGeneration++; clearSkeletonTimer(); clearDetail(); branchesResizeObserver?.disconnect(); commitsResizeObserver?.disconnect(); if (timer) clearTimeout(timer); window.removeEventListener('focus', check) })
</script>
<template>
  <PanelFrame :embedded="embedded" :inline="embedded" :open="open" :title="t('分支与历史')" description="" side="right" class="git-history-panel" @update:open="emit('update:open', $event)">
    <div class="git-history-workspace">
      <header class="git-toolbar history-toolbar">
        <div class="history-toolbar-title">
          <div v-if="scope" class="change-scope-pill history-scope-pill">
            <BSelectButton class="change-scope-select" :model-value="scope" :options="scopeOptions" :label="t('变更范围')" @update:model-value="changeScope" />
            <span v-if="repository?.isGit" class="history-scope-branch">
              <GitBranch class="history-toolbar-icon" aria-hidden="true" />
              <strong>{{ repository.currentRef?.replace('refs/heads/', '') || (repository.head ? t('分离 HEAD') : 'Git') }}</strong>
            </span>
          </div>
          <template v-else>
            <GitBranch class="history-toolbar-icon" aria-hidden="true" />
            <strong>{{ repository?.currentRef?.replace('refs/heads/', '') || (repository?.head ? t('分离 HEAD') : 'Git') }}</strong>
          </template>
          <span v-if="repoName" class="history-repo-name" :title="repoPath">{{ repoName }}</span>
        </div>
        <div class="history-toolbar-actions">
          <BButton v-if="canQuickSwitch" variant="ghost" size="sm" :disabled="cannotWrite" @click="beginSwitch">
            <ArrowLeftRight aria-hidden="true" />{{ t('切换分支') }}
          </BButton>
          <BButton v-if="canQuickDelete" variant="ghost" size="sm" class="history-danger-btn" :disabled="cannotWrite" @click="beginDelete">
            <Trash2 aria-hidden="true" />{{ t('删除分支') }}
          </BButton>
          <ActionButton variant="ghost" size="sm" :label="t('同步远程最新代码')" :disabled="!canQuickSync" @click="syncRemote">
            <BSpinner v-if="syncing" size="sm" :label="t('正在同步')" />
            <Download v-else aria-hidden="true" />{{ syncing ? t('同步中…') : t('同步') }}
          </ActionButton>
          <ActionButton v-if="activeLocalBranch" variant="ghost" size="sm" :label="t('推送当前分支到远程')" :disabled="!canQuickPush" @click="beginQuickPush">
            <Upload aria-hidden="true" />{{ t('推送') }}
          </ActionButton>
          <ActionButton v-if="activeLocalBranch && session && workspaceProjectId(session.id) === null" variant="ghost" size="sm" :label="t('创建或关联 Pull Request')" :disabled="!canQuickPr" @click="beginQuickPr">
            <GitPullRequest aria-hidden="true" />PR
          </ActionButton>
          <ActionButton variant="ghost" size="sm" :label="t('查看远程配置与待推送提交')" :disabled="loading || actionBusy || !repository?.isGit" @click="remoteOpen = true">
            <Cloud aria-hidden="true" />{{ t('远程') }}
          </ActionButton>
          <BButton variant="ghost" size="sm" :disabled="cannotWrite || !(selected?.oid || tip || repository?.head)" @click="beginCreate">
            <GitBranchPlus aria-hidden="true" />{{ t('新建分支') }}
          </BButton>
          <ActionButton variant="ghost" size="sm" icon-only :label="t('刷新历史')" :disabled="loading || actionBusy || syncing" @click="refresh">
            <RefreshCw aria-hidden="true" />
          </ActionButton>
        </div>
      </header>
      <div v-if="notice || error || stale || repository?.shallow" class="history-banners">
        <p v-if="notice" role="status" class="git-notice">{{ notice }}</p>
        <p v-if="error" role="alert" class="inspection-error">{{ error }}</p>
        <p v-if="stale" role="status" class="muted">{{ t('分支或历史已变化，请刷新。当前比较仍绑定原提交 ID。') }}</p>
        <p v-if="repository?.shallow" class="muted">{{ t('浅克隆：仅显示本机已有历史，更早的父提交可能无法比较。') }}</p>
      </div>
      <div v-if="loading && !repository" class="history-layout" role="status" :aria-label="t('读取分支')">
        <aside class="history-branches-pane history-branches-skeleton" aria-hidden="true">
          <div v-for="width in ['56%', '72%', '64%', '48%', '78%', '60%', '68%']" :key="width" class="history-branch-skeleton-row">
            <BSkeleton shape="text" :lines="1" :style="{ width }" :label="t('读取分支')" />
          </div>
        </aside>
        <div class="history-main">
          <div class="history-commits-skeleton">
            <div v-for="(width, idx) in skeletonWidths" :key="idx" class="history-skeleton-row">
              <BSkeleton class="history-skeleton-dot" shape="circle" :label="t('加载提交节点')" />
              <div class="history-skeleton-body">
                <BSkeleton class="history-skeleton-title" shape="text" :lines="1" :style="{ width }" :label="t('加载提交说明')" />
                <BSkeleton class="history-skeleton-meta" shape="text" :lines="1" :label="t('加载提交信息')" />
              </div>
            </div>
          </div>
        </div>
      </div>
      <p v-else-if="repository && !repository.isGit" class="muted history-state-empty">{{ t('当前目录不属于 Git 仓库。') }}</p>
      <div v-else-if="repository?.isGit" class="history-layout">
        <aside class="history-branches-pane" :aria-label="t('Git 分支与标签栏')">
          <div class="history-branches-search">
            <BSearchField v-model="branchSearch" :label="t('筛选分支或标签')" hidden-label :placeholder="t('筛选分支或标签')" />
          </div>
          <div ref="branchesViewport" class="history-branches-viewport">
            <BVirtualList
              class="history-branches-virtual"
              :label="t('Git 分支与标签')"
              :items="virtualSidebarItems"
              :item-height="SIDEBAR_ROW_HEIGHT"
              :height="branchesHeight"
              :overscan="8"
              :selected-id="selectedRef"
              @select="selectSidebarRow"
            >
              <template #item="{ index }">
                <div
                  v-if="sidebarRows[index]?.kind === 'heading'"
                  class="history-branch-heading"
                >
                  <span>{{ sidebarRows[index]!.label }}</span>
                  <small v-if="sidebarRows[index]!.kind === 'heading' && sidebarRows[index]!.count !== undefined" class="history-branch-group-count">{{ sidebarRows[index]!.count }}</small>
                </div>
                <p
                  v-else-if="sidebarRows[index]?.kind === 'empty'"
                  class="muted history-branch-empty"
                >{{ sidebarRows[index]!.label }}</p>
                <div
                  v-else-if="sidebarRows[index]?.kind === 'all'"
                  class="history-branch history-branch-all"
                >
                  <GitGraph class="history-branch-icon" aria-hidden="true" />
                  <span class="history-branch-name">{{ sidebarRows[index]!.label }}</span>
                  <small v-if="sidebarRows[index]!.count" class="history-branch-badge">{{ sidebarRows[index]!.count }}</small>
                </div>
                <div
                  v-else-if="sidebarRows[index]?.kind === 'head'"
                  class="history-branch history-branch-head"
                >
                  <GitCommitHorizontal class="history-branch-icon" aria-hidden="true" />
                  <span class="history-branch-name">{{ sidebarRows[index]!.label }}</span>
                  <code class="history-branch-sha">{{ sidebarRows[index]!.sha }}</code>
                </div>
                <div
                  v-else-if="sidebarRows[index]?.kind === 'branch'"
                  class="history-branch"
                  :title="sidebarRows[index]!.label"
                >
                  <GitBranch class="history-branch-icon" aria-hidden="true" />
                  <span class="history-branch-name">{{ sidebarRows[index]!.label }}</span>
                  <small v-if="sidebarRows[index]!.current" class="history-branch-badge history-branch-current">{{ t('当前') }}</small>
                  <small v-else-if="sidebarRows[index]!.worktree" class="history-branch-badge">{{ t('其他工作副本') }}</small>
                </div>
                <div
                  v-else-if="sidebarRows[index]?.kind === 'tag'"
                  class="history-branch"
                  :title="sidebarRows[index]!.title"
                >
                  <Tag class="history-branch-icon" aria-hidden="true" />
                  <span class="history-branch-name">{{ sidebarRows[index]!.label }}</span>
                  <code class="history-branch-sha">{{ sidebarRows[index]!.sha }}</code>
                </div>
              </template>
            </BVirtualList>
          </div>
        </aside>
        <div class="history-main">
          <div v-if="showBranchDetail && branch" class="history-branch-detail">
            <div v-if="branch.upstream || extraWorktrees.length" class="history-branch-detail-meta">
              <span v-if="branch.upstream" class="history-upstream">
                {{ t('上游') }} {{ branch.upstream.replace(/^refs\/(heads|remotes)\//, '') }}{{ !branch.upstreamOid ? t('（本机引用已不存在）') : '' }}<template v-if="tracking"> {{ t('· 领先') }} {{ tracking.ahead }} {{ t('/ 落后') }} {{ tracking.behind }}</template>
              </span>
              <code v-for="directory in extraWorktrees" :key="directory" class="history-worktree-path" :title="directory">{{ directory }}</code>
            </div>
          </div>
          <div v-else-if="selectedTag?.message && selectedTag.message.trim() !== selectedTag.name.trim()" class="history-branch-detail">
            <div class="history-branch-detail-meta">
              <strong>{{ selectedTag.name }}</strong>
              <span class="muted">{{ selectedTag.message }}</span>
            </div>
          </div>
          <div class="history-filters">
            <BSearchField v-model="query" :label="t('搜索提交说明')" hidden-label :placeholder="t('搜索提交说明')" :maxlength="200" @search="filter" />
            <BTextField v-model="path" :label="t('历史文件路径')" hidden-label :placeholder="t('文件路径（可选）')" :maxlength="4096" @keydown.enter="filter" />
            <BButton variant="secondary" size="sm" class="history-query-btn" :disabled="loading || stale" @click="filter">{{ t('查询历史') }}</BButton>
          </div>
          <div v-if="applied.path" class="history-chip-bar history-file-filter">
            <span class="muted">{{ t('文件历史：') }}<code>{{ applied.path }}</code></span>
            <BButton variant="ghost" size="sm" :disabled="loading || stale" @click="path = ''; filter()">{{ t('清除路径') }}</BButton>
          </div>
          <div v-if="base" class="history-chip-bar history-base">
            <div class="history-compare-route">
              <span class="history-compare-endpoint" :title="`${base.oid.slice(0, 12)} · ${base.subject || t('（无提交说明）')}`">
                <small class="history-compare-role" data-role="base">{{ t('起点') }}</small>
                <code>{{ base.oid.slice(0, 7) }}</code>
                <span class="history-compare-subject">{{ base.subject || t('（无提交说明）') }}</span>
              </span>
              <ArrowRight class="history-compare-arrow" aria-hidden="true" />
              <span
                v-if="selected && selected.oid !== base.oid"
                class="history-compare-endpoint"
                :title="`${selected.oid.slice(0, 12)} · ${selected.subject || t('（无提交说明）')}`"
              >
                <small class="history-compare-role" data-role="target">{{ t('终点') }}</small>
                <code>{{ selected.oid.slice(0, 7) }}</code>
                <span class="history-compare-subject">{{ selected.subject || t('（无提交说明）') }}</span>
              </span>
              <span v-else class="muted history-compare-hint">{{ t('点击下方任意提交作为终点') }}</span>
            </div>
            <div class="history-compare-actions">
              <BButton v-if="selected && selected.oid !== base.oid" variant="ghost" size="sm" @click="swapCompare"><ArrowLeftRight aria-hidden="true" />{{ t('交换') }}</BButton>
              <BButton variant="ghost" size="sm" @click="clearBase">{{ t('取消比较') }}</BButton>
            </div>
          </div>
          <div class="history-workbench-body" :data-has-detail="!!selected || undefined">
            <div class="history-commits-pane">
              <div ref="commitsViewport" class="history-commits-viewport">
                <div v-if="showSkeleton" class="history-commits-skeleton" role="status" :aria-label="t('正在加载提交历史')">
                  <div v-for="(width, idx) in skeletonWidths" :key="idx" class="history-skeleton-row">
                    <BSkeleton class="history-skeleton-dot" shape="circle" :label="t('加载提交节点')" />
                    <div class="history-skeleton-body">
                      <BSkeleton class="history-skeleton-title" shape="text" :lines="1" :style="{ width }" :label="t('加载提交说明')" />
                      <BSkeleton class="history-skeleton-meta" shape="text" :lines="1" :label="t('加载提交信息')" />
                    </div>
                  </div>
                </div>
                <BVirtualList
                  v-else
                  ref="virtualList"
                  class="history-commits-virtual"
                  :label="t('提交历史')"
                  :items="virtualCommitItems"
                  :item-height="COMMIT_ROW_HEIGHT"
                  :height="commitsHeight"
                  :overscan="6"
                  :selected-id="selected?.oid ?? ''"
                  @select="selectVirtualCommit"
                  @reach-end="onReachEnd"
                >
                  <template #item="{ index }">
                    <div
                      v-if="commitRows[index]"
                      class="history-commit-row"
                      :data-selected="selected?.oid === commitRows[index]!.commit.oid || undefined"
                      :data-graph="commitRows[index]!.graph ? true : undefined"
                    >
                      <span
                        v-if="commitRows[index]!.graph"
                        class="history-graph-cell"
                        :style="{ width: `${commitRows[index]!.graph!.width}px` }"
                        aria-hidden="true"
                      >
                        <span
                          v-for="(seg, idx) in commitRows[index]!.graph!.topStraight"
                          :key="`ts-${idx}`"
                          class="history-graph-line history-graph-line-top"
                          :style="{ left: `${seg.x}px`, background: seg.color }"
                        />
                        <span
                          v-for="(seg, idx) in commitRows[index]!.graph!.bottomStraight"
                          :key="`bs-${idx}`"
                          class="history-graph-line history-graph-line-bottom"
                          :style="{ left: `${seg.x}px`, background: seg.color }"
                        />
                        <svg
                          v-if="commitRows[index]!.graph!.topCurved.length"
                          class="history-graph-svg history-graph-top"
                          :width="commitRows[index]!.graph!.width"
                          height="20"
                          :viewBox="`0 0 ${commitRows[index]!.graph!.width} 20`"
                        >
                          <path
                            v-for="(edge, idx) in commitRows[index]!.graph!.topCurved"
                            :key="`tc-${idx}`"
                            :d="edge.d"
                            :stroke="edge.color"
                            fill="none"
                            stroke-width="1.75"
                            stroke-linecap="butt"
                          />
                        </svg>
                        <svg
                          v-if="commitRows[index]!.graph!.bottomCurved.length"
                          class="history-graph-svg history-graph-bottom"
                          :width="commitRows[index]!.graph!.width"
                          height="38"
                          :viewBox="`0 0 ${commitRows[index]!.graph!.width} 38`"
                        >
                          <path
                            v-for="(edge, idx) in commitRows[index]!.graph!.bottomCurved"
                            :key="`bc-${idx}`"
                            :d="edge.d"
                            :stroke="edge.color"
                            fill="none"
                            stroke-width="1.75"
                            stroke-linecap="butt"
                          />
                        </svg>
                        <span
                          class="history-graph-node"
                          :data-kind="commitRows[index]!.graph!.nodeKind"
                          :style="{
                            left: `${commitRows[index]!.graph!.nodeX}px`,
                            '--node-color': commitRows[index]!.graph!.nodeColor,
                          }"
                        />
                      </span>
                      <span class="history-commit-body">
                        <span class="history-commit-top">
                          <strong :title="commitRows[index]!.commit.subject || t('（无提交说明）')">{{ commitRows[index]!.commit.subject || t('（无提交说明）') }}</strong>
                          <span
                            v-if="commitRows[index]!.shownRefs.length || commitRows[index]!.isMerge || base?.oid === commitRows[index]!.commit.oid || (base && selected?.oid === commitRows[index]!.commit.oid)"
                            class="history-commit-badges"
                          >
                            <small v-if="base?.oid === commitRows[index]!.commit.oid" class="history-compare-tag" data-role="base">{{ t('起点') }}</small>
                            <small v-else-if="base && selected?.oid === commitRows[index]!.commit.oid" class="history-compare-tag" data-role="target">{{ t('终点') }}</small>
                            <span
                              v-for="badge in commitRows[index]!.shownRefs"
                              :key="badge.key"
                              class="history-ref-pill"
                              :data-kind="badge.kind"
                              :title="badge.worktree ? t('{0}（其他工作副本）', { 0: badge.label }) : badge.label"
                            ><Tag v-if="badge.kind === 'tag'" class="history-ref-pill-icon" aria-hidden="true" />{{ badge.label }}</span>
                            <span
                              v-if="commitRows[index]!.overflowCount"
                              class="history-ref-pill"
                              data-kind="overflow"
                              :title="commitRows[index]!.overflowTitle"
                            >+{{ commitRows[index]!.overflowCount }}</span>
                            <small v-if="commitRows[index]!.isMerge" class="history-merge-tag">{{ t('合并') }}</small>
                          </span>
                        </span>
                        <span class="history-commit-meta">
                          <code class="history-commit-sha">{{ commitRows[index]!.shortOid }}</code>
                          <span>{{ commitRows[index]!.commit.author }}</span>
                          <span class="history-commit-time">{{ commitRows[index]!.dateText }}</span>
                        </span>
                      </span>
                      <button
                        v-if="!base"
                        type="button"
                        class="history-pin-base"
                        @click.stop="pinBase(commitRows[index]!.commit)"
                      >{{ t('设为比较起点') }}</button>
                    </div>
                  </template>
                  <template #empty>
                    <p v-if="!loading" class="muted history-empty">{{ canLoadHistory ? t('没有匹配的提交。') : t('当前仓库尚无提交。') }}</p>
                  </template>
                </BVirtualList>
              </div>
              <div v-if="loadingMore || capped" class="history-pagination">
                <BSpinner v-if="loadingMore" :label="t('读取更早提交')" size="sm" />
                <p v-if="capped" class="muted">{{ t('已显示 10000 条，请缩小查询范围。') }}</p>
              </div>
            </div>
            <section v-if="selected" class="history-detail" :aria-label="t('提交详情')">
              <div v-if="showDetailExtras" class="history-detail-head">
                <BDisclosureGroup v-if="selected.body" v-model:open="bodyOpen" :label="t('完整提交说明')" variant="plain">
                  <p class="history-body">{{ selected.body }}</p>
                </BDisclosureGroup>
                <BSelectButton v-if="!base && selected.parents.length > 1" v-model="parent" :label="t('比较父提交')" :options="selected.parents.map((id, index) => ({ value: id, label: t('父提交 {0} · {1}', { 0: index + 1, 1: id.slice(0, 12) }) }))" @update:model-value="compare" />
                <p v-if="detailError" role="alert" class="inspection-error">{{ detailError }}</p>
              </div>
              <ChangeDiffSkeleton v-if="reading && !comparison" variant="panel" :label="t('读取版本差异')" />
              <div v-else-if="comparison" class="history-comparison">
                <div class="history-files" :aria-label="t('历史改动文件')">
                  <ChangeFileTree
                    v-if="comparison.files.length"
                    :files="comparison.files"
                    :selected="selectedPath"
                    @select="selectFile"
                  />
                  <p v-else class="muted history-empty">{{ t('两个版本没有文件差异。') }}</p>
                </div>
                <div class="history-diff">
                  <div v-if="selectedPath" class="history-diff-heading">
                    <span class="history-diff-file" :title="selectedPath">
                      <FileEntryIcon :path="selectedPath" />
                      <code>{{ selectedPath }}</code>
                    </span>
                    <span v-if="diffCounts" class="history-diff-counts">
                      <span v-if="diffCounts.additions" class="git-additions">+{{ diffCounts.additions }}</span>
                      <span v-if="diffCounts.deletions" class="git-deletions">−{{ diffCounts.deletions }}</span>
                    </span>
                    <div class="history-diff-actions">
                      <BButton variant="ghost" size="sm" :disabled="loading || stale" @click="fileHistory">{{ t('此文件历史') }}</BButton>
                      <ActionButton variant="ghost" size="sm" icon-only :label="t('关闭提交详情')" @click="clearDetail">
                        <X aria-hidden="true" />
                      </ActionButton>
                    </div>
                  </div>
                  <ChangeDiffSkeleton v-if="patchLoading" variant="diff" :label="t('读取文件差异')" />
                  <BScrollArea v-else-if="preview" :label="t('历史文件差异')" class="history-diff-scroll">
                    <WorkspaceReviewDiff
                      :rows="rows"
                      :file-path="selectedPath"
                      :selection="null"
                      :reference-rows="[]"
                      :reviewable="false"
                      :load-context="loadHistoryContext"
                    />
                  </BScrollArea>
                  <p v-if="preview?.truncated" class="muted history-diff-note">{{ t('差异过长，已截断显示。') }}</p>
                  <div v-if="!selectedPath" class="history-state-empty">
                    <span>{{ t('选择文件查看版本差异。') }}</span>
                    <ActionButton variant="ghost" size="sm" icon-only :label="t('关闭提交详情')" @click="clearDetail">
                      <X aria-hidden="true" />
                    </ActionButton>
                  </div>
                </div>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  </PanelFrame>
  <GitRemotePanel v-if="session" v-model:open="remoteOpen" :session="session" :initial-ref="selectedRef === 'ALL' || selectedTag ? (repository?.currentRef ?? 'HEAD') : selectedRef" @inspect="inspectOutgoing" />
  <GitPushPanel v-if="session && pushState" v-model:open="pushOpen" :session="session" :state="pushState" :source-ref="pushSourceRef" :initial-remote="pushRemote" :initial-target="pushTarget" @finished="quickPushFinished" />
  <PullRequestPanel v-if="session && workspaceProjectId(session.id) === null" v-model:open="prOpen" :session="session" :initial-ref="prInitialRef" />
  <BSheet v-model:open="actionOpen" :title="actionTitle" description="" class="branch-operation">
    <div class="branch-operation-content">
      <p v-if="actionError" role="alert" class="inspection-error">{{ actionError }}</p>
      <section v-if="actionKind === 'create'" class="sheet-card">
        <BTextField v-model="branchName" :label="t('分支名称')" placeholder="feature/my-change" :maxlength="240" :disabled="actionBusy" />
        <dl class="sheet-kv-grid">
          <div class="sheet-kv-wide"><dt>{{ t('起点提交') }}</dt><dd><code class="history-oid-chip">{{ startPoint }}</code></dd></div>
        </dl>
        <p class="muted">{{ t('创建本地分支，当前工作目录保持原分支，需要时再切换。') }}</p>
      </section>
      <section v-else-if="actionKind === 'switch'" class="sheet-card">
        <div class="sheet-context-bar">
          <span class="muted">{{ t('切换到') }}</span>
          <strong>{{ targetRef.replace('refs/heads/', '') }}</strong>
        </div>
        <p v-if="unsaved.length" class="inspection-error">{{ t('有') }} {{ unsaved.length }} {{ t('个未保存文件。') }}</p>
      </section>
      <section v-else class="sheet-card">
        <div class="sheet-context-bar">
          <span class="muted">{{ t('本地分支') }}</span>
          <span class="branch-operation-target">
            <strong>{{ targetRef.replace('refs/heads/', '') }}</strong>
            <code v-if="plan?.deletion" class="history-oid-chip" :title="plan.targetOid">{{ plan.targetOid.slice(0, 7) }}</code>
          </span>
        </div>
        <p class="muted">{{ t('仅删除本地分支，不会影响当前工作文件与远程分支。') }}</p>
        <template v-if="plan?.deletion">
          <p v-if="plan.deletion.blocked" role="alert" class="inspection-error">{{ plan.deletion.blocked }}</p>
          <p v-else role="status" class="sheet-pill" data-tone="success">
            {{ t('已全部合入') }} {{ plan.fromRef?.replace('refs/heads/', '') || t('当前分支') }}{{ t('，可安全删除') }}
          </p>
          <p v-if="plan.deletion.upstreamRef && (!plan.deletion.upstreamOid || plan.deletion.upstreamUnmergedCount)" class="muted">
            {{ t('上游') }} {{ plan.deletion.upstreamRef.replace(/^refs\/(heads|remotes)\//, '') }}<template v-if="plan.deletion.upstreamOid"> {{ t('· 尚未合入') }} {{ plan.deletion.upstreamUnmergedCount }} {{ t('个提交') }}</template><template v-else>{{ t('（本机引用不存在）') }}</template>
          </p>
          <BScrollArea v-if="plan.deletion.commits.length" :label="t('尚未合入的提交')" class="branch-operation-files">
            <div v-for="commit in plan.deletion.commits" :key="commit.oid">
              <code class="history-commit-sha">{{ commit.oid.slice(0, 7) }}</code>
              <span>{{ commit.subject || t('（无提交说明）') }}</span>
            </div>
          </BScrollArea>
          <p v-if="plan.deletion.unmergedCount > plan.deletion.commits.length" class="muted">{{ t('仅显示最近') }} {{ plan.deletion.commits.length }} {{ t('条，共') }} {{ plan.deletion.unmergedCount }} {{ t('条未合入提交。') }}</p>
        </template>
      </section>
      <div v-if="actionBusy" class="git-remote-loading"><BSpinner :label="t('正在处理分支')" size="sm" /></div>
      <section v-if="plan && !plan.deletion" class="sheet-card">
        <p class="pull-request-route"><code>{{ plan.fromRef?.replace('refs/heads/', '') || t('分离 HEAD') }} · {{ plan.fromOid.slice(0, 12) }}</code> → <code>{{ plan.targetRef.replace('refs/heads/', '') }} · {{ plan.targetOid.slice(0, 12) }}</code></p>
        <code class="muted">{{ plan.root }}</code>
        <template v-if="plan.action.kind === 'switch'">
          <p class="muted">{{ t('将更新') }} {{ plan.files.length }} {{ t('个文件。当前任务基线和原生会话保留；切换后需重新核对任务结果。') }}</p>
          <BScrollArea :label="t('分支切换文件')" class="branch-operation-files">
            <div v-for="file in plan.files" :key="file.path">
              <code>{{ file.path }}</code>
              <span class="sheet-pill">{{ file.status }}</span>
            </div>
          </BScrollArea>
        </template>
      </section>
    </div>
    <template #footer>
      <BButton :disabled="actionBusy" @click="actionOpen = false">{{ t('取消') }}</BButton>
      <BButton v-if="plan?.deletion?.blocked" variant="secondary" :disabled="actionBusy || loading" @click="recheckDeletion">{{ t('重新检查') }}</BButton>
      <BButton v-if="!plan" variant="primary" :disabled="actionBusy || loading || (actionKind === 'create' && !branchName.trim())" @click="recheck">{{ actionError ? t('重新检查') : t('检查分支') }}</BButton>
      <BButton v-else :variant="actionKind === 'delete' ? 'danger' : 'primary'" :disabled="actionBusy || !!plan.deletion?.blocked || (plan.action.kind === 'switch' && !!unsaved.length)" @click="apply">{{ actionKind === 'create' ? t('创建分支') : actionKind === 'delete' ? t('确认删除') : t('确认切换') }}</BButton>
    </template>
  </BSheet>
</template>
