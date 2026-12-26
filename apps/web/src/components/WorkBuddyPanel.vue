<script setup lang="ts">
import { t } from '../i18n'
import { computed, nextTick, onUnmounted, reactive, ref, watch } from 'vue'
import { BButton, BDisclosureGroup, BSheet, BSpinner, BTextArea, BTextField, BScrollArea } from '@buddy-ui/vue'
import { WORKBUDDY_CALLBACK, type WorkBuddyStatus } from '@kona/shared/workbuddy'
import { WorkBuddyFeed, emptyWorkBuddyFeed } from '../workbuddy-feed'

function api() { if (!window.desktop) throw new Error(t('请在 Kona 桌面应用中配置连接。')); return window.desktop }
const open = defineModel<boolean>('open', { required: true })
const status = ref<WorkBuddyStatus | null>(null)
const clientId = ref(''), secret = ref(''), redirectUri = ref(WORKBUDDY_CALLBACK)
const error = ref(''), notice = ref(''), busy = ref(false), loaded = ref(false), configOpen = ref(true), forgetting = ref(false)
const draft = ref(''), visible = ref(!document.hidden)
const feed = reactive(emptyWorkBuddyFeed())
const messageView = ref<InstanceType<typeof BScrollArea>>(), followMessages = ref(true)
const inbox = new WorkBuddyFeed(feed, { workbuddyMessages: input => api().workbuddyMessages(input) })
let generation = 0, statusSequence = 0
const label = computed(() => !status.value?.secretSet ? t('待配置') : status.value.authorizing ? t('等待浏览器授权') : !status.value.authorized ? t('待授权') : status.value.online === true ? t('本机助手在线') : status.value.online === false ? t('本机助手离线') : t('已授权，尚未检查连接'))
const dirty = computed(() => clientId.value !== status.value?.clientId || redirectUri.value !== status.value?.redirectUri || !!secret.value)
const watching = computed(() => open.value && visible.value && !!status.value?.authorized && !status.value.authorizing && !dirty.value && !busy.value)
watch(watching, value => inbox.setActive(value), { flush: 'sync' })
watch(() => status.value?.authorized, value => { if (!value) inbox.reset() })
watch(() => feed.messages, async () => {
  if (!followMessages.value) return
  await nextTick()
  const view = messageView.value?.viewport
  if (view) view.scrollTop = view.scrollHeight
})
function onMessageScroll(): void {
  const element = messageView.value?.viewport
  if (element) followMessages.value = element.scrollHeight - element.scrollTop - element.clientHeight < 80
}
async function earlierMessages(): Promise<void> {
  const element = messageView.value?.viewport, height = element?.scrollHeight ?? 0, top = element?.scrollTop ?? 0
  followMessages.value = false
  await inbox.earlier(); await nextTick()
  if (element) element.scrollTop = top + element.scrollHeight - height
}
function visibility(): void { visible.value = !document.hidden }
document.addEventListener('visibilitychange', visibility)
function failure(value: unknown): string { return value instanceof Error ? value.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('操作失败') }
async function sync(): Promise<void> {
  const current = generation, sequence = ++statusSequence
  const result = await api().workbuddyStatus()
  if (open.value && current === generation && sequence === statusSequence) status.value = result
}
async function perform<T>(action: () => Promise<T>, apply: (result: T) => void): Promise<void> {
  if (busy.value) return
  const current = generation
  busy.value = true; error.value = ''; notice.value = ''
  try {
    await inbox.whenIdle()
    if (!open.value || current !== generation) return
    const result = await action()
    if (open.value && current === generation) apply(result)
  } catch (value) { if (open.value && current === generation) error.value = failure(value) }
  finally { if (current === generation) busy.value = false }
}
watch(open, value => {
  generation++; statusSequence++; busy.value = false; error.value = ''; notice.value = ''; inbox.reset()
  followMessages.value = true
  if (!value) { secret.value = ''; draft.value = ''; forgetting.value = false; return }
  loaded.value = false
  void perform(() => api().workbuddyStatus(), result => { status.value = result; clientId.value = result.clientId; redirectUri.value = result.redirectUri; loaded.value = true; configOpen.value = !result.authorized })
}, { immediate: true })
const unsubscribe = window.desktop?.onWorkbuddyChange(() => { if (open.value) void sync().catch(value => { if (open.value) error.value = failure(value) }) })
onUnmounted(() => { generation++; inbox.reset(); unsubscribe?.(); document.removeEventListener('visibilitychange', visibility) })
async function save(): Promise<void> {
  const input = { clientId: clientId.value.trim(), clientSecret: secret.value, redirectUri: redirectUri.value.trim() }
  secret.value = ''
  await perform(() => api().configureWorkbuddy(input), result => {
    status.value = result; clientId.value = result.clientId; redirectUri.value = result.redirectUri
    notice.value = t('配置已保存。'); inbox.reset()
  })
}
async function authorize(): Promise<void> { await perform(async () => { await api().authorizeWorkbuddy(); return api().workbuddyStatus() }, result => { status.value = result }) }
async function cancel(): Promise<void> { await perform(async () => { await api().cancelWorkbuddyAuthorization(); return api().workbuddyStatus() }, result => { status.value = result }) }
async function check(): Promise<void> { await perform(() => api().checkWorkbuddy(), result => { status.value = result }) }
async function send(): Promise<void> {
  const text = draft.value
  await perform(() => api().sendWorkbuddy(text), () => {
    followMessages.value = true
    if (draft.value === text) draft.value = ''
    notice.value = t('消息已提交，收到回复后会自动更新。')
    void nextTick(() => { const view = messageView.value?.viewport; if (view) messageView.value?.scrollTo({ top: view.scrollHeight }) })
  })
}
async function forget(): Promise<void> {
  await perform(() => api().forgetWorkbuddy(), result => {
    status.value = result; clientId.value = ''; secret.value = ''; redirectUri.value = WORKBUDDY_CALLBACK
    inbox.reset(); forgetting.value = false; configOpen.value = true
  })
}
</script>

