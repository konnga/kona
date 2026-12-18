<script setup lang="ts">
import { t, liveI18n } from '../i18n'
import type { WorkspaceContext } from '../../../shared/workspace'
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { BButton, BCheckbox, BSelectButton, BSheet, BSpinner } from '@buddy-ui/vue'
import type { AgentInfo, Project } from '../../../shared/protocol'
import type {
  CapabilityBatchAction,
  CapabilityChangePlan,
  CapabilityChangeResult,
} from '../../../shared/capability-management'
import type { CapabilityKind, Installation, Inventory, Destination } from '../capability-inventory'
import { destinationOptions, releaseInventory, scanInventory } from '../capability-inventory'
import { invalidateWorkspaceFiles, workspaceDirtyFiles } from '../file-drafts'
import AgentIcon from './AgentIcon.vue'

const props = defineProps<{
  kind: CapabilityKind
  action: CapabilityBatchAction
  sources: Installation[]
  inventories: Inventory[]
  agents: AgentInfo[]
  projects: Project[]
  sessions: WorkspaceContext[]
}>()
const emit = defineEmits<{ close: []; changed: []; recovery: [Inventory] }>()
const transfer = computed(() => props.action === 'copy' || props.action === 'sync')
const verbs = liveI18n(() => ({
  copy: t('安装到其他位置'),
  sync: t('同步已有安装'),
  enable: t('批量启用'),
  disable: t('批量停用'),
  remove: t('批量移除'),
}))
const initial = props.sources[0]?.inventory.context
const scope = ref(initial?.projectId ? 'project:' + initial.projectId : 'user')
const scopeOptions = computed(() => [
  { value: 'user', label: t('用户配置') },
  ...props.projects.map((p) => ({ value: 'project:' + p.id, label: p.name })),
])
const found = shallowRef<Destination[]>([]),
  checked = ref<string[]>([])
const selected = computed(() => found.value.filter((t) => checked.value.includes(t.key)))
const pending = ref(false),
  writing = ref(false),
  scanning = ref(false),
  error = ref('')
const scanIssues = ref<string[]>([]),
  owner = Symbol('destinations')
let controller: AbortController | null = null,
  active = true,
  generation = 0
const stage = ref<'choose' | 'review' | 'result'>('choose')
interface Planned {
  inventory: Inventory
  id: string
  plan?: CapabilityChangePlan
  result?: CapabilityChangeResult
  error?: string
}
const plans = ref<Planned[]>([])
const ready = computed(() =>
  plans.value.filter((p) => p.plan && p.plan.paths.length && !p.result && !p.error),
)
const dirty = computed(() =>
  ready.value.some((p) => workspaceDirtyFiles(p.inventory.context.cwd, props.sessions).length),
)
const reported = (e: unknown) =>
  e instanceof Error
    ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    : t('无法准备变更。')
function select(key: string, on: boolean) {
  checked.value = on ? [...checked.value, key] : checked.value.filter((id) => id !== key)
}

async function loadTargets() {
  if (!transfer.value) return
  controller?.abort()
  const abort = new AbortController()
  controller = abort
  found.value = []
  checked.value = []
  scanIssues.value = []
  scanning.value = true
  const projectId = scope.value === 'user' ? null : scope.value.slice(8)
  try {
    for (const agent of props.agents.filter((agent) => agent.supported)) {
      if (abort.signal.aborted) return
      try {
        const context = await window.desktop!.capabilityContext(agent.id, projectId)
        const existing = props.inventories.find(
          (inventory) =>
            inventory.context.id === context.id && Date.now() - inventory.report.scannedAt < 60000,
        )
        const slice = existing ?? (await scanInventory(context, agent.name, owner, abort.signal, props.kind))
        if (abort.signal.aborted) return
        const targets = destinationOptions([slice], props.kind).filter(
          (d) => d.target.scope === (projectId ? 'project' : 'user'),
        )
        found.value = [...found.value, ...targets]
      } catch (e) {
        if (!abort.signal.aborted) scanIssues.value.push(agent.name + ' · ' + reported(e))
      }
    }
  } finally {
    if (controller === abort) scanning.value = false
  }
}
watch(scope, loadTargets, { immediate: true })

