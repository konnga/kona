<script setup lang="ts">
import { t, liveI18n } from '../i18n'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { BButton, BCheckbox, BDisclosureGroup, BSegmentedControl, BSelectButton, BSheet, BSpinner, BTextArea, BTextField } from '@buddy-ui/vue'
import { ArrowRight, ChevronDown, ChevronUp, FolderGit2, RefreshCw } from '@lucide/vue'
import type { Session } from '../../../shared/protocol'
import type { PullRequest, PullRequestContext, PullRequestPlan, PullRequestResult } from '../../../shared/pull-requests'

const props = defineProps<{ open: boolean; session: Pick<Session, 'id'>; initialRef?: string }>()
const emit = defineEmits<{ 'update:open': [value: boolean]; changed: [] }>()

const context = ref<PullRequestContext | null>(null)
const mode = ref<'create' | 'link'>('create')
const localRef = ref('')
const headRemote = ref('')
const baseRemote = ref('')
const headBranch = ref('')
const baseBranch = ref('')
const title = ref('')
const body = ref('')
const draft = ref(true)
const url = ref('')
const command = ref('gh')
const tokenDraft = ref('')
const configOpen = ref(false)
const account = ref('')
const plan = ref<PullRequestPlan | null>(null)
const result = ref<PullRequestResult | null>(null)
const error = ref('')
const loading = ref(false)
const checking = ref(false)
const writing = ref(false)
const acknowledged = ref(false)
const now = ref(Date.now())

const modeOptions = liveI18n(() => ([
  { value: 'create', label: t('新建 PR') },
  { value: 'link', label: t('关联已有 PR') },
]))

const busy = computed(() => loading.value || checking.value || writing.value)
const branch = computed(() => context.value?.branches.find(value => value.ref === localRef.value))
const pushRemotes = computed(() => context.value?.remotes.filter(r => r.push) ?? [])
const fetchRemotes = computed(() => context.value?.remotes.filter(r => r.fetch) ?? [])
const singleRepo = computed(() => {
  if (pushRemotes.value.length !== 1 || fetchRemotes.value.length !== 1) return null
  const push = pushRemotes.value[0]!
  const fetch = fetchRemotes.value[0]!
  if (push.push && push.push === fetch.fetch) return `${push.name} · ${push.push}`
  return null
})
const authReady = computed(() => Boolean(context.value?.auth?.ready || context.value?.installed))
const authDisplayAccount = computed(() => account.value || context.value?.auth?.account || '')
const authSourceLabel = computed(() => {
  const source = context.value?.auth?.source
  if (source === 'gh') return 'GitHub CLI'
  if (source === 'git') return t('本机 Git 凭据')
  if (source === 'token') return 'GitHub Token'
  if (source === 'env') return t('环境变量')
  return ''
})
const expired = computed(() => !!plan.value && plan.value.expiresAt <= now.value)
const canCheck = computed(() =>
  !busy.value
  && authReady.value
  && (mode.value === 'link'
    ? !!context.value?.task && !!url.value.trim()
    : !!branch.value && !!headRemote.value && !!baseRemote.value && !!headBranch.value.trim() && !!title.value.trim()),
)

let generation = 0, request = '', owner = '', opener: HTMLElement | null = null, timer: ReturnType<typeof setInterval> | undefined

function failure(cause: unknown) {
  return cause instanceof Error
    ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    : t('PR 操作失败，请重新检查。')
}
async function discard(id = request, session = owner) {
  if (id && session) await window.desktop!.discardPullRequest(session, id).catch(() => {})
}
function invalidate() {
  generation++
  void discard()
  request = ''
  plan.value = null
  result.value = null
  error.value = ''
  checking.value = false
  acknowledged.value = false
}
function focus(event: Event) {
  if (opener?.isConnected) {
    event.preventDefault()
    opener.focus()
  }
}

