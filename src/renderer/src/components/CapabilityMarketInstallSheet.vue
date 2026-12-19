<script setup lang="ts">
import { t } from '../i18n'
import type { WorkspaceContext } from '../../../shared/workspace'
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { BButton, BCheckbox, BSelectButton, BSheet, BSpinner } from '@buddy-ui/vue'
import { Check, CircleAlert } from '@lucide/vue'
import type { AgentId, AgentInfo, Project } from '../../../shared/protocol'
import type { CapabilityMutation } from '../../../shared/capability-management'
import type { McpMarketCandidate, SkillMarketBundle } from '../../../shared/capability-market'
import type { CapabilityKind, Destination, Inventory } from '../capability-inventory'
import { destinationOptions, releaseInventory, scanInventory } from '../capability-inventory'
import { invalidateWorkspaceFiles, workspaceDirtyFiles } from '../file-drafts'
import { useAppToast } from '../toast'
import AgentIcon from './AgentIcon.vue'

const props = defineProps<{
  open: boolean
  kind: CapabilityKind
  skill?: SkillMarketBundle | null
  mcp?: McpMarketCandidate | null
  agents: AgentInfo[]
  projects: Project[]
  inventories: Inventory[]
  sessions: WorkspaceContext[]
  defaultAgent?: AgentId | 'all'
  defaultScope?: string
}>()
const emit = defineEmits<{ close: []; changed: [] }>()
const toast = useAppToast()

const itemName = computed(() =>
  props.kind === 'skill' ? (props.skill?.name ?? '') : (props.mcp?.input.name ?? ''),
)
const initialScope = computed(() => {
  if (props.defaultScope?.startsWith('project:')) {
    const id = props.defaultScope.slice(8)
    if (props.projects.some((p) => p.id === id)) return props.defaultScope
  }
  return 'user'
})
const scope = ref(initialScope.value)
const scopeOptions = computed(() => [
  { value: 'user', label: t('全局') },
  ...props.projects.map((p) => ({ value: 'project:' + p.id, label: p.name })),
])

const found = shallowRef<Destination[]>([])
const checked = ref<string[]>([])
const scanning = ref(false)
const installing = ref(false)
const scanIssues = ref<string[]>([])

interface InstallOutcome {
  key: string
  agentId: string
  agentName: string
  label: string
  path: string
  ok: boolean
  message: string
}
const outcomes = ref<InstallOutcome[]>([])

const owner = Symbol('market-install')
let controller: AbortController | null = null
let active = true

const fail = (cause: unknown) =>
  cause instanceof Error
    ? cause.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
    : t('配置操作失败。')

function isCompatible(dest: Destination) {
  if (props.kind !== 'mcp' || !props.mcp) return true
  const transports = dest.target.transports
  return !transports || transports.includes(props.mcp.input.transport)
}

function isAlreadyInstalled(dest: Destination) {
  const name = itemName.value
  if (!name) return false
  const items = props.kind === 'skill' ? dest.inventory.report.skills : dest.inventory.report.mcp
  return items.some((item) => item.name === name && item.targetId === dest.target.id)
}

const compatibleTargets = computed(() => found.value.filter(isCompatible))
const selectedTargets = computed(() =>
  compatibleTargets.value.filter((dest) => checked.value.includes(dest.key)),
)
const allSelectedState = computed<boolean | 'indeterminate'>(() => {
  if (!compatibleTargets.value.length || !selectedTargets.value.length) return false
  return selectedTargets.value.length === compatibleTargets.value.length ? true : 'indeterminate'
})

function toggleTarget(key: string, on: boolean) {
  if (installing.value) return
  checked.value = on ? [...new Set([...checked.value, key])] : checked.value.filter((k) => k !== key)
}

function toggleAll(on: boolean) {
  if (installing.value) return
  checked.value = on ? compatibleTargets.value.map((d) => d.key) : []
}

