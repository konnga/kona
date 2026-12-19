<script setup lang="ts">
import { t, intlLocale } from '../i18n'
import { computed, nextTick, ref, watch } from 'vue'
import { BButton, BScrollArea, BSearchField, BSelectButton, BSheet, BSpinner } from '@buddy-ui/vue'
import { ChevronLeft } from '@lucide/vue'
import ConversationTimeline from './ConversationTimeline.vue'
import AgentSelectButton from './AgentSelectButton.vue'
import { captureConversationScroll, restoreConversationScroll } from '../conversation-scroll'
import type { AgentId, AgentInfo, ChatItem, Project, Session } from '../../../shared/protocol'
import { NATIVE_HISTORY_AGENTS, type NativeThread } from '../../../shared/native-history'

const props = defineProps<{ projects: Project[]; agents: AgentInfo[]; target: Session | null; projectId?: string; preferredAgent?: AgentId }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ select: [session: Session] }>()
const project = ref(''), query = ref(''), threads = ref<NativeThread[]>([]), selected = ref<NativeThread | null>(null)
const items = ref<ChatItem[]>([]), listCursor = ref<string | null>(null), historyCursor = ref<string | null>(null)
const historyScroll = ref<{ viewport?: HTMLElement }>()
const historyTimeline = ref<InstanceType<typeof ConversationTimeline>>()
const busy = ref(false), error = ref(''), linking = ref(false)
const records = ref(false)
const visitedList = new Set<string>(), visitedHistory = new Set<string>()
const agentId = ref<AgentId>('codex'), listedQuery = ref('')
const historyAgents = computed(() => NATIVE_HISTORY_AGENTS.flatMap(id => props.agents.filter(agent => agent.id === id && agent.installed)))
const available = computed(() => historyAgents.value.some(agent => agent.id === agentId.value))
const agentName = computed(() => props.agents.find(agent => agent.id === agentId.value)?.name ?? 'Agent')
const scopedProject = computed(() => props.projects.find(project => project.id === props.projectId))
let generation = 0
function api() { if (!window.desktop) throw new Error(t('请在桌面应用中读取原生会话。')); return window.desktop }
function message(value: unknown): string { return value instanceof Error ? value.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('读取原生会话失败') }
watch([open, () => props.projectId, () => props.target?.id], ([value]) => {
  generation++; busy.value = false; linking.value = false; error.value = ''; selected.value = null; threads.value = []; items.value = []; query.value = ''
  listCursor.value = null; historyCursor.value = null; visitedList.clear(); visitedHistory.clear()
  if (!value) return
  project.value = props.target?.projectId ?? props.projects.find(project => project.id === props.projectId)?.id ?? props.projects[0]?.id ?? ''
  agentId.value = props.target?.agentId ?? historyAgents.value.find(agent => agent.id === props.preferredAgent)?.id ?? historyAgents.value[0]?.id ?? 'codex'
  if (props.target && NATIVE_HISTORY_AGENTS.includes(props.target.agentId) && props.target.nativeId) void read(props.target.nativeId)
  else if (project.value && available.value) void list()
}, { immediate: true })
async function list(more = false): Promise<void> {
  if (!project.value || busy.value) return
  more = more && query.value.trim() === listedQuery.value
  const seq = ++generation, cursor = more ? listCursor.value : null
  busy.value = true; error.value = ''; selected.value = null; items.value = []; historyCursor.value = null
  if (!more) { threads.value = []; listCursor.value = null; visitedList.clear(); listedQuery.value = query.value.trim() }
  try {
    if (cursor && visitedList.has(cursor)) throw new Error(t('Agent 返回了重复的分页位置，请刷新列表。'))
    const result = await api().nativeSessions({ projectId: project.value, agentId: agentId.value, ...(cursor ? { cursor } : {}), ...(listedQuery.value ? { search: listedQuery.value } : {}) })
    if (generation !== seq) return
    if (cursor) visitedList.add(cursor)
    threads.value = [...new Map([...threads.value, ...result.threads].map(thread => [thread.id, thread])).values()]
    listCursor.value = result.nextCursor
  } catch (value) { if (generation === seq) error.value = message(value) }
  finally { if (generation === seq) busy.value = false }
}
async function read(id: string, more = false): Promise<void> {
  if (busy.value) return
  const seq = ++generation, cursor = more ? historyCursor.value : null
  busy.value = true; error.value = ''
  if (!more) { selected.value = threads.value.find(thread => thread.id === id) ?? null; items.value = []; historyCursor.value = null; visitedHistory.clear() }
  try {
    if (cursor && visitedHistory.has(cursor)) throw new Error(t('Agent 返回了重复的分页位置，请重新打开历史。'))
    const page = await api().nativeHistory({ projectId: project.value, agentId: agentId.value, nativeId: id, ...(cursor ? { cursor } : {}) })
    if (generation !== seq) return
    const viewport = historyScroll.value?.viewport
    const saved = more && viewport ? historyTimeline.value?.captureAnchor() ?? captureConversationScroll(viewport) : null
    if (cursor) visitedHistory.add(cursor)
    selected.value = page.thread
    items.value = [...new Map([...page.items, ...items.value].map(item => [item.id, item])).values()]
    historyCursor.value = page.nextCursor
    await nextTick()
    if (generation !== seq) return
    if (more) {
      await historyTimeline.value?.showEarlier(50, () => generation === seq)
      if (generation === seq && saved && viewport) restoreConversationScroll(viewport, saved, historyTimeline.value)
    } else if (historyScroll.value?.viewport) {
      historyScroll.value.viewport.scrollTop = historyScroll.value.viewport.scrollHeight
    }
  } catch (value) { if (generation === seq) error.value = message(value) }
  finally { if (generation === seq) busy.value = false }
}
function onHistoryScroll() {
  const viewport = historyScroll.value?.viewport
  if (!viewport || busy.value || !selected.value) return
  if (viewport.scrollHeight <= viewport.clientHeight + 40 || viewport.scrollTop >= 200) return
  if (historyTimeline.value?.hasHidden()) {
    void historyTimeline.value.showEarlier(60)
    return
  }
  if (historyCursor.value) void read(selected.value.id, true)
}
async function link(): Promise<void> {
  if (!selected.value || linking.value || busy.value) return
  const seq = generation
  linking.value = true; error.value = ''
  try {
    const session = await api().linkNativeSession({ projectId: project.value, agentId: agentId.value, nativeId: selected.value.id })
    if (generation !== seq) return
    emit('select', session); open.value = false
  } catch (value) { if (generation === seq) error.value = message(value) }
  finally { if (generation === seq) linking.value = false }
}
</script>