<template>
  <BSheet v-model:open="open" title="WorkBuddy" description="" side="right">
    <div class="workbuddy-panel">
      <p class="muted" role="status">{{ label }}</p>
      <BDisclosureGroup v-model:open="configOpen" :label="t('应用配置')">
        <form class="workbuddy-form" @submit.prevent="save">
          <BTextField v-model="clientId" label="Client ID" autocomplete="off" :disabled="busy || !!status?.authorizing" required />
          <BTextField v-model="secret" label="Client Secret" type="password" autocomplete="new-password" :placeholder="status?.secretSet ? t('已保存；留空保留') : t('填写应用密钥')" :disabled="busy || !!status?.authorizing" />
          <BTextField v-model="redirectUri" :label="t('OAuth 回调地址')" autocomplete="off" :disabled="busy || !!status?.authorizing" />
          <p class="muted">{{ t('在开放平台登记相同回调地址，并启用本机助手读取与调用权限。应用密钥只在本机加密保存。') }}</p>
          <div class="workbuddy-actions"><BButton type="submit" :disabled="busy || !loaded || !!status?.authorizing || !clientId.trim() || (!secret && !status?.secretSet)">{{ t('保存配置') }}</BButton></div>
        </form>
      </BDisclosureGroup>
      <div class="workbuddy-actions">
        <BButton v-if="status?.authorizing" :disabled="busy" @click="cancel">{{ t('取消授权') }}</BButton>
        <BButton v-else :disabled="busy || dirty || !status?.secretSet" @click="authorize">{{ status?.authorized ? t('重新授权') : t('浏览器授权') }}</BButton>
        <BButton v-if="status?.authorized" :disabled="busy || dirty || status.authorizing" @click="check">{{ t('检查在线状态') }}</BButton>
      </div>
      <p v-if="error || status?.error" class="inspection-error" role="alert">{{ error || status?.error }}</p>
      <p v-if="notice" class="muted" role="status">{{ notice }}</p>
      <template v-if="status?.authorized">
        <div class="workbuddy-inbox-heading"><strong>{{ t('本机助手') }}</strong><BSpinner v-if="feed.loading" :label="t('正在读取 WorkBuddy 消息')" size="sm" /><BButton size="sm" :disabled="busy || status.authorizing || feed.loading || dirty" @click="inbox.refresh()">{{ t('刷新消息') }}</BButton></div>
        <p class="muted">{{ t('这是 WorkBuddy 账号的共享消息流，工作目录由 WorkBuddy 管理。任务停止及工具审批请在 WorkBuddy 中处理。') }}</p>
        <p v-if="feed.error" class="inspection-error" role="alert">{{ feed.error }}</p>
        <p v-if="feed.truncated" class="muted">{{ t('历史超过显示上限，当前保留最近消息。更早内容可在 WorkBuddy 查看。') }}</p>
        <BButton v-if="feed.nextOffset !== null" size="sm" :disabled="busy || feed.loading || dirty" @click="earlierMessages">{{ t('加载更早消息') }}</BButton>
        <BScrollArea ref="messageView" class="workbuddy-message-scroll" :label="t('WorkBuddy 消息')" :viewport-attrs="{ role: 'log', class: 'workbuddy-messages' }" @scroll="onMessageScroll">
          <article v-for="message in feed.messages" :key="message.id" class="workbuddy-message" :data-role="message.role"><span class="muted">{{ message.role === 'user' ? t('用户') : 'WorkBuddy' }}<template v-if="message.type !== 'text'"> · {{ message.type }}</template></span><p>{{ message.text }}</p></article>
        </BScrollArea>
        <form class="workbuddy-form" @submit.prevent="send"><BTextArea v-model="draft" :label="t('发送给 WorkBuddy')" :disabled="busy || status.authorizing" /><div class="workbuddy-actions"><BButton type="submit" variant="primary" :disabled="busy || dirty || status.authorizing || status.online !== true || !draft.trim()">{{ t('发送') }}</BButton></div></form>
      </template>
      <template v-if="status?.secretSet">
        <BButton v-if="!forgetting" variant="ghost" :disabled="busy || status.authorizing" @click="forgetting = true">{{ t('移除本机配置') }}</BButton>
        <div v-else class="workbuddy-form"><p class="muted">{{ t('移除本机保存的应用信息和授权凭据，不会撤销开放平台授权或停止 WorkBuddy 任务。') }}</p><div class="workbuddy-actions"><BButton :disabled="busy" @click="forgetting = false">{{ t('取消') }}</BButton><BButton :disabled="busy" @click="forget">{{ t('确认移除') }}</BButton></div></div>
      </template>
    </div>
  </BSheet>
</template>