async function load(preserveForm = false) {
  const seq = ++generation, id = props.session.id
  loading.value = true
  error.value = ''
  try {
    const value = await window.desktop!.pullRequestContext(id)
    if (seq !== generation) return
    context.value = value
    command.value = value.command
    if (!preserveForm) {
      configOpen.value = !value.auth?.ready
      localRef.value = value.branches.find(b => b.ref === props.initialRef)?.ref || value.currentRef || value.branches[0]?.ref || ''
      headRemote.value = value.remotes.find(r => r.push)?.name || ''
      baseRemote.value = value.remotes.find(r => r.name === 'upstream' && r.fetch)?.name || value.remotes.find(r => r.name === 'origin' && r.fetch)?.name || value.remotes.find(r => r.fetch)?.name || ''
      headBranch.value = localRef.value.replace(/^refs\/heads\//, '')
      title.value = value.task?.title || ''
    } else if (value.auth?.ready) {
      configOpen.value = false
    }
  } catch (cause) {
    if (seq === generation) error.value = failure(cause)
  } finally {
    if (seq === generation) loading.value = false
  }
}

async function saveToken(clear = false) {
  if (busy.value || !window.desktop?.inboxSaveGitHubToken) return
  const next = clear ? '' : tokenDraft.value.trim()
  if (!clear && !next) return
  const seq = ++generation
  loading.value = true
  error.value = ''
  try {
    await window.desktop.inboxSaveGitHubToken(next)
    if (seq !== generation) return
    tokenDraft.value = ''
    account.value = ''
    await load(true)
  } catch (cause) {
    if (seq === generation) error.value = failure(cause)
  } finally {
    if (seq === generation) loading.value = false
  }
}

async function configure() {
  if (busy.value || !command.value.trim()) return
  const seq = ++generation
  loading.value = true
  error.value = ''
  try {
    const login = await window.desktop!.configureGitHub(command.value)
    if (seq !== generation) return
    account.value = login
    await load(true)
  } catch (cause) {
    if (seq === generation) error.value = failure(cause)
  } finally {
    if (seq === generation) loading.value = false
  }
}

async function prepare() {
  if (!canCheck.value) return
  const old = request, oldOwner = owner, seq = ++generation, id = props.session.id, rid = crypto.randomUUID()
  await discard(old, oldOwner)
  if (seq !== generation) return
  request = rid
  owner = id
  plan.value = null
  result.value = null
  error.value = ''
  checking.value = true
  try {
    const current = await window.desktop!.pullRequestContext(id)
    if (seq !== generation) return
    const source = current.branches.find(b => b.ref === localRef.value)
    if (mode.value === 'create' && !source) throw new Error(t('本地分支已不存在。'))
    const input = mode.value === 'link'
      ? { kind: 'link' as const, revision: current.revision, url: url.value.trim() }
      : {
          kind: 'create' as const,
          revision: current.revision,
          ref: source!.ref,
          tip: source!.oid,
          headRemote: headRemote.value,
          baseRemote: baseRemote.value,
          headBranch: headBranch.value.trim(),
          baseBranch: baseBranch.value.trim(),
          title: title.value,
          body: body.value,
          draft: draft.value,
        }
    const value = await window.desktop!.preparePullRequest(id, rid, input)
    if (seq !== generation) {
      await discard(rid, id)
      return
    }
    plan.value = value
    account.value = value.actor
    now.value = Date.now()
  } catch (cause) {
    if (seq === generation) error.value = failure(cause)
  } finally {
    if (seq === generation) checking.value = false
  }
}

async function apply() {
  const value = plan.value
  if (!value || busy.value || value.blocked || expired.value || result.value) return
  const seq = generation, id = props.session.id
  writing.value = true
  request = ''
  error.value = ''
  try {
    const outcome = await window.desktop!.applyPullRequest(id, value.id)
    if (seq === generation) result.value = outcome
    emit('changed')
  } catch (cause) {
    if (seq === generation) {
      error.value = failure(cause)
      plan.value = null
    }
  } finally {
    writing.value = false
  }
}

async function acknowledge() {
  if (!plan.value?.attemptId || !acknowledged.value || busy.value) return
  writing.value = true
  try {
    await window.desktop!.acknowledgePullRequestAttempt(props.session.id, plan.value.attemptId)
    invalidate()
  } catch (cause) {
    error.value = failure(cause)
  } finally {
    writing.value = false
  }
}

function existing(value: PullRequest) {
  invalidate()
  mode.value = 'link'
  url.value = value.url
}
function openURL(value: string) {
  void window.desktop!.openExternal(value).catch(cause => { error.value = failure(cause) })
}
function close() {
  if (!writing.value) {
    invalidate()
    emit('update:open', false)
  }
}

watch([mode, localRef, headRemote, baseRemote, headBranch, baseBranch, title, body, draft, url], () => {
  if (!writing.value) invalidate()
})
watch(localRef, value => {
  headBranch.value = value.replace(/^refs\/heads\//, '')
})
watch([() => props.open, () => props.session.id], () => {
  invalidate()
  context.value = null
  mode.value = 'create'
  body.value = ''
  baseBranch.value = ''
  url.value = ''
  draft.value = true
  account.value = ''
  tokenDraft.value = ''
  if (props.open) {
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    void load()
  }
}, { immediate: true })
onMounted(() => { timer = setInterval(() => { now.value = Date.now() }, 1000) })
onUnmounted(() => { generation++; void discard(); if (timer) clearInterval(timer) })
</script>
<template>
  <BSheet :open="open" title="Pull Request" description="" side="right" :close-on-outside="!writing" class="pull-request-panel" @update:open="!$event && close()" @close-auto-focus="focus">
    <div class="pull-request-content">
      <div v-if="busy" class="git-remote-loading"><BSpinner :label="writing ? t('正在提交并保存关联') : checking ? t('正在核对 GitHub') : t('读取 PR 配置')" size="sm" /></div>
      <p v-if="error" class="inspection-error" role="alert">{{ error }}</p>
      <template v-if="context">
        <section class="pr-auth-box" :data-ready="authReady || undefined">
          <div class="pr-auth-bar">
            <div class="pr-auth-status">
              <span class="pr-auth-dot" :data-ready="authReady || undefined" aria-hidden="true" />
              <strong class="pr-auth-title">
                <template v-if="authReady">
                  {{ authDisplayAccount ? `GitHub · @${authDisplayAccount}` : t('GitHub 已连接') }}
                </template>
                <template v-else>{{ t('未检测到本机 GitHub 登录') }}</template>
              </strong>
              <span v-if="authReady && authSourceLabel" class="sheet-pill">{{ authSourceLabel }}</span>
            </div>
            <div class="pr-auth-actions">
              <BButton v-if="!authReady" variant="ghost" size="sm" :disabled="busy" @click="load(true)">
                <RefreshCw class="pr-btn-icon" aria-hidden="true" />{{ t('重新检测') }}
              </BButton>
              <BButton variant="ghost" size="sm" :disabled="busy" :aria-expanded="configOpen" @click="configOpen = !configOpen">
                {{ t('登录配置') }}
                <ChevronUp v-if="configOpen" class="pr-btn-icon" aria-hidden="true" />
                <ChevronDown v-else class="pr-btn-icon" aria-hidden="true" />
              </BButton>
            </div>
          </div>
          <div v-if="configOpen" class="pr-auth-config">
            <div class="pull-request-cli-row">
              <BTextField
                v-model="tokenDraft"
                type="password"
                revealable
                :label="t('GitHub Token（与 GitHub Issues 共用）')"
                :placeholder="context.auth?.hasSavedToken ? t('已保存 Token，输入新值可更新') : 'ghp_...'"
                :disabled="busy"
              />
              <div class="pr-inline-actions">
                <BButton variant="secondary" size="sm" :disabled="busy || !tokenDraft.trim()" @click="saveToken(false)">{{ t('保存') }}</BButton>
                <BButton v-if="context.auth?.hasSavedToken" variant="ghost" size="sm" :disabled="busy" @click="saveToken(true)">{{ t('清除') }}</BButton>
              </div>
            </div>
            <div class="pull-request-cli-row pr-auth-divider">
              <BTextField v-model="command" :label="t('GitHub CLI (gh)')" placeholder="gh" :disabled="busy" />
              <BButton variant="secondary" size="sm" :disabled="busy || !command.trim()" @click="configure">{{ t('检查并保存') }}</BButton>
            </div>
          </div>
        </section>

        <BSegmentedControl
          v-if="context.task"
          v-model="mode"
          :label="t('PR 操作模式')"
          :options="modeOptions"
          :disabled="busy"
        />

        <template v-if="mode === 'create'">
          <section class="pr-route-card">
            <div v-if="singleRepo" class="pr-route-head">
              <FolderGit2 class="pr-route-icon" aria-hidden="true" />
              <strong class="pr-route-repo">{{ singleRepo }}</strong>
            </div>

            <div class="pr-field">
              <span class="pr-field-label">{{ t('本地来源分支') }}</span>
              <BSelectButton
                v-model="localRef"
                :label="t('本地来源分支')"
                :options="context.branches.map(b => ({ value: b.ref, label: b.name }))"
                :disabled="busy"
              />
            </div>

            <div v-if="singleRepo" class="pr-branch-pair">
              <BTextField v-model="headBranch" :label="t('来源远端分支')" :disabled="busy" />
              <span class="pr-branch-arrow" aria-hidden="true"><ArrowRight /></span>
              <BTextField v-model="baseBranch" :label="t('目标分支')" :placeholder="t('留空使用仓库默认分支')" :disabled="busy" />
            </div>
            <template v-else>
              <div class="pull-request-fields">
                <div class="pr-field">
                  <span class="pr-field-label">{{ t('来源推送仓库') }}</span>
                  <BSelectButton
                    v-model="headRemote"
                    :label="t('来源推送仓库')"
                    :options="pushRemotes.map(r => ({ value: r.name, label: `${r.name} · ${r.push}` }))"
                    :disabled="busy"
                  />
                </div>
                <BTextField v-model="headBranch" :label="t('来源远端分支')" :disabled="busy" />
              </div>
              <div class="pull-request-fields">
                <div class="pr-field">
                  <span class="pr-field-label">{{ t('目标仓库') }}</span>
                  <BSelectButton
                    v-model="baseRemote"
                    :label="t('目标仓库')"
                    :options="fetchRemotes.map(r => ({ value: r.name, label: `${r.name} · ${r.fetch}` }))"
                    :disabled="busy"
                  />
                </div>
                <BTextField v-model="baseBranch" :label="t('目标分支')" :placeholder="t('留空使用仓库默认分支')" :disabled="busy" />
              </div>
            </template>

            <p v-if="!pushRemotes.length" class="git-remote-notice-card">{{ t('需要已配置的 github.com 远程。请先在原 Git 工具中配置并推送来源分支。') }}</p>
          </section>

          <section class="pr-details-form">
            <BTextField v-model="title" :label="t('PR 标题')" :placeholder="t('简要概括本次变更')" :disabled="busy" />
            <BTextArea v-model="body" :label="t('PR 描述')" :placeholder="t('补充变更背景、验证方式或关联 Issue…')" :rows="5" :max-rows="12" :disabled="busy" />
            <BCheckbox v-model="draft" :label="t('创建为草稿')" :disabled="busy" />
          </section>
        </template>

        <section v-else class="pr-details-form">
          <BTextField v-model="url" :label="t('GitHub PR 地址')" placeholder="https://github.com/owner/repo/pull/123" :disabled="busy" />
        </section>

        <section v-if="plan" :aria-label="t('PR 确认预览')" class="sheet-card pull-request-preview">
          <div class="sheet-card-head">
            <strong>{{ plan.title }}</strong>
            <span class="sheet-pill" :data-tone="plan.draft ? 'neutral' : 'accent'">{{ plan.draft ? t('草稿') : t('正式 PR') }}</span>
          </div>
          <p class="pull-request-route">{{ plan.headRepo }} · {{ plan.headBranch }} → {{ plan.baseRepo }} · {{ plan.baseBranch }}</p>
          <p class="muted">{{ plan.actor }}<span v-if="plan.ahead !== null"> · {{ plan.ahead }} {{ t('条新增提交') }}</span><template v-if="plan.taskTitle"> {{ t('· 关联任务：') }}{{ plan.taskTitle }}</template></p>
          <dl class="sheet-kv-grid pull-request-commits">
            <div><dt>{{ t('来源提交') }}</dt><dd><code>{{ plan.headOid.slice(0, 12) }}</code></dd></div>
            <div><dt>{{ t('目标提交') }}</dt><dd><code>{{ plan.baseOid.slice(0, 12) }}</code></dd></div>
          </dl>
          <pre v-if="plan.body" class="pull-request-body-preview">{{ plan.body }}</pre>
          <p v-if="plan.blocked" class="git-remote-banner" role="status">{{ plan.blocked }}</p>
          <p v-if="expired && !result" class="git-remote-banner" role="status">{{ t('检查已过期，请重新检查。') }}</p>
          <div v-for="pr in plan.existing" :key="pr.url" class="pull-request-existing">
            <BButton variant="ghost" size="sm" :disabled="busy" @click="openURL(pr.url)">#{{ pr.number }} {{ pr.title }}</BButton>
            <BButton v-if="context?.task" variant="secondary" size="sm" :disabled="busy" @click="existing(pr)">{{ t('检查关联') }}</BButton>
          </div>
          <div v-if="plan.attemptId && !plan.existing.length" class="pull-request-attempt">
            <BCheckbox v-model="acknowledged" :label="t('我已核对 GitHub，确认上次请求没有创建 PR')" :disabled="busy" />
            <div class="pull-request-existing">
              <BButton variant="ghost" size="sm" :disabled="busy" @click="openURL(`https://github.com/${plan.baseRepo}/pulls`)">{{ t('在 GitHub 核对') }}</BButton>
              <BButton variant="secondary" size="sm" :disabled="busy || !acknowledged" @click="acknowledge">{{ t('记录核对结果') }}</BButton>
            </div>
          </div>
        </section>

        <section v-if="result" :aria-label="t('PR 操作结果')" class="sheet-card">
          <p :role="result.status === 'uncertain' ? 'alert' : 'status'">{{ result.message }}</p>
          <BButton v-if="result.pullRequest" variant="ghost" size="sm" @click="openURL(result.pullRequest.url)">{{ t('打开 #') }}{{ result.pullRequest.number }} {{ result.pullRequest.title }}</BButton>
        </section>

        <section v-if="context?.linked.length" class="sheet-card">
          <BDisclosureGroup :label="t('已关联 PR')" variant="plain">
            <div class="pull-request-linked-list">
              <div v-for="pr in context?.linked" :key="pr.url" class="pull-request-existing">
                <BButton variant="ghost" size="sm" @click="openURL(pr.url)">#{{ pr.number }} {{ pr.title }}</BButton>
                <span class="sheet-pill">{{ pr.state }}</span>
                <BButton variant="ghost" size="sm" :disabled="busy" @click="existing(pr)">{{ t('检查更新') }}</BButton>
              </div>
            </div>
          </BDisclosureGroup>
        </section>
      </template>
    </div>
    <template #footer>
      <BButton :disabled="writing" @click="close">{{ checking ? t('取消检查') : result ? t('关闭') : t('取消') }}</BButton>
      <BButton v-if="!result || result.status === 'uncertain'" variant="secondary" :disabled="!canCheck" @click="prepare">{{ plan || error || result ? t('重新检查 PR') : t('检查 PR') }}</BButton>
      <BButton v-if="plan && !plan.blocked && !result" variant="primary" :disabled="busy || expired" @click="apply">{{ plan.kind === 'link' ? t('确认关联') : t('确认创建 PR') }}</BButton>
    </template>
  </BSheet>
</template>
