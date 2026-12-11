<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { BButton, BDisclosureGroup, BScrollArea, BSearchField, BSelectButton, BSheet, BSpinner, BTextField } from '@buddy-ui/vue'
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
const branchGroups = computed(() => [{ label: '本地分支', remote: false }, { label: '远程分支', remote: true }].map(group => ({ ...group, branches: repository.value?.branches.filter(branch => branch.remote === group.remote && branch.name.toLowerCase().includes(branchSearch.value.toLowerCase())) ?? [] })))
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
  <PanelFrame :embedded="embedded" :open="open" title="分支与历史" description="" side="right" class="git-history-panel" @update:open="emit('update:open', $event)">
    <div class="git-history-workspace">
      <div class="git-toolbar"><div class="workspace-location"><strong>{{ repository?.currentRef?.replace('refs/heads/', '') || (repository?.head ? '分离 HEAD' : 'Git') }}</strong><code>{{ repository?.root || session?.cwd }}</code></div><BButton size="sm" :disabled="loading || actionBusy || !repository?.isGit" @click="remoteOpen = true">远程</BButton><BButton size="sm" :disabled="cannotWrite || !tip" @click="beginCreate">新建分支</BButton><BButton size="sm" :disabled="loading || actionBusy" @click="refresh">刷新历史</BButton></div>
      <p v-if="notice" role="status" class="git-notice">{{ notice }}</p>
      <p v-if="error" role="alert" class="inspection-error">{{ error }}</p>
      <p v-if="stale" role="status" class="muted">分支或历史已变化，请刷新。当前比较仍绑定原提交 ID。</p>
      <p v-if="repository?.shallow" class="muted">浅克隆：仅显示本机已有历史，更早的父提交可能无法比较。</p>
      <BSpinner v-if="loading && !repository" label="读取分支" />
      <p v-else-if="repository && !repository.isGit" class="muted">当前目录不属于 Git 仓库。</p>
      <div v-else-if="repository?.isGit" class="history-layout">
        <BScrollArea label="Git 分支" class="history-branches">
          <BSearchField v-model="branchSearch" label="筛选分支" hidden-label placeholder="筛选分支" />
          <BButton v-if="repository.head" variant="ghost" class="history-branch" :data-selected="selectedRef === 'HEAD' || undefined" :disabled="loading || stale" @click="chooseBranch('HEAD')">HEAD · {{ repository.head.slice(0, 8) }}</BButton>
          <section v-for="group in branchGroups" :key="group.label" :aria-label="group.label"><h3>{{ group.label }}</h3><p v-if="!group.branches.length" class="muted">没有匹配分支。</p><BButton v-for="item in group.branches" :key="item.ref" variant="ghost" class="history-branch" :aria-label="`查看分支 ${item.name}`" :data-selected="selectedRef === item.ref || undefined" :disabled="loading || stale" @click="chooseBranch(item.ref)"><span>{{ item.name }}</span><small v-if="item.ref === repository.currentRef">当前</small><small v-else-if="item.worktrees.length">其他工作副本</small></BButton></section>
        </BScrollArea>
        <div class="history-main">
          <div v-if="branch" class="history-branch-detail"><strong>{{ branch.name }}</strong><code>{{ branch.oid.slice(0, 12) }}</code><p v-if="branch.upstream">上游 {{ branch.upstream.replace(/^refs\/(heads|remotes)\//, '') }}{{ !branch.upstreamOid ? '（本机引用已不存在）' : '' }}<template v-if="tracking"> · 领先 {{ tracking.ahead }} / 落后 {{ tracking.behind }}</template></p><code v-for="directory in branch.worktrees" :key="directory">{{ directory }}</code><div v-if="!branch.remote && branch.ref !== repository.currentRef" class="branch-actions"><BButton size="sm" :disabled="cannotWrite" @click="beginSwitch">切换到此分支</BButton><BButton size="sm" :disabled="cannotWrite" @click="beginDelete">删除此分支</BButton></div></div>
          <div class="history-filters"><BSearchField v-model="query" label="搜索提交说明" hidden-label placeholder="搜索提交说明" :maxlength="200" @search="filter" /><BTextField v-model="path" label="历史文件路径" hidden-label placeholder="文件路径（可选）" :maxlength="4096" @keydown.enter="filter" /><BButton size="sm" :disabled="loading || stale" @click="filter">查询历史</BButton></div>
          <p v-if="applied.path" class="muted history-file-filter">文件历史：<code>{{ applied.path }}</code><BButton variant="ghost" size="sm" :disabled="loading || stale" @click="path = ''; filter()">清除路径</BButton></p>
          <div v-if="base" class="history-base"><span>比较起点 {{ base.oid.slice(0, 12) }} · {{ base.subject }}</span><BButton size="sm" @click="clearBase">取消比较</BButton></div>
          <BScrollArea label="提交历史" class="history-commits"><BButton v-for="commit in commits" :key="commit.oid" variant="ghost" class="history-commit" :aria-label="`查看提交 ${commit.oid.slice(0, 12)} ${commit.subject}`" :data-selected="selected?.oid === commit.oid || undefined" @click="inspect(commit)"><strong>{{ commit.subject || '（无提交说明）' }}</strong><span><code>{{ commit.oid.slice(0, 8) }}</code> · {{ commit.author }} · {{ new Date(commit.authoredAt).toLocaleString('zh-CN') }}<template v-if="commit.parents.length > 1"> · 合并提交</template></span></BButton><p v-if="!loading && !commits.length" class="muted history-empty">{{ tip ? '没有匹配的提交。' : '当前仓库尚无提交。' }}</p></BScrollArea>
          <div class="history-pagination"><BSpinner v-if="loading" label="读取历史" size="sm" /><BButton v-if="nextOffset !== null" size="sm" :disabled="loading || stale" @click="load(true)">加载更早提交</BButton><p v-if="capped" class="muted">已显示 10000 条，请缩小查询范围。</p></div>
          <section v-if="selected" class="history-detail" aria-label="提交详情">
            <div class="history-detail-heading"><strong>{{ selected.subject || '（无提交说明）' }}</strong><BButton v-if="!base" size="sm" @click="pinBase">设为比较起点</BButton></div>
            <code class="history-oid">{{ selected.oid }}</code><p class="muted">{{ selected.author }} &lt;{{ selected.email }}&gt; · {{ new Date(selected.authoredAt).toLocaleString('zh-CN') }}</p>
            <BDisclosureGroup v-if="selected.body" v-model:open="bodyOpen" label="完整提交说明"><p class="history-body">{{ selected.body }}</p></BDisclosureGroup>
            <BSelectButton v-if="!base && selected.parents.length > 1" v-model="parent" label="比较父提交" :options="selected.parents.map((id, index) => ({ value: id, label: `父提交 ${index + 1} · ${id.slice(0, 12)}` }))" @update:model-value="compare" />
            <p class="history-comparison-basis"><code>{{ base?.oid.slice(0, 12) || (parent === 'empty' ? '空版本' : parent.slice(0, 12)) }}</code> → <code>{{ selected.oid.slice(0, 12) }}</code></p>
            <p v-if="detailError" role="alert" class="inspection-error">{{ detailError }}</p><BSpinner v-if="reading" label="读取版本差异" />
            <div v-if="comparison" class="history-comparison"><BScrollArea label="历史改动文件" class="history-files"><BButton v-for="file in comparison.files" :key="file.path" variant="ghost" :aria-label="`查看历史文件 ${file.path}`" :data-selected="selectedPath === file.path || undefined" @click="selectFile(file.path)"><span>{{ file.path }}</span><small>{{ file.status }}</small></BButton><p v-if="!comparison.files.length" class="muted">两个版本没有文件差异。</p></BScrollArea><div class="history-diff"><div v-if="selectedPath" class="history-diff-heading"><code>{{ selectedPath }}</code><BButton size="sm" :disabled="loading || stale" @click="fileHistory">此文件历史</BButton></div><BSpinner v-if="patchLoading" label="读取文件差异" /><BScrollArea v-else-if="preview" label="历史文件差异" orientation="both" class="history-diff-scroll"><div class="diff-content"><div v-for="row in rows" :key="row.index" class="diff-line" :data-change="row.kind"><span class="git-line-number">{{ row.oldLine }}</span><span class="git-line-number">{{ row.newLine }}</span><code>{{ row.text || ' ' }}</code></div></div></BScrollArea><p v-if="preview?.truncated" class="muted">差异过长，已截断显示。</p><p v-if="!selectedPath" class="muted">选择文件查看版本差异。</p></div></div>
          </section>
        </div>
      </div>
    </div>
  </PanelFrame>
  <GitRemotePanel v-if="session" v-model:open="remoteOpen" :session="session" :initial-ref="selectedRef" @inspect="inspectOutgoing" />
  <BSheet v-model:open="actionOpen" :title="actionTitle" description="" side="right" class="branch-operation">
    <div class="branch-operation-content">
      <p v-if="actionError" role="alert" class="inspection-error">{{ actionError }}</p>
      <template v-if="actionKind === 'create'"><BTextField v-model="branchName" label="分支名称" placeholder="feature/my-change" :maxlength="240" :disabled="actionBusy" /><p>起点 <code>{{ startPoint }}</code></p><p class="muted">创建本地分支，当前工作目录保持原分支。需要时再切换。</p></template>
      <template v-else-if="actionKind === 'switch'"><p>切换到 <strong>{{ targetRef.replace('refs/heads/', '') }}</strong></p><p v-if="unsaved.length" class="inspection-error">有 {{ unsaved.length }} 个未保存文件。</p></template>
      <template v-else><p>删除本地分支 <strong>{{ targetRef.replace('refs/heads/', '') }}</strong></p><p class="muted">删除分支引用及其配置和引用日志，保留当前工作文件与远程分支。</p></template>
      <BSpinner v-if="actionBusy" label="正在处理分支" />
      <template v-if="plan?.deletion">
        <p><code>{{ plan.targetOid }}</code></p><p><code>{{ plan.root }}</code></p>
        <p>保留在 <strong>{{ plan.fromRef?.replace('refs/heads/', '') }}</strong> · <code>{{ plan.fromOid.slice(0, 12) }}</code></p>
        <p v-if="plan.deletion.blocked" role="alert" class="inspection-error">{{ plan.deletion.blocked }}</p>
        <p v-else role="status">全部提交已合入当前分支。</p>
        <p v-if="plan.deletion.upstreamRef" class="muted">本机上游 {{ plan.deletion.upstreamRef.replace(/^refs\/(heads|remotes)\//, '') }}<template v-if="plan.deletion.upstreamOid"> · {{ plan.deletion.upstreamOid.slice(0, 12) }} · 尚未合入 {{ plan.deletion.upstreamUnmergedCount }} 个提交</template><template v-else>（引用不存在）</template></p>
        <BScrollArea v-if="plan.deletion.commits.length" label="尚未合入的提交" class="branch-operation-files"><div v-for="commit in plan.deletion.commits" :key="commit.oid"><code>{{ commit.oid.slice(0, 12) }}</code><span>{{ commit.subject || '（无提交说明）' }}</span></div></BScrollArea>
        <p v-if="plan.deletion.unmergedCount > plan.deletion.commits.length" class="muted">显示最近 {{ plan.deletion.commits.length }} 条，共 {{ plan.deletion.unmergedCount }} 条。</p>
      </template>
      <template v-else-if="plan"><p><code>{{ plan.fromRef?.replace('refs/heads/', '') || '分离 HEAD' }} · {{ plan.fromOid.slice(0, 12) }}</code> → <code>{{ plan.targetRef.replace('refs/heads/', '') }} · {{ plan.targetOid.slice(0, 12) }}</code></p><p><code>{{ plan.root }}</code></p><template v-if="plan.action.kind === 'switch'"><p class="muted">将更新 {{ plan.files.length }} 个文件。当前任务基线和原生会话保留；切换后需重新核对任务结果。</p><BScrollArea label="分支切换文件" class="branch-operation-files"><div v-for="file in plan.files" :key="file.path"><code>{{ file.path }}</code><span>{{ file.status }}</span></div></BScrollArea></template></template>
    </div>
    <template #footer><BButton v-if="!plan" variant="primary" :disabled="actionBusy || loading || (actionKind === 'create' && !branchName.trim())" @click="recheck">{{ actionError ? '重新检查' : '检查分支' }}</BButton><BButton v-else :variant="actionKind === 'delete' ? 'danger' : 'primary'" :disabled="actionBusy || !!plan.deletion?.blocked || (plan.action.kind === 'switch' && !!unsaved.length)" @click="apply">{{ actionKind === 'create' ? '创建分支' : actionKind === 'delete' ? '确认删除' : '确认切换' }}</BButton><BButton v-if="plan?.deletion?.blocked" :disabled="actionBusy || loading" @click="recheckDeletion">重新检查</BButton><BButton :disabled="actionBusy" @click="actionOpen = false">取消</BButton></template>
  </BSheet>
</template>