async function loadTargets() {
  controller?.abort()
  const abort = new AbortController()
  controller = abort
  found.value = []
  checked.value = []
  scanIssues.value = []
  outcomes.value = []
  scanning.value = true
  const projectId = scope.value === 'user' ? null : scope.value.slice(8)
  try {
    const collected: Destination[] = []
    for (const agent of props.agents.filter((a) => a.supported)) {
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
        collected.push(...targets)
        found.value = [...collected]
      } catch (e) {
        if (!abort.signal.aborted) scanIssues.value.push(agent.name + ' · ' + fail(e))
      }
    }
    if (abort.signal.aborted) return
    const eligible = collected.filter(isCompatible)
    if (props.defaultAgent && props.defaultAgent !== 'all') {
      const preferred = eligible.filter((d) => d.inventory.context.agentId === props.defaultAgent)
      const fresh = preferred.filter((d) => !isAlreadyInstalled(d))
      checked.value = (fresh.length ? fresh : preferred).slice(0, 1).map((d) => d.key)
    } else if (eligible.length === 1) {
      checked.value = [eligible[0]!.key]
    }
  } finally {
    if (controller === abort) scanning.value = false
  }
}

watch(scope, () => void loadTargets(), { immediate: true })

async function install() {
  if (installing.value || scanning.value || !selectedTargets.value.length) return
  installing.value = true
  outcomes.value = []
  const seenPhysical = new Set<string>()
  const queue: Destination[] = []
  for (const dest of selectedTargets.value) {
    const physicalKey = JSON.stringify([dest.target.path, dest.target.nodePath])
    if (seenPhysical.has(physicalKey)) continue
    seenPhysical.add(physicalKey)
    queue.push(dest)
  }

  const results: InstallOutcome[] = []
  try {
    for (const dest of queue) {
      if (!active) break
      const base = {
        key: dest.key,
        agentId: dest.inventory.context.agentId,
        agentName: dest.inventory.agentName,
        label: dest.target.label,
        path: dest.target.path,
      }
      if (workspaceDirtyFiles(dest.inventory.context.cwd, props.sessions).length > 0) {
        results.push({ ...base, ok: false, message: t('请先处理此工作目录的未保存草稿。') })
        continue
      }
      const mutation: CapabilityMutation =
        props.kind === 'mcp' && props.mcp
          ? {
              kind: 'mcp',
              action: 'create',
              targetId: dest.target.id,
              itemId: null,
              definition: props.mcp.input,
            }
          : {
              kind: 'skill',
              action: 'create',
              targetId: dest.target.id,
              itemId: null,
              name: props.skill!.name,
              text: props.skill!.text,
              files: props.skill!.files.map((f) => ({ ...f })),
            }
      let planId = ''
      try {
        const plan = await window.desktop!.prepareCapabilityChange(
          dest.inventory.context.id,
          crypto.randomUUID(),
          dest.inventory.report.revision,
          mutation,
        )
        planId = plan.id
        if (!active) {
          await window.desktop!.discardCapabilityChange(dest.inventory.context.id, plan.id).catch(() => {})
          break
        }
        const applied = await window.desktop!.applyCapabilityChange(dest.inventory.context.id, plan.id)
        planId = ''
        invalidateWorkspaceFiles(dest.inventory.context.cwd, props.sessions)
        results.push({ ...base, ok: true, message: applied.message })
      } catch (cause) {
        if (planId) {
          await window.desktop!.discardCapabilityChange(dest.inventory.context.id, planId).catch(() => {})
        }
        results.push({ ...base, ok: false, message: fail(cause) })
      }
    }
    if (!active) return
    outcomes.value = results
    const succeeded = results.filter((r) => r.ok)
    const failed = results.filter((r) => !r.ok)
    if (succeeded.length) emit('changed')
    if (failed.length === 0 && succeeded.length > 0) {
      toast.notify({
        title: t('已安装{0}', { 0: itemName.value ? ` ${itemName.value}` : '' }),
        description:
          succeeded.length > 1
            ? t('已安装到 {0} 个位置', { 0: succeeded.length })
            : `${succeeded[0]!.agentName} · ${succeeded[0]!.label}`,
        tone: 'success',
        duration: 3000,
      })
      emit('close')
    }
  } finally {
    installing.value = false
  }
}

function close() {
  if (!installing.value) emit('close')
}

