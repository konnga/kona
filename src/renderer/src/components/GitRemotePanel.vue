<script setup lang="ts">
import { t, intlLocale } from '../i18n'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { BButton, BScrollArea, BSelectButton, BSheet, BSpinner } from '@buddy-ui/vue'
import { Cloud, CloudOff, FolderGit2, RefreshCw } from '@lucide/vue'
import ActionButton from './ActionButton.vue'
import { workspaceProjectId, type WorkspaceContext } from '../../../shared/workspace'
import type { GitCommit } from '../../../shared/git-history'
import type { GitOutgoingPage, GitRemoteState } from '../../../shared/git-remotes'
import GitPushPanel from './GitPushPanel.vue'
import PullRequestPanel from './PullRequestPanel.vue'
const props = defineProps<{ open: boolean; session: WorkspaceContext; initialRef: string }>()
const emit = defineEmits<{ 'update:open': [value: boolean]; inspect: [ref: string, commit: GitCommit] }>()
const state = ref<GitRemoteState | null>(null), selectedRef = ref(''), page = ref<GitOutgoingPage | null>(null), commits = ref<GitCommit[]>([])
const loading = ref(false), reading = ref(false), error = ref(''), stale = ref(false)
const pushOpen = ref(false)
const prOpen = ref(false)
const local = computed(() => state.value?.branches.filter(branch => !branch.remote) ?? [])
const branch = computed(() => local.value.find(branch => branch.ref === selectedRef.value))
const repoPath = computed(() => state.value?.root || props.session.cwd)
const repoName = computed(() => repoPath.value.split(/[\\/]/).filter(Boolean).pop() || repoPath.value)
function formatCommitDate(value: string | number) {
  return new Date(value).toLocaleString(intlLocale(), { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
}
let generation = 0, readGeneration = 0, checking = false, timer: ReturnType<typeof setInterval> | undefined, opener: HTMLElement | null = null
function failure(value: unknown) { return value instanceof Error ? value.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('读取本机远程信息失败。') }
function returnFocus(event: Event) { if (opener?.isConnected) { event.preventDefault(); opener.focus() } }
async function load(more = false) {
  const id = props.session.id, current = state.value, value = branch.value, seq = ++readGeneration
  if (!current || !value || stale.value) return
  if (!more) { page.value = null; commits.value = [] }
  reading.value = true; error.value = ''
  try {
    const result = await window.desktop!.gitOutgoing(id, { ref: value.ref, tip: value.oid, revision: current.revision, offset: more ? page.value?.nextOffset ?? 0 : 0 })
    if (seq !== readGeneration) return
    page.value = result; commits.value = more ? [...commits.value, ...result.commits] : result.commits
  } catch (value) { if (seq === readGeneration) { error.value = failure(value); stale.value = true } }
  finally { if (seq === readGeneration) reading.value = false }
}
async function refresh() {
  const id = props.session.id, seq = ++generation
  readGeneration++; loading.value = true; reading.value = false; error.value = ''; page.value = null; commits.value = []
  try {
    const value = await window.desktop!.gitRemotes(id)
    if (seq !== generation) return
    state.value = value; stale.value = false
    if (!value.branches.some(branch => !branch.remote && branch.ref === selectedRef.value)) selectedRef.value = value.currentRef && value.branches.some(branch => branch.ref === value.currentRef) ? value.currentRef : local.value[0]?.ref ?? ''
    if (selectedRef.value) await load()
  } catch (value) { if (seq === generation) { error.value = failure(value); stale.value = true } }
  finally { if (seq === generation) loading.value = false }
}
async function check() {
  if (!props.open || pushOpen.value || prOpen.value || document.hidden || loading.value || reading.value || checking || stale.value || !state.value?.isGit) return
  const seq = generation; checking = true
  try { const value = await window.desktop!.gitRemotes(props.session.id); if (seq === generation && value.revision !== state.value?.revision) stale.value = true }
  catch { if (seq === generation) stale.value = true }
  finally { checking = false }
}
function chooseCommit(commit: GitCommit) { if (!reading.value && !loading.value) emit('inspect', selectedRef.value, commit) }
watch([() => props.open, () => props.session.id], () => {
  generation++; readGeneration++; pushOpen.value = false; prOpen.value = false; state.value = null; page.value = null; commits.value = []; error.value = ''; stale.value = false; loading.value = false; reading.value = false; selectedRef.value = props.initialRef
  if (props.open) { opener = document.activeElement instanceof HTMLElement ? document.activeElement : null; void refresh() }
}, { immediate: true })
onMounted(() => { timer = setInterval(() => void check(), 5000); window.addEventListener('focus', check) })
onUnmounted(() => { generation++; readGeneration++; if (timer) clearInterval(timer); window.removeEventListener('focus', check) })
</script>
<template>
  <BSheet :open="open" :title="t('远程与待推送')" description="" side="right" class="git-remote-panel" @update:open="emit('update:open', $event)" @close-auto-focus="returnFocus">
    <div class="git-remote-content">
      <header class="git-remote-head">
        <div class="git-remote-repo">
          <FolderGit2 class="git-remote-repo-icon" aria-hidden="true" />
          <strong :title="repoPath">{{ repoName }}</strong>
          <span class="git-remote-hint">{{ t('基于本机引用 · 未连接远端') }}</span>
        </div>
        <ActionButton variant="ghost" size="sm" icon-only :label="t('刷新远程信息')" :disabled="loading || reading" @click="refresh">
          <RefreshCw aria-hidden="true" />
        </ActionButton>
      </header>
      <p v-if="error" class="inspection-error" role="alert">{{ error }}</p>
      <p v-if="stale" role="status" class="git-remote-banner">{{ t('引用或远程配置已变化，请刷新。下方保留原检查结果。') }}</p>
      <div v-if="loading && !state" class="git-remote-loading"><BSpinner :label="t('读取远程信息')" size="sm" /></div>
      <p v-else-if="state && !state.isGit" class="muted git-remote-empty-card">{{ t('当前目录不属于 Git 仓库。') }}</p>
      <div v-else-if="state?.isGit" class="git-remote-sections">
        <section class="git-remote-section">
          <div class="git-remote-section-head">
            <h3>{{ t('已配置远程') }}</h3>
            <span class="git-remote-count">{{ state.remotes.length }}</span>
          </div>
          <BScrollArea :label="t('已配置远程')" class="git-remote-list">
            <div v-if="state.remotes.length" class="git-remote-cards">
              <section v-for="remote in state.remotes" :key="remote.name" :aria-label="t('远程 {0}', { 0: remote.name })" class="git-remote-item">
                <div class="git-remote-item-head">
                  <Cloud aria-hidden="true" />
                  <strong>{{ remote.name }}</strong>
                </div>
                <div v-if="remote.sameAddresses" class="git-remote-urls">
                  <code v-for="(url, index) in remote.fetch" :key="index">{{ url.label }}</code>
                </div>
                <dl v-else class="git-remote-dl">
                  <dt>{{ t('获取') }}</dt>
                  <dd v-for="(url, index) in remote.fetch" :key="`fetch-${index}`"><code>{{ url.label }}</code></dd>
                  <dt>{{ t('推送') }}</dt>
                  <dd v-for="(url, index) in remote.push" :key="`push-${index}`"><code>{{ url.label }}</code></dd>
                </dl>
                <p v-if="remote.fetchProblem" class="git-remote-problem">{{ remote.fetchProblem }}</p>
                <p v-if="remote.pushProblem && remote.pushProblem !== remote.fetchProblem" class="git-remote-problem">{{ remote.pushProblem }}</p>
              </section>
            </div>
            <div v-else class="git-remote-empty-card">
              <CloudOff aria-hidden="true" />
              <span>{{ t('尚未配置远程。') }}</span>
            </div>
          </BScrollArea>
        </section>

        <section class="git-remote-section git-outgoing" :aria-label="t('待推送检查')">
          <div class="git-remote-section-head">
            <h3>{{ t('待推送检查') }}</h3>
            <BSelectButton
              v-if="local.length"
              v-model="selectedRef"
              :label="t('本地分支')"
              class="git-remote-branch-select"
              :options="local.map(branch => ({ value: branch.ref, label: branch.name }))"
              :disabled="loading || reading || stale"
              @update:model-value="load()"
            />
          </div>
          <p v-if="!local.length" class="git-remote-empty-card">{{ state.head ? t('分离 HEAD，没有可选择的本地分支。') : t('尚无本地提交。') }}</p>
          <div v-if="reading" class="git-remote-loading"><BSpinner :label="t('读取待推送提交')" size="sm" /></div>
          <template v-if="page">
            <dl v-if="page.upstream || page.target || page.pushRemote" class="git-outgoing-target">
              <div v-if="page.upstream" class="git-outgoing-target-item">
                <dt>{{ t('上游') }}</dt>
                <dd>{{ page.upstream.remote }} · {{ page.upstream.remoteRef.replace('refs/heads/', '') }}</dd>
              </div>
              <template v-if="page.target">
                <div class="git-outgoing-target-item">
                  <dt>{{ t('推送目标') }}</dt>
                  <dd>{{ page.target.remote }} · {{ page.target.remoteRef.replace('refs/heads/', '') }}</dd>
                </div>
                <div class="git-outgoing-target-item git-outgoing-target-wide">
                  <dt>{{ t('本机目标引用') }}</dt>
                  <dd>
                    <code>{{ page.target.trackingRef || t('未找到映射') }}</code>
                    <code v-if="page.target.oid" class="git-outgoing-oid">{{ page.target.oid.slice(0, 12) }}</code>
                  </dd>
                </div>
              </template>
              <div v-else-if="page.pushRemote" class="git-outgoing-target-item">
                <dt>{{ t('推送远程') }}</dt>
                <dd>{{ page.pushRemote }}</dd>
              </div>
            </dl>
            <p v-if="page.upstreamProblem" class="git-remote-problem">{{ page.upstreamProblem }}</p>
            <p v-if="page.reason" class="git-remote-notice-card" role="status">{{ page.reason }}</p>
            <template v-else>
              <div class="git-outgoing-counts">
                <span class="git-outgoing-pill" :data-active="(page.ahead ?? 0) > 0 || undefined">{{ t('待推送') }} {{ page.ahead ?? 0 }}</span>
                <span class="git-outgoing-pill" :data-warn="(page.behind ?? 0) > 0 || undefined">{{ t('本机目标独有') }} {{ page.behind ?? 0 }}</span>
              </div>
              <p v-if="page.status === 'diverged'" class="git-remote-banner">{{ t('双方都有独有提交，当前本机比较不是快进关系。') }}</p>
              <BScrollArea :label="t('待推送提交')" class="git-outgoing-commits">
                <div v-if="commits.length" class="history-commit-list">
                  <BButton
                    v-for="commit in commits"
                    :key="commit.oid"
                    variant="ghost"
                    class="history-commit"
                    :disabled="loading || reading"
                    :aria-label="t('查看待推送提交 {0} {1}', { 0: commit.oid.slice(0, 12), 1: commit.subject })"
                    @click="chooseCommit(commit)"
                  >
                    <div class="history-commit-top">
                      <strong>{{ commit.subject || t('（无提交说明）') }}</strong>
                    </div>
                    <div class="history-commit-meta">
                      <code class="history-commit-sha">{{ commit.oid.slice(0, 12) }}</code>
                      <span>{{ commit.author }}</span>
                      <span class="history-commit-time">{{ formatCommitDate(commit.authoredAt) }}</span>
                    </div>
                  </BButton>
                </div>
                <p v-else class="muted history-empty">{{ t('本地没有该目标缓存之外的提交。') }}</p>
              </BScrollArea>
              <div v-if="page.nextOffset !== null || page.capped" class="git-remote-more">
                <BButton v-if="page.nextOffset !== null" variant="secondary" size="sm" :disabled="loading || reading || stale" @click="load(true)">{{ t('加载更多待推送提交') }}</BButton>
                <p v-if="page.capped" class="muted">{{ t('已显示 10000 条，请在原工具检查完整范围。') }}</p>
              </div>
            </template>
          </template>
        </section>
      </div>
    </div>
    <template #footer>
      <BButton v-if="branch && state?.remotes.length" variant="primary" :disabled="loading || reading || stale || session.archived || ['starting', 'running', 'awaiting', 'stopping'].includes(session.state)" @click="pushOpen = true">{{ t('检查推送') }}</BButton>
      <BButton v-if="branch && workspaceProjectId(session.id) === null" :disabled="loading || reading || session.archived" @click="prOpen = true">Pull Request</BButton>
      <BButton @click="emit('update:open', false)">{{ t('关闭') }}</BButton>
    </template>
  </BSheet>
  <GitPushPanel v-if="state" v-model:open="pushOpen" :session="session" :state="state" :source-ref="selectedRef" :initial-remote="page?.target?.remote || page?.pushRemote || ''" :initial-target="page?.target?.remoteRef || selectedRef" />
  <PullRequestPanel v-if="workspaceProjectId(session.id) === null" v-model:open="prOpen" :session="session" :initial-ref="selectedRef" />
</template>
