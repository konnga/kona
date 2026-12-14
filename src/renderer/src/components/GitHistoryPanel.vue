<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { BButton, BDisclosureGroup, BScrollArea, BSearchField, BSelectButton, BSheet, BSpinner, BTextField } from '@buddy-ui/vue'
import { Cloud, GitBranch, GitBranchPlus, GitCommitHorizontal, RefreshCw, X } from '@lucide/vue'
import ActionButton from './ActionButton.vue'
import PanelFrame from './PanelFrame.vue'
import GitRemotePanel from './GitRemotePanel.vue'
import type { WorkspaceContext } from '../../../shared/workspace'
import type { GitCommit, GitComparison, GitHistoryPatch, GitLogPage, GitRepository } from '../../../shared/git-history'
import type { GitBranchAction, GitBranchPlan } from '../../../shared/git-branches'
import { workspaceDirtyFiles } from '../file-drafts'
import { parseUnifiedDiff } from '../diff-review'
const props = defineProps<{ open: boolean; session: WorkspaceContext | null; sessions: WorkspaceContext[]; embedded?: boolean }>()
const emit = defineEmits<{ 'update:open': [value: boolean]; workspaceChanged: [root: string] }>()
const repository = ref<GitRepository | null>(null), selectedRef = ref('HEAD'), branchSearch = ref('')
const query = ref(''), path = ref(''), applied = ref({ search: '', path: '' })
const commits = ref<GitCommit[]>([]), nextOffset = ref<number | null>(null), capped = ref(false), tracking = ref<GitLogPage['tracking']>(null)
const selected = ref<GitCommit | null>(null), parent = ref('empty'), base = ref<GitCommit | null>(null)
const comparison = ref<GitComparison | null>(null), preview = ref<GitHistoryPatch | null>(null), selectedPath = ref('')
const error = ref(''), detailError = ref(''), stale = ref(false), loading = ref(false), reading = ref(false), patchLoading = ref(false), bodyOpen = ref(false)
const branch = computed(() => repository.value?.branches.find(value => value.ref === selectedRef.value))
const tip = computed(() => selectedRef.value === 'HEAD' ? repository.value?.head : branch.value?.oid)
const repoPath = computed(() => repository.value?.root || props.session?.cwd || '')
const repoName = computed(() => repoPath.value.split(/[\\/]/).filter(Boolean).pop() || repoPath.value)
const extraWorktrees = computed(() => (branch.value?.worktrees ?? []).filter(directory => directory !== repository.value?.root))
const branchGroups = computed(() => [{ label: '本地分支', remote: false }, { label: '远程分支', remote: true }].map(group => ({ ...group, branches: repository.value?.branches.filter(branch => branch.remote === group.remote && branch.name.toLowerCase().includes(branchSearch.value.toLowerCase())) ?? [] })))
function formatCommitDate(value: string | number) {
  return new Date(value).toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
}
const rows = computed(() => parseUnifiedDiff(preview.value?.patch ?? ''))
const actionOpen = ref(false), actionKind = ref<GitBranchAction['kind']>('create'), branchName = ref(''), startPoint = ref(''), targetRef = ref('')
const actionTitle = computed(() => ({ create: '新建分支', switch: '切换分支', delete: '删除分支' })[actionKind.value])
const plan = ref<GitBranchPlan | null>(null), actionError = ref(''), actionBusy = ref(false), notice = ref('')
const unsaved = computed(() => repository.value ? workspaceDirtyFiles(repository.value.root, props.sessions) : [])
const remoteOpen = ref(false)
const cannotWrite = computed(() => loading.value || stale.value || actionBusy.value || !!props.session?.archived || !!props.session && ['starting','running','awaiting','stopping'].includes(props.session.state))
let actionGeneration = 0
let generation = 0, detailGeneration = 0, patchGeneration = 0, checking = false, timer: ReturnType<typeof setInterval> | undefined
function api() { if (!window.desktop) throw new Error('请在桌面应用中查看 Git 历史。'); return window.desktop }
function failure(value: unknown) { return value instanceof Error ? value.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : 'Git 历史读取失败。' }
function clearDetail() { detailGeneration++; patchGeneration++; selected.value = null; comparison.value = null; preview.value = null; selectedPath.value = ''; detailError.value = ''; reading.value = false; patchLoading.value = false; bodyOpen.value = false }
async function refresh() {
  const id = props.session?.id, seq = ++generation; if (!id) return
  clearDetail(); loading.value = true; error.value = ''
  try {
    const value = await api().gitRepository(id); if (seq !== generation) return
    repository.value = value; stale.value = false
    if (!value.branches.some(branch => branch.ref === selectedRef.value)) selectedRef.value = value.currentRef && value.branches.some(branch => branch.ref === value.currentRef) ? value.currentRef : 'HEAD'
    await load(false)
  } catch (value) { if (seq === generation) { error.value = failure(value); stale.value = true } }
  finally { if (seq === generation) loading.value = false }
}
async function load(more = false) {
  const id = props.session?.id, repo = repository.value, selectedTip = tip.value, seq = generation
  if (!more) { commits.value = []; nextOffset.value = null; tracking.value = null; capped.value = false; clearDetail() }
  if (!id || !repo?.isGit || !selectedTip || stale.value) return
  loading.value = true; error.value = ''
  try {
    const value = await api().gitLog(id, { ref: selectedRef.value, tip: selectedTip, revision: repo.revision, offset: more ? nextOffset.value ?? 0 : 0, ...applied.value })
    if (seq !== generation) return
    commits.value = more ? [...commits.value, ...value.commits] : value.commits; nextOffset.value = value.nextOffset; capped.value = value.capped; tracking.value = value.tracking
  } catch (value) { if (seq === generation) { error.value = failure(value); stale.value = /已变化|正在变化/.test(error.value) } }
  finally { if (seq === generation) loading.value = false }
}
async function chooseBranch(ref: string) { if (loading.value || stale.value) return; generation++; selectedRef.value = ref; await load() }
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
  try { const value = await api().gitComparison(id, from, commit.oid); if (seq === detailGeneration) comparison.value = value }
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
function pinBase() { if (!selected.value) return; base.value = selected.value; clearDetail() }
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
  if (actionKind.value === 'switch' && unsaved.value.length) { actionError.value = `有未保存的文件，请先保存或放弃修改：${unsaved.value.map(file => file.path).join('、')}`; return }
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
  if (value.action.kind === 'switch' && unsaved.value.length) { actionError.value = '出现了未保存文件，请先保存或放弃修改，再重新检查。'; plan.value = null; return }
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
  actionGeneration++; actionOpen.value = false; actionBusy.value = false; plan.value = null; actionError.value = ''; notice.value = ''
  generation++; clearDetail(); repository.value = null; selectedRef.value = 'HEAD'; base.value = null; branchSearch.value = ''; query.value = ''; path.value = ''; applied.value = { search: '', path: '' }; commits.value = []; stale.value = false; error.value = ''; loading.value = false
  if (props.open) void refresh()
}, { immediate: true })
onMounted(() => { timer = setInterval(() => void check(), 5000); window.addEventListener('focus', check) })
onUnmounted(() => { generation++; actionGeneration++; clearDetail(); if (timer) clearTimeout(timer); window.removeEventListener('focus', check) })
</script>
<template>
  <PanelFrame :embedded="embedded" :inline="embedded" :open="open" title="分支与历史" description="" side="right" class="git-history-panel" @update:open="emit('update:open', $event)">
    <div class="git-history-workspace">
      <header class="git-toolbar history-toolbar">
        <div class="history-toolbar-title">
          <GitBranch class="history-toolbar-icon" aria-hidden="true" />
          <strong>{{ repository?.currentRef?.replace('refs/heads/', '') || (repository?.head ? '分离 HEAD' : 'Git') }}</strong>
          <span v-if="repoName" class="history-repo-name" :title="repoPath">{{ repoName }}</span>
        </div>
        <div class="history-toolbar-actions">
          <BButton variant="ghost" size="sm" :disabled="loading || actionBusy || !repository?.isGit" @click="remoteOpen = true">
            <Cloud aria-hidden="true" />远程
          </BButton>
          <BButton variant="ghost" size="sm" :disabled="cannotWrite || !tip" @click="beginCreate">
            <GitBranchPlus aria-hidden="true" />新建分支
          </BButton>
          <ActionButton variant="ghost" size="sm" icon-only label="刷新历史" :disabled="loading || actionBusy" @click="refresh">
            <RefreshCw aria-hidden="true" />
          </ActionButton>
        </div>
      </header>
      <div v-if="notice || error || stale || repository?.shallow" class="history-banners">
        <p v-if="notice" role="status" class="git-notice">{{ notice }}</p>
        <p v-if="error" role="alert" class="inspection-error">{{ error }}</p>
        <p v-if="stale" role="status" class="muted">分支或历史已变化，请刷新。当前比较仍绑定原提交 ID。</p>
        <p v-if="repository?.shallow" class="muted">浅克隆：仅显示本机已有历史，更早的父提交可能无法比较。</p>
      </div>
      <div v-if="loading && !repository" class="history-state-empty"><BSpinner label="读取分支" /></div>
      <p v-else-if="repository && !repository.isGit" class="muted history-state-empty">当前目录不属于 Git 仓库。</p>
      <div v-else-if="repository?.isGit" class="history-layout">
        <aside class="history-branches-pane" aria-label="Git 分支栏">
          <div class="history-branches-search">
            <BSearchField v-model="branchSearch" label="筛选分支" hidden-label placeholder="筛选分支" />
          </div>
          <BScrollArea label="Git 分支" class="history-branches">
            <div class="history-branch-list">
              <BButton
                v-if="repository.head"
                variant="ghost"
                size="sm"
                class="history-branch history-branch-head"
                :data-selected="selectedRef === 'HEAD' || undefined"
                :disabled="loading || stale"
                @click="chooseBranch('HEAD')"
              >
                <GitCommitHorizontal class="history-branch-icon" aria-hidden="true" />
                <span class="history-branch-name">HEAD</span>
                <code class="history-branch-sha">{{ repository.head.slice(0, 7) }}</code>
              </BButton>
              <section
                v-for="group in branchGroups"
                :key="group.label"
                v-show="group.branches.length || branchSearch || !group.remote"
                class="history-branch-group"
                :aria-label="group.label"
              >
                <h3>{{ group.label }}</h3>
                <p v-if="!group.branches.length" class="muted history-branch-empty">没有匹配分支。</p>
                <BButton
                  v-for="item in group.branches"
                  :key="item.ref"
                  variant="ghost"
                  size="sm"
                  class="history-branch"
                  :aria-label="`查看分支 ${item.name}`"
                  :data-selected="selectedRef === item.ref || undefined"
                  :disabled="loading || stale"
                  @click="chooseBranch(item.ref)"
                >
                  <GitBranch class="history-branch-icon" aria-hidden="true" />
                  <span class="history-branch-name">{{ item.name }}</span>
                  <small v-if="item.ref === repository.currentRef" class="history-branch-badge history-branch-current">当前</small>
                  <small v-else-if="item.worktrees.length" class="history-branch-badge">其他工作副本</small>
                </BButton>
              </section>
            </div>
          </BScrollArea>
        </aside>
        <div class="history-main">
          <div v-if="branch" class="history-branch-detail">
            <div class="history-branch-detail-meta">
              <strong>{{ branch.name }}</strong>
              <code class="history-oid-chip">{{ branch.oid.slice(0, 12) }}</code>
              <span v-if="branch.upstream" class="history-upstream">
                上游 {{ branch.upstream.replace(/^refs\/(heads|remotes)\//, '') }}{{ !branch.upstreamOid ? '（本机引用已不存在）' : '' }}<template v-if="tracking"> · 领先 {{ tracking.ahead }} / 落后 {{ tracking.behind }}</template>
              </span>
              <code v-for="directory in extraWorktrees" :key="directory" class="history-worktree-path" :title="directory">{{ directory }}</code>
            </div>
            <div v-if="!branch.remote && branch.ref !== repository.currentRef" class="branch-actions">
              <BButton variant="secondary" size="sm" :disabled="cannotWrite" @click="beginSwitch">切换到此分支</BButton>
              <BButton variant="ghost" size="sm" class="history-danger-btn" :disabled="cannotWrite" @click="beginDelete">删除此分支</BButton>
            </div>
          </div>
          <div class="history-filters">
            <BSearchField v-model="query" label="搜索提交说明" hidden-label placeholder="搜索提交说明" :maxlength="200" @search="filter" />
            <BTextField v-model="path" label="历史文件路径" hidden-label placeholder="文件路径（可选）" :maxlength="4096" @keydown.enter="filter" />
            <BButton variant="secondary" size="sm" class="history-query-btn" :disabled="loading || stale" @click="filter">查询历史</BButton>
          </div>
          <div v-if="applied.path" class="history-chip-bar history-file-filter">
            <span class="muted">文件历史：<code>{{ applied.path }}</code></span>
            <BButton variant="ghost" size="sm" :disabled="loading || stale" @click="path = ''; filter()">清除路径</BButton>
          </div>
          <div v-if="base" class="history-chip-bar history-base">
            <span>比较起点 <code>{{ base.oid.slice(0, 12) }}</code> · {{ base.subject }}</span>
            <BButton variant="ghost" size="sm" @click="clearBase">取消比较</BButton>
          </div>
          <div class="history-workbench-body" :data-has-detail="!!selected || undefined">
            <div class="history-commits-pane">
              <BScrollArea label="提交历史" class="history-commits">
                <div class="history-commit-list">
                  <BButton
                    v-for="commit in commits"
                    :key="commit.oid"
                    variant="ghost"
                    class="history-commit"
                    :aria-label="`查看提交 ${commit.oid.slice(0, 12)} ${commit.subject}`"
                    :data-selected="selected?.oid === commit.oid || undefined"
                    @click="inspect(commit)"
                  >
                    <div class="history-commit-top">
                      <strong>{{ commit.subject || '（无提交说明）' }}</strong>
                      <small v-if="commit.parents.length > 1" class="history-merge-tag">合并提交</small>
                    </div>
                    <div class="history-commit-meta">
                      <code class="history-commit-sha">{{ commit.oid.slice(0, 8) }}</code>
                      <span>{{ commit.author }}</span>
                      <span class="history-commit-time">{{ formatCommitDate(commit.authoredAt) }}</span>
                    </div>
                  </BButton>
                </div>
                <p v-if="!loading && !commits.length" class="muted history-empty">{{ tip ? '没有匹配的提交。' : '当前仓库尚无提交。' }}</p>
              </BScrollArea>
              <div v-if="loading || nextOffset !== null || capped" class="history-pagination">
                <BSpinner v-if="loading" label="读取历史" size="sm" />
                <BButton v-if="nextOffset !== null" variant="ghost" size="sm" :disabled="loading || stale" @click="load(true)">加载更早提交</BButton>
                <p v-if="capped" class="muted">已显示 10000 条，请缩小查询范围。</p>
              </div>
            </div>
            <section v-if="selected" class="history-detail" aria-label="提交详情">
              <div class="history-detail-head">
                <div class="history-detail-heading">
                  <strong>{{ selected.subject || '（无提交说明）' }}</strong>
                  <div class="history-detail-actions">
                    <BButton v-if="!base" variant="secondary" size="sm" @click="pinBase">设为比较起点</BButton>
                    <ActionButton variant="ghost" size="sm" icon-only label="关闭提交详情" @click="clearDetail">
                      <X aria-hidden="true" />
                    </ActionButton>
                  </div>
                </div>
                <div class="history-detail-meta">
                  <code class="history-oid">{{ selected.oid }}</code>
                  <span class="muted">{{ selected.author }} &lt;{{ selected.email }}&gt;</span>
                  <span class="muted history-commit-time">{{ formatCommitDate(selected.authoredAt) }}</span>
                  <span class="history-comparison-basis"><code>{{ base?.oid.slice(0, 12) || (parent === 'empty' ? '空版本' : parent.slice(0, 12)) }}</code> → <code>{{ selected.oid.slice(0, 12) }}</code></span>
                </div>
                <BDisclosureGroup v-if="selected.body" v-model:open="bodyOpen" label="完整提交说明" variant="plain">
                  <p class="history-body">{{ selected.body }}</p>
                </BDisclosureGroup>
                <BSelectButton v-if="!base && selected.parents.length > 1" v-model="parent" label="比较父提交" :options="selected.parents.map((id, index) => ({ value: id, label: `父提交 ${index + 1} · ${id.slice(0, 12)}` }))" @update:model-value="compare" />
                <p v-if="detailError" role="alert" class="inspection-error">{{ detailError }}</p>
                <BSpinner v-if="reading" label="读取版本差异" size="sm" />
              </div>
              <div v-if="comparison" class="history-comparison">
                <BScrollArea label="历史改动文件" class="history-files">
                  <div class="history-file-list">
                    <BButton
                      v-for="file in comparison.files"
                      :key="file.path"
                      variant="ghost"
                      size="sm"
                      class="history-file-row"
                      :aria-label="`查看历史文件 ${file.path}`"
                      :data-selected="selectedPath === file.path || undefined"
                      @click="selectFile(file.path)"
                    >
                      <span>{{ file.path }}</span>
                      <small class="history-file-status" :data-status="file.status">{{ file.status }}</small>
                    </BButton>
                  </div>
                  <p v-if="!comparison.files.length" class="muted history-empty">两个版本没有文件差异。</p>
                </BScrollArea>
                <div class="history-diff">
                  <div v-if="selectedPath" class="history-diff-heading">
                    <code :title="selectedPath">{{ selectedPath }}</code>
                    <BButton variant="ghost" size="sm" :disabled="loading || stale" @click="fileHistory">此文件历史</BButton>
                  </div>
                  <div v-if="patchLoading" class="history-state-empty"><BSpinner label="读取文件差异" size="sm" /></div>
                  <BScrollArea v-else-if="preview" label="历史文件差异" orientation="both" class="history-diff-scroll">
                    <div class="diff-content">
                      <div v-for="row in rows" :key="row.index" class="diff-line" :data-change="row.kind">
                        <span class="git-line-number">{{ row.oldLine }}</span>
                        <span class="git-line-number">{{ row.newLine }}</span>
                        <code>{{ row.text || ' ' }}</code>
                      </div>
                    </div>
                  </BScrollArea>
                  <p v-if="preview?.truncated" class="muted history-diff-note">差异过长，已截断显示。</p>
                  <p v-if="!selectedPath" class="muted history-state-empty">选择文件查看版本差异。</p>
                </div>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  </PanelFrame>
  <GitRemotePanel v-if="session" v-model:open="remoteOpen" :session="session" :initial-ref="selectedRef" @inspect="inspectOutgoing" />
  <BSheet v-model:open="actionOpen" :title="actionTitle" description="" side="right" class="branch-operation">
    <div class="branch-operation-content">
      <p v-if="actionError" role="alert" class="inspection-error">{{ actionError }}</p>
      <section v-if="actionKind === 'create'" class="sheet-card">
        <BTextField v-model="branchName" label="分支名称" placeholder="feature/my-change" :maxlength="240" :disabled="actionBusy" />
        <dl class="sheet-kv-grid">
          <div class="sheet-kv-wide"><dt>起点提交</dt><dd><code class="history-oid-chip">{{ startPoint }}</code></dd></div>
        </dl>
        <p class="muted">创建本地分支，当前工作目录保持原分支，需要时再切换。</p>
      </section>
      <section v-else-if="actionKind === 'switch'" class="sheet-card">
        <div class="sheet-context-bar">
          <span class="muted">切换到</span>
          <strong>{{ targetRef.replace('refs/heads/', '') }}</strong>
        </div>
        <p v-if="unsaved.length" class="inspection-error">有 {{ unsaved.length }} 个未保存文件。</p>
      </section>
      <section v-else class="sheet-card">
        <div class="sheet-context-bar">
          <span class="muted">删除本地分支</span>
          <strong>{{ targetRef.replace('refs/heads/', '') }}</strong>
        </div>
        <p class="muted">删除分支引用及其配置和引用日志，保留当前工作文件与远程分支。</p>
      </section>
      <div v-if="actionBusy" class="git-remote-loading"><BSpinner label="正在处理分支" size="sm" /></div>
      <section v-if="plan?.deletion" class="sheet-card">
        <dl class="sheet-kv-grid">
          <div><dt>保留在</dt><dd><strong>{{ plan.fromRef?.replace('refs/heads/', '') }}</strong> <code class="history-oid-chip">{{ plan.fromOid.slice(0, 12) }}</code></dd></div>
          <div class="sheet-kv-wide"><dt>目标提交</dt><dd><code>{{ plan.targetOid }}</code></dd></div>
          <div class="sheet-kv-wide"><dt>仓库目录</dt><dd><code>{{ plan.root }}</code></dd></div>
        </dl>
        <p v-if="plan.deletion.blocked" role="alert" class="inspection-error">{{ plan.deletion.blocked }}</p>
        <p v-else role="status" class="sheet-pill" data-tone="success">全部提交已合入当前分支。</p>
        <p v-if="plan.deletion.upstreamRef" class="muted">本机上游 {{ plan.deletion.upstreamRef.replace(/^refs\/(heads|remotes)\//, '') }}<template v-if="plan.deletion.upstreamOid"> · {{ plan.deletion.upstreamOid.slice(0, 12) }} · 尚未合入 {{ plan.deletion.upstreamUnmergedCount }} 个提交</template><template v-else>（引用不存在）</template></p>
        <BScrollArea v-if="plan.deletion.commits.length" label="尚未合入的提交" class="branch-operation-files">
          <div v-for="commit in plan.deletion.commits" :key="commit.oid">
            <code class="history-commit-sha">{{ commit.oid.slice(0, 12) }}</code>
            <span>{{ commit.subject || '（无提交说明）' }}</span>
          </div>
        </BScrollArea>
        <p v-if="plan.deletion.unmergedCount > plan.deletion.commits.length" class="muted">显示最近 {{ plan.deletion.commits.length }} 条，共 {{ plan.deletion.unmergedCount }} 条。</p>
      </section>
      <section v-else-if="plan" class="sheet-card">
        <p class="pull-request-route"><code>{{ plan.fromRef?.replace('refs/heads/', '') || '分离 HEAD' }} · {{ plan.fromOid.slice(0, 12) }}</code> → <code>{{ plan.targetRef.replace('refs/heads/', '') }} · {{ plan.targetOid.slice(0, 12) }}</code></p>
        <code class="muted">{{ plan.root }}</code>
        <template v-if="plan.action.kind === 'switch'">
          <p class="muted">将更新 {{ plan.files.length }} 个文件。当前任务基线和原生会话保留；切换后需重新核对任务结果。</p>
          <BScrollArea label="分支切换文件" class="branch-operation-files">
            <div v-for="file in plan.files" :key="file.path">
              <code>{{ file.path }}</code>
              <span class="sheet-pill">{{ file.status }}</span>
            </div>
          </BScrollArea>
        </template>
      </section>
    </div>
    <template #footer>
      <BButton :disabled="actionBusy" @click="actionOpen = false">取消</BButton>
      <BButton v-if="plan?.deletion?.blocked" variant="secondary" :disabled="actionBusy || loading" @click="recheckDeletion">重新检查</BButton>
      <BButton v-if="!plan" variant="primary" :disabled="actionBusy || loading || (actionKind === 'create' && !branchName.trim())" @click="recheck">{{ actionError ? '重新检查' : '检查分支' }}</BButton>
      <BButton v-else :variant="actionKind === 'delete' ? 'danger' : 'primary'" :disabled="actionBusy || !!plan.deletion?.blocked || (plan.action.kind === 'switch' && !!unsaved.length)" @click="apply">{{ actionKind === 'create' ? '创建分支' : actionKind === 'delete' ? '确认删除' : '确认切换' }}</BButton>
    </template>
  </BSheet>
</template>