onBeforeUnmount(() => {
  active = false
  controller?.abort()
  releaseInventory(owner)
})
</script>
<template>
  <BSheet
    :open="open"
    :title="kind === 'skill' ? t('安装 Skill') : t('安装 MCP')"
    description=""
    side="right"
    class="capability-manager market-install-sheet"
    :close-on-outside="!installing"
    @update:open="!$event && close()"
  >
    <div class="market-install-body">
      <div class="market-install-item">
        <strong>{{ itemName }}</strong>
        <small v-if="kind === 'skill' && skill?.files.length">
          {{ skill.files.length }} {{ t('个附属文件，随 Skill 保存。') }}
        </small>
        <small v-else-if="kind === 'mcp' && mcp">
          {{ mcp.input.transport }}<template v-if="mcp.requiredSecrets.length"> · {{ t('需要的变量') }}：{{ mcp.requiredSecrets.join('、') }}</template>
        </small>
      </div>

      <template v-if="outcomes.length">
        <p v-if="outcomes.some((o) => !o.ok)" role="alert" class="capability-error">
          {{ t('安装完成，但有 {0} 个位置失败', { 0: outcomes.filter((o) => !o.ok).length }) }}
        </p>
        <ul class="market-install-results">
          <li v-for="entry in outcomes" :key="entry.key" :data-ok="entry.ok || undefined">
            <div class="market-install-result-head">
              <Check v-if="entry.ok" class="is-ok" aria-hidden="true" />
              <CircleAlert v-else class="is-err" aria-hidden="true" />
              <AgentIcon :agent="entry.agentId" />
              <strong>{{ entry.agentName }}</strong>
              <span class="market-install-target-label">{{ entry.label }}</span>
            </div>
            <p class="market-install-result-msg">{{ entry.message }}</p>
          </li>
        </ul>
      </template>

      <template v-else>
        <div v-if="scopeOptions.length > 1" class="market-install-scope">
          <BSelectButton
            v-model="scope"
            :label="t('安装范围')"
            :options="scopeOptions"
            :disabled="installing"
          />
        </div>

        <div class="market-install-section-head">
          <span>{{ t('目标位置') }}</span>
          <span v-if="compatibleTargets.length > 1" class="market-install-select-all">
            <BCheckbox
              size="sm"
              :label="t('全选')"
              :disabled="installing || scanning"
              :model-value="allSelectedState"
              @update:model-value="toggleAll"
            />
          </span>
        </div>

        <div v-if="scanning && !found.length" class="market-install-loading" role="status">
          <BSpinner size="sm" :label="t('正在扫描可用位置…')" />
          <span>{{ t('正在扫描可用位置…') }}</span>
        </div>

        <p v-else-if="!scanning && !found.length" class="market-install-empty">
          {{ t('没有可用的安装位置') }}
        </p>

        <ul v-if="found.length" class="market-install-targets">
          <li
            v-for="dest in found"
            :key="dest.key"
            class="market-install-target"
            :data-checked="checked.includes(dest.key) || undefined"
            :data-disabled="(!isCompatible(dest) || installing) || undefined"
            @click="isCompatible(dest) && toggleTarget(dest.key, !checked.includes(dest.key))"
          >
            <span class="market-install-check" @click.stop>
              <BCheckbox
                size="sm"
                :label="dest.inventory.agentName + ' · ' + dest.target.label"
                :disabled="!isCompatible(dest) || installing"
                :model-value="checked.includes(dest.key)"
                @update:model-value="toggleTarget(dest.key, $event)"
              />
            </span>
            <span class="market-install-target-info">
              <span class="market-install-target-title">
                <AgentIcon :agent="dest.inventory.context.agentId" />
                <strong>{{ dest.inventory.agentName }}</strong>
                <span class="market-install-target-label">{{ dest.target.label }}</span>
                <span v-if="isAlreadyInstalled(dest)" class="market-install-badge">{{ t('已安装') }}</span>
                <span v-else-if="!isCompatible(dest) && mcp" class="market-install-badge is-warn">
                  {{ t('不支持 {0}', { 0: mcp.input.transport }) }}
                </span>
              </span>
              <code class="market-install-path" :title="dest.target.path">{{ dest.target.path }}</code>
            </span>
          </li>
        </ul>

        <div v-if="scanning && found.length" class="market-install-loading is-inline" role="status">
          <BSpinner size="sm" :label="t('正在扫描可用位置…')" />
        </div>

        <p v-for="issue in scanIssues" :key="issue" class="capability-error">{{ issue }}</p>
      </template>
    </div>

    <template #footer>
      <template v-if="outcomes.length">
        <BButton variant="primary" size="sm" @click="close">{{ t('完成') }}</BButton>
      </template>
      <template v-else>
        <BButton variant="ghost" size="sm" :disabled="installing" @click="close">{{ t('取消') }}</BButton>
        <BButton
          variant="primary"
          size="sm"
          :disabled="!selectedTargets.length || installing || scanning"
          @click="install"
        >
          {{
            installing
              ? t('正在安装…')
              : selectedTargets.length > 1
                ? t('安装到 {0} 个位置', { 0: selectedTargets.length })
                : t('安装')
          }}
        </BButton>
      </template>
    </template>
  </BSheet>