function groupedRequests() {
  const grouping = new Map<string, { inventory: Inventory; sources: Installation[]; targetIds: string[] }>()
  if (transfer.value) {
    const physical = new Set<string>()
    for (const dest of selected.value) {
      const pathKey = JSON.stringify([dest.target.path, dest.target.nodePath])
      if (physical.has(pathKey)) continue
      physical.add(pathKey)
      const group = grouping.get(dest.inventory.context.id) ?? {
        inventory: dest.inventory,
        sources: props.sources,
        targetIds: [],
      }
      group.targetIds.push(dest.target.id)
      grouping.set(dest.inventory.context.id, group)
    }
  } else {
    const physical = new Set<string>()
    for (const source of props.sources) {
      const key = source.item.path + ':' + source.item.id
      if (physical.has(key)) continue
      physical.add(key)
      const group = grouping.get(source.inventory.context.id) ?? {
        inventory: source.inventory,
        sources: [],
        targetIds: [],
      }
      group.sources.push(source)
      grouping.set(source.inventory.context.id, group)
    }
  }
  return [...grouping.values()]
}
async function discard() {
  const old = plans.value
  plans.value = []
  await Promise.all(
    old
      .filter((p) => !p.result)
      .map((p) => window.desktop!.discardCapabilityChange(p.inventory.context.id, p.id).catch(() => {})),
  )
}
async function preview() {
  if (pending.value || writing.value) return
  const seq = ++generation
  pending.value = true
  error.value = ''
  await discard()
  try {
    const groups = groupedRequests()
    if (groups.some((group) => group.sources.length * Math.max(1, group.targetIds.length) > 64)) {
      error.value = t('每个范围一次最多预览 64 项变更，请减少选择。')
      return
    }
    for (const group of groups) {
      if (!active || generation !== seq) return
      const row: Planned = { inventory: group.inventory, id: crypto.randomUUID() }
      plans.value.push(row)
      const index = plans.value.length - 1
      try {
        const plan = await window.desktop!.prepareCapabilityBatch(
          group.inventory.context.id,
          row.id,
          group.inventory.report.revision,
          {
            kind: props.kind,
            action: props.action,
            targetIds: group.targetIds,
            sources: group.sources.map(({ item, inventory }) => ({
              contextId: inventory.context.id,
              revision: inventory.report.revision,
              itemId: item.id,
            })),
          },
        )
        if (!active || seq !== generation) {
          await window.desktop!.discardCapabilityChange(group.inventory.context.id, row.id)
          return
        }
        plans.value[index]!.plan = plan
      } catch (e) {
        if (active && seq === generation) plans.value[index]!.error = reported(e)
      }
    }
    if (active && seq === generation) stage.value = 'review'
  } finally {
    if (seq === generation) pending.value = false
  }
}
async function apply() {
  if (writing.value || dirty.value || !ready.value.length) return
  writing.value = true
  const approved = [...ready.value]
  try {
    for (const row of approved) {
      if (!active) break
      try {
        row.result = await window.desktop!.applyCapabilityChange(row.inventory.context.id, row.id)
        invalidateWorkspaceFiles(row.inventory.context.cwd, props.sessions)
      } catch (e) {
        row.error = reported(e)
      }
    }
    stage.value = 'result'
    if (approved.some((row) => row.result)) emit('changed')
  } finally {
    writing.value = false
  }
}
async function back() {
  ++generation
  await discard()
  stage.value = 'choose'
}
function close() {
  if (!writing.value) emit('close')
}
onBeforeUnmount(() => {
  active = false
  generation++
  controller?.abort()
  releaseInventory(owner)
  void discard()
})
</script>
<template>
  <BSheet
    :open="true"
    :title="verbs[action]"
    description=""
    side="right"
    class="capability-manager"
    :close-on-outside="!writing"
    @update:open="!$event && close()"
  >
    <div class="capability-manager-content">
      <template v-if="stage === 'choose'">
        <div class="cap-batch-chips">
          <span v-for="source in sources" :key="source.key"
            >{{ source.item.name }} · {{ source.inventory.agentName }}</span
          >
        </div>
        <template v-if="transfer">
          <BSelectButton v-model="scope" :label="t('目标范围')" :options="scopeOptions" :disabled="pending" />
          <BSpinner v-if="scanning" :label="t('正在检查目标')" />
          <div v-for="dest in found" :key="dest.key" class="cap-batch-target">
            <AgentIcon :agent="dest.inventory.context.agentId" />
            <BCheckbox
              :label="dest.inventory.agentName + (dest.target.surface ? ' · ' + dest.target.surface : '')"
              :hint="dest.target.path"
              :model-value="checked.includes(dest.key)"
              :disabled="pending"
              @update:model-value="select(dest.key, $event)"
            />
          </div>
          <p v-if="!scanning && !found.length" role="status">{{ t('这个范围没有可写目标。') }}</p>
          <details v-if="scanIssues.length">
            <summary>{{ t('读取失败（') }}{{ scanIssues.length }}）</summary>
            <p v-for="issue in scanIssues" :key="issue">{{ issue }}</p>
          </details>
        </template>
      </template>
      <article v-for="row in stage === 'choose' ? [] : plans" :key="row.id" class="cap-batch-review">
        <strong>{{ row.inventory.agentName }}</strong>
        <p v-if="row.error" class="capability-error" role="alert">{{ row.error }}</p>
        <p v-if="row.result" role="status">{{ row.result.message }}</p>
        <BButton
          v-if="stage === 'result' && row.result"
          size="sm"
          variant="ghost"
          @click="emit('recovery', row.inventory)"
          >{{ t('查看此范围的恢复记录') }}</BButton
        >
        <div v-for="(entry, i) in row.plan?.entries" :key="i">
          <b>{{ entry.name }}</b> · {{ entry.summary }}<code>{{ entry.path }}</code>
        </div>
      </article>
      <p v-if="dirty" role="alert" class="capability-error">{{ t('请先保存或放弃目标目录中的文件草稿。') }}</p>
      <p v-if="error" role="alert" class="capability-error">{{ error }}</p>
    </div>
    <template #footer>
      <BButton :disabled="writing" @click="close">{{ stage === 'result' ? t('完成') : t('取消') }}</BButton>
      <BButton v-if="stage === 'review'" :disabled="writing" @click="back">{{ t('重新选择') }}</BButton>
      <BButton
        v-if="stage === 'choose'"
        variant="primary"
        :disabled="pending || !sources.length || (transfer && !selected.length)"
        @click="preview"
        >{{ pending ? t('正在准备…') : t('预览变更') }}</BButton
      >
      <BButton
        v-if="stage === 'review' && ready.length"
        variant="primary"
        :disabled="writing || dirty"
        @click="apply"
        >{{ writing ? t('正在应用…') : t('应用此变更') }}</BButton
      >
    </template>
  </BSheet>
</template>
<style scoped>
.cap-batch-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.cap-batch-chips span {
  font-size: 12px;
  padding: 3px 7px;
  background: var(--au-surface-muted);
  border-radius: var(--au-radius-small);
}
.cap-batch-target {
  display: flex;
  align-items: center;
  gap: 10px;
}
.cap-batch-target > :last-child {
  min-width: 0;
  overflow-wrap: anywhere;
}
.cap-batch-review {
  display: grid;
  gap: 8px;
}
.cap-batch-review b {
  font-weight: 500;
}
</style>