<template>
  <BSheet v-model:open="open" :title="selected?.title ?? (scopedProject ? t('{0} 的原生会话', { 0: scopedProject.name }) : t('原生会话'))" description="" side="right" class="native-sessions-panel">
    <div class="native-sessions-content">
      <template v-if="!selected">
        <div class="native-filters">
          <div class="native-select-row" :data-single="!!scopedProject || undefined">
            <AgentSelectButton v-model="agentId" :agents="historyAgents" :label="t('原生会话 Agent')" :disabled="busy || linking" @update:model-value="list()" />
            <BSelectButton v-if="!scopedProject" v-model="project" :label="t('原生会话项目')" :options="projects.map(entry => ({ value: entry.id, label: entry.name }))" :disabled="busy || linking" @update:model-value="list()" />
          </div>
          <form class="native-search" @submit.prevent="list()">
            <BSearchField v-model="query" :label="t('搜索原生会话')" hidden-label :placeholder="t('搜索会话')" :disabled="busy" />
            <BButton variant="secondary" size="sm" type="submit" :disabled="busy || !project || !available">{{ t('查询') }}</BButton>
          </form>
        </div>
        <p v-if="!available" class="git-remote-empty-card">{{ t('先在 Agent 设置中配置支持原生历史的 Agent。') }}</p>
        <p v-else-if="!project" class="git-remote-empty-card">{{ t('先添加项目，再查看对应目录的原生会话。') }}</p>
        <div v-else-if="threads.length" class="native-thread-list">
          <BButton v-for="thread in threads" :key="thread.id" variant="ghost" class="native-thread" :disabled="busy" @click="read(thread.id)">
            <span>{{ thread.title }}</span>
            <time v-if="thread.updatedAt">{{ new Date(thread.updatedAt).toLocaleDateString(intlLocale()) }}</time>
          </BButton>
        </div>
        <p v-if="!busy && available && project && !threads.length && !error" class="git-remote-empty-card">{{ listCursor ? t('本页没有匹配会话，可继续加载。') : t('此项目没有匹配的 {0} 会话。', { 0: agentName }) }}</p>
        <div v-if="listCursor" class="native-more-row">
          <BButton variant="secondary" size="sm" :disabled="busy" @click="list(true)">{{ t('更多会话') }}</BButton>
        </div>
      </template>
      <template v-else>
        <div class="native-history-actions">
          <BButton variant="ghost" size="sm" :disabled="busy || linking" @click="list()"><ChevronLeft aria-hidden="true" />{{ t('返回列表') }}</BButton>
          <BButton variant="ghost" size="sm" :aria-pressed="records" @click="records = !records">{{ records ? t('精简会话') : t('逐条记录') }}</BButton>
        </div>
        <BScrollArea ref="historyScroll" :label="t('原生会话历史')" class="native-history-scroll" @scroll="onHistoryScroll">
          <div class="native-history-items">
            <ConversationTimeline ref="historyTimeline" paged :native-context="{ projectId: project, agentId, nativeId: selected.id, ...(target ? { sessionId: target.id } : {}) }" :items="items" :scope="`preview:${agentId}:${selected.id}`" :ungrouped="records" />
            <p v-if="!busy && !items.length && !error" class="muted history-empty">{{ t('尚无消息。') }}</p>
          </div>
        </BScrollArea>
        <p v-if="selected.active" class="muted native-history-hint">{{ t('原生会话正在运行，可以查看；发送新任务需等待当前运行结束。') }}</p>
        <p v-else class="muted native-history-hint">{{ t('继续前请结束其他客户端中的同一任务，旧历史由') }} {{ agentName }} {{ t('保管。') }}</p>
      </template>
      <div v-if="busy" class="git-remote-loading"><BSpinner :label="t('正在读取原生历史')" size="sm" /></div>
      <p v-if="error" class="inspection-error" role="alert">{{ error }}</p>
    </div>
    <template v-if="selected" #footer><BButton variant="primary" :disabled="busy || linking" @click="link">{{ linking ? t('正在打开…') : t('在 Kona 中打开') }}</BButton></template>
  </BSheet>
</template>