</template>
<style scoped>
.market-install-body {
  display: grid;
  gap: 14px;
  min-width: 0;
}
.market-install-item {
  display: grid;
  gap: 4px;
  padding: 10px 12px;
  border: 1px solid var(--au-line);
  border-radius: var(--au-radius-control);
  background: var(--au-bg);
}
.market-install-item strong {
  font-size: 14px;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.market-install-item small {
  color: var(--au-text-secondary);
  font-size: 12px;
  overflow-wrap: anywhere;
}
.market-install-scope {
  display: grid;
}
.market-install-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  color: var(--au-text-secondary);
}
.market-install-select-all :deep(.au-choice) {
  min-height: 24px;
  padding: 0 2px;
  font-size: 12px;
}
.market-install-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 20px 8px;
  color: var(--au-text-secondary);
  font-size: 13px;
}
.market-install-loading.is-inline {
  padding: 4px 0;
}
.market-install-empty {
  margin: 0;
  padding: 20px 8px;
  text-align: center;
  color: var(--au-text-secondary);
  font-size: 13px;
}
.market-install-targets,
.market-install-results {
  list-style: none;
  margin: 0;
  padding: 0;
  border: 1px solid var(--au-line);
  border-radius: var(--au-radius-control);
  background: var(--au-surface);
  overflow: hidden;
}
.market-install-targets li + li,
.market-install-results li + li {
  border-top: 1px solid var(--au-line);
}
.market-install-target {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 12px;
  cursor: pointer;
  transition: background-color 120ms ease;
}
.market-install-target:hover:not([data-disabled]) {
  background: var(--au-surface-muted);
}
.market-install-target[data-checked] {
  background: var(--au-selection-surface);
}
.market-install-target[data-disabled] {
  opacity: 0.55;
  cursor: not-allowed;
}
.market-install-check {
  flex: none;
  display: inline-flex;
  align-items: center;
  margin-top: 1px;
}
.market-install-check :deep(.au-field) {
  gap: 0;
}
.market-install-check :deep(.au-choice) {
  grid-template-columns: var(--au-choice-mark-size);
  gap: 0;
  min-height: 0;
  padding: 2px;
  align-items: center;
  justify-content: center;
}
.market-install-check :deep(.au-choice-mark) {
  margin-block-start: 0;
}
.market-install-check :deep(.au-choice-text) {
  position: absolute;
  width: 1px;
  height: 1px;
  clip-path: inset(50%);
  overflow: hidden;
  white-space: nowrap;
}
.market-install-target-info {
  display: grid;
  flex: 1;
  min-width: 0;
  gap: 3px;
}
.market-install-target-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
  font-size: 13px;
}
.market-install-target-title > svg,
.market-install-target-title > img,
.market-install-result-head > svg,
.market-install-result-head > img {
  width: 14px;
  height: 14px;
  flex: none;
}
.market-install-target-title strong {
  font-weight: 550;
}
.market-install-target-label {
  color: var(--au-text-secondary);
  font-size: 12px;
}
.market-install-badge {
  padding: 0 6px;
  border-radius: 999px;
  background: var(--au-selection-surface);
  color: var(--au-accent-text, var(--au-accent));
  font-size: 11px;
  font-weight: 500;
}
.market-install-badge.is-warn {
  background: color-mix(in srgb, var(--au-warning) 14%, var(--au-surface));
  color: var(--au-warning);
}
.market-install-path {
  color: var(--au-text-tertiary);
  font: 11.5px/1.45 var(--au-font-mono);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.market-install-results li {
  display: grid;
  gap: 4px;
  padding: 10px 12px;
}
.market-install-result-head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
}
.market-install-result-head .is-ok {
  color: var(--au-success, var(--au-accent));
}
.market-install-result-head .is-err {
  color: var(--au-danger);
}
.market-install-result-msg {
  margin: 0;
  color: var(--au-text-secondary);
  font-size: 12px;
  overflow-wrap: anywhere;
}
</style>
