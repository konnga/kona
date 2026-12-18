<script setup lang="ts">
import { t } from '../i18n'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { BButton, BCheckbox, BDisclosureGroup, BSelectButton, BSheet, BSpinner, BTextArea, BTextField } from '@buddy-ui/vue'
import type { Session } from '../../../shared/protocol'
import type { PullRequest, PullRequestContext, PullRequestPlan, PullRequestResult } from '../../../shared/pull-requests'
const props = defineProps<{ open: boolean; session: Pick<Session, 'id'>; initialRef?: string }>()
const emit = defineEmits<{ 'update:open': [value: boolean]; changed: [] }>()
const context = ref<PullRequestContext | null>(null), mode = ref<'create' | 'link'>('create'), localRef = ref(''), headRemote = ref(''), baseRemote = ref(''), headBranch = ref(''), baseBranch = ref(''), title = ref(''), body = ref(''), draft = ref(true), url = ref('')
const command = ref('gh'), configOpen = ref(false), account = ref(''), plan = ref<PullRequestPlan | null>(null), result = ref<PullRequestResult | null>(null), error = ref(''), loading = ref(false), checking = ref(false), writing = ref(false), acknowledged = ref(false), now = ref(Date.now())
const busy = computed(() => loading.value || checking.value || writing.value)
const branch = computed(() => context.value?.branches.find(value => value.ref === localRef.value))
const expired = computed(() => !!plan.value && plan.value.expiresAt <= now.value)
const canCheck = computed(() => !busy.value && context.value?.installed && (mode.value === 'link' ? !!context.value.task && !!url.value : !!branch.value && !!headRemote.value && !!baseRemote.value && !!headBranch.value && !!title.value.trim()))
let generation = 0, request = '', owner = '', opener: HTMLElement | null = null, timer: ReturnType<typeof setInterval> | undefined
function failure(cause: unknown) { return cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('PR 操作失败，请重新检查。') }
async function discard(id = request, session = owner) { if (id && session) await window.desktop!.discardPullRequest(session, id).catch(() => {}) }
function invalidate() { generation++; void discard(); request = ''; plan.value = null; result.value = null; error.value = ''; checking.value = false; acknowledged.value = false }
function focus(event: Event) { if (opener?.isConnected) { event.preventDefault(); opener.focus() } }
async function load() {
  const seq = ++generation, id = props.session.id; loading.value = true
  try {
    const value = await window.desktop!.pullRequestContext(id)
    if (seq !== generation) return
    context.value = value; command.value = value.command; configOpen.value = !value.installed
    localRef.value = value.branches.find(b => b.ref === props.initialRef)?.ref || value.currentRef || value.branches[0]?.ref || ''
    headRemote.value = value.remotes.find(r => r.push)?.name || ''; baseRemote.value = value.remotes.find(r => r.name === 'upstream' && r.fetch)?.name || value.remotes.find(r => r.name === 'origin' && r.fetch)?.name || value.remotes.find(r => r.fetch)?.name || ''
    headBranch.value = localRef.value.replace(/^refs\/heads\//, ''); title.value = value.task?.title || ''
  } catch (cause) { if (seq === generation) error.value = failure(cause) }
  finally { loading.value = false }
}
async function configure() {
  if (busy.value) return
  const seq = ++generation; loading.value = true; error.value = ''
  try { const login = await window.desktop!.configureGitHub(command.value); if (seq !== generation) return; account.value = login; await load() }
  catch (cause) { if (seq === generation) error.value = failure(cause) }
  finally { loading.value = false }
}
async function prepare() {
  if (!canCheck.value) return
  const old = request, oldOwner = owner, seq = ++generation, id = props.session.id, rid = crypto.randomUUID(); await discard(old, oldOwner)
  if (seq !== generation) return
  request = rid; owner = id; plan.value = null; result.value = null; error.value = ''; checking.value = true
  try {
    const current = await window.desktop!.pullRequestContext(id); if (seq !== generation) return
    const source = current.branches.find(b => b.ref === localRef.value)
    if (mode.value === 'create' && !source) throw new Error(t('本地分支已不存在。'))
    const input = mode.value === 'link' ? { kind: 'link' as const, revision: current.revision, url: url.value.trim() } : { kind: 'create' as const, revision: current.revision, ref: source!.ref, tip: source!.oid, headRemote: headRemote.value, baseRemote: baseRemote.value, headBranch: headBranch.value.trim(), baseBranch: baseBranch.value.trim(), title: title.value, body: body.value, draft: draft.value }
    const value = await window.desktop!.preparePullRequest(id, rid, input)
    if (seq !== generation) { await discard(rid, id); return }
    plan.value = value; now.value = Date.now()
  } catch (cause) { if (seq === generation) error.value = failure(cause) }
  finally { if (seq === generation) checking.value = false }
}
async function apply() {
  const value = plan.value
  if (!value || busy.value || value.blocked || expired.value || result.value) return
  const seq = generation, id = props.session.id; writing.value = true; request = ''; error.value = ''
  try { const outcome = await window.desktop!.applyPullRequest(id, value.id); if (seq === generation) result.value = outcome; emit('changed') }
  catch (cause) { if (seq === generation) { error.value = failure(cause); plan.value = null } }
  finally { writing.value = false }
}
async function acknowledge() {
  if (!plan.value?.attemptId || !acknowledged.value || busy.value) return
  writing.value = true
  try { await window.desktop!.acknowledgePullRequestAttempt(props.session.id, plan.value.attemptId); invalidate() }
  catch (cause) { error.value = failure(cause) }
  finally { writing.value = false }
}
function existing(value: PullRequest) { invalidate(); mode.value = 'link'; url.value = value.url }
function openURL(value: string) { void window.desktop!.openExternal(value).catch(cause => { error.value = failure(cause) }) }
function close() { if (!writing.value) { invalidate(); emit('update:open', false) } }
watch([mode, localRef, headRemote, baseRemote, headBranch, baseBranch, title, body, draft, url], () => { if (!writing.value) invalidate() })
watch(localRef, value => { headBranch.value = value.replace(/^refs\/heads\//, '') })
watch([() => props.open, () => props.session.id], () => {
  invalidate(); context.value = null; mode.value = 'create'; body.value = ''; baseBranch.value = ''; url.value = ''; draft.value = true; account.value = ''
  if (props.open) { opener = document.activeElement instanceof HTMLElement ? document.activeElement : null; void load() }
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
        <section class="sheet-card pull-request-cli">
          <BDisclosureGroup v-model:open="configOpen" :label="t('GitHub 登录与工具')" variant="plain">
            <div class="pull-request-cli-body">
              <p class="muted">{{ t('使用本机 GitHub CLI 登录，请先运行') }} <code>gh auth login</code>。</p>
              <div class="pull-request-cli-row">
                <BTextField v-model="command" :label="t('gh 可执行文件')" :disabled="busy" />
                <BButton variant="secondary" size="sm" :disabled="busy || !command.trim()" @click="configure">{{ t('检查登录并保存') }}</BButton>
              </div>
              <p v-if="account" role="status" class="sheet-pill" data-tone="success">{{ t('已连接') }} {{ account }}</p>
              <p v-if="!context.installed" role="status" class="git-remote-banner">{{ t('未找到 GitHub CLI，请安装后填写路径。') }}</p>
            </div>
          </BDisclosureGroup>
        </section>
        <div v-if="context.task" class="sheet-segmented pull-request-modes" role="group" :aria-label="t('PR 操作模式')">
          <BButton variant="ghost" size="sm" :disabled="busy" :aria-pressed="mode === 'create'" @click="mode = 'create'">{{ t('新建 PR') }}</BButton>
          <BButton variant="ghost" size="sm" :disabled="busy" :aria-pressed="mode === 'link'" @click="mode = 'link'">{{ t('关联已有 PR') }}</BButton>
        </div>
        <section v-if="mode === 'create'" class="sheet-card pull-request-form">
          <BSelectButton v-model="localRef" :label="t('本地来源分支')" :options="context.branches.map(b => ({ value: b.ref, label: b.name }))" :disabled="busy" />
          <div class="pull-request-fields">
            <BSelectButton v-model="headRemote" :label="t('来源推送仓库')" :options="context.remotes.filter(r => r.push).map(r => ({ value: r.name, label: `${r.name} · ${r.push}` }))" :disabled="busy" />
            <BTextField v-model="headBranch" :label="t('来源远端分支')" :disabled="busy" />
          </div>
          <div class="pull-request-fields">
            <BSelectButton v-model="baseRemote" :label="t('目标仓库')" :options="context.remotes.filter(r => r.fetch).map(r => ({ value: r.name, label: `${r.name} · ${r.fetch}` }))" :disabled="busy" />
            <BTextField v-model="baseBranch" :label="t('目标分支')" :placeholder="t('留空使用仓库默认分支')" :disabled="busy" />
          </div>
          <BTextField v-model="title" :label="t('PR 标题')" :disabled="busy" />
          <BTextArea v-model="body" :label="t('PR 描述')" :rows="4" :max-rows="10" :disabled="busy" />
          <BCheckbox v-model="draft" :label="t('创建为草稿')" :disabled="busy" />
          <p v-if="!context.remotes.some(r => r.push)" class="git-remote-notice-card">{{ t('需要已配置的 github.com 远程。请先在原 Git 工具中配置并推送来源分支。') }}</p>
        </section>
        <section v-else class="sheet-card pull-request-form">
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
            <div><dt>{{ t('来源提交') }}</dt><dd><code>{{ plan.headOid }}</code></dd></div>
            <div><dt>{{ t('目标提交') }}</dt><dd><code>{{ plan.baseOid }}</code></dd></div>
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
