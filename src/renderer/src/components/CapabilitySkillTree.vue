<script setup lang="ts">
import { t } from '../i18n'
import { computed, ref } from 'vue'
import { BCheckbox, BTreeView, type TreeNode } from '@buddy-ui/vue'
import { Folder } from '@lucide/vue'
import AgentIcon from './AgentIcon.vue'
import CapabilityInstallationMenu from './CapabilityInstallationMenu.vue'
import { scopeLabel, type ResourceGroup, type Installation } from '../capability-inventory'
import type { CapabilityBatchAction } from '../../../shared/capability-management'
import type { Project } from '../../../shared/protocol'

const props = defineProps<{
  rows: ResourceGroup[]
  projects: Project[]
  project: Project | undefined
  checked: string[]
  selecting: boolean
  busy: boolean
}>()
const emit = defineEmits<{
  open: [name: string, nodeId: string]
  edit: [Installation]
  batch: [CapabilityBatchAction, Installation[]]
  check: [installs: Installation[], selected: boolean]
}>()

type Branch = { id: string; label: string; agent?: string; path?: string; order: number }
interface TreeEntry extends TreeNode {
  agent?: string | undefined
  path?: string | undefined
  count: number
  installs: Installation[]
  row?: ResourceGroup
  description?: string
  disabledSkill?: boolean
}
function scopeBranch(i: Installation): Branch {
  if (i.item.scope === 'project' || i.item.scope === 'local') {
    const path = i.item.projectRoot ?? i.inventory.context.cwd
    const name = props.projects.find((project) => project.path === path)?.name ?? path.split(/[\\/]/).at(-1)
    return { id: path, label: t('项目 · ') + (name || path), path, order: 1 }
  }
  const origin = i.item.origin
  return { id: origin, label: origin === 'user' ? t('全局') : scopeLabel(origin), order: origin === 'user' ? 0 : 2 }
}
const tree = computed(() => {
  const roots = new Map<string, { root: Branch; names: Set<string>; branches: Map<string, { branch: Branch; rows: Map<string, ResourceGroup> }> }>()
  for (const row of props.rows) {
    for (const inst of row.installs) {
      const agent = { id: inst.inventory.context.agentId, label: inst.inventory.agentName, agent: inst.inventory.context.agentId, order: 0 }
      const root: Branch = props.project ? { id: props.project.id, label: props.project.name, path: props.project.path, order: 0 } : agent
      const branch = props.project ? agent : scopeBranch(inst)
      let section = roots.get(root.id)
      if (!section) { section = { root, names: new Set(), branches: new Map() }; roots.set(root.id, section) }
      section.names.add(row.name)
      let scope = section.branches.get(branch.id)
      if (!scope) { scope = { branch, rows: new Map() }; section.branches.set(branch.id, scope) }
      let leaf = scope.rows.get(row.name)
      if (!leaf) { leaf = { ...row, installs: [] }; scope.rows.set(row.name, leaf) }
      leaf.installs.push(inst)
    }
  }
  const nodes = new Map<string, TreeEntry>()
  const branches: string[] = []
  function register(node: TreeEntry) {
    nodes.set(node.id, node)
    if (node.children) branches.push(node.id)
    return node
  }
  const items = [...roots.values()].sort((a, b) => a.root.label.localeCompare(b.root.label)).map(({ root, names, branches: groups }) => {
    const branchChildren = [...groups.values()].sort((a, b) => a.branch.order - b.branch.order || a.branch.label.localeCompare(b.branch.label)).map(({ branch, rows }) => {
      const leafChildren = [...rows.values()].map((row) => {
        const item = row.installs[0]!.item
        return register({
          id: JSON.stringify([root.id, branch.id, row.name]), label: row.name, count: row.installs.length, installs: row.installs, row,
          description: 'description' in item ? item.description : '', disabledSkill: row.installs.every((i) => i.item.enabled === false),
        })
      })
      return register({
        id: JSON.stringify([root.id, branch.id]), label: branch.label, agent: branch.agent, path: branch.path, count: rows.size,
        installs: leafChildren.flatMap((leaf) => leaf.installs),
        children: leafChildren,
      })
    })
    return register({
      id: JSON.stringify([root.id]), label: root.label, agent: root.agent, path: root.path, count: names.size,
      installs: branchChildren.flatMap((child) => child.installs),
      children: branchChildren,
    })
  })
  return { items, nodes, branches }
})
const collapsed = ref(new Set<string>())
const expanded = computed(() => tree.value.branches.filter((id) => !collapsed.value.has(id)))
function setExpanded(ids: string[]) {
  const set = new Set(ids)
  for (const id of tree.value.branches) {
    if (set.has(id)) collapsed.value.delete(id)
    else collapsed.value.add(id)
  }
}
function select(ids: string[]) {
  const node = tree.value.nodes.get(ids[0] ?? '')
  if (!node) return
  if (node.row) {
    if (props.selecting) emit('check', node.installs, checkedState(node.installs) !== true)
    else emit('open', node.row.name, node.id)
  }
  else if (collapsed.value.has(node.id)) collapsed.value.delete(node.id)
  else collapsed.value.add(node.id)
}
const checkedKeys = computed(() => new Set(props.checked))
function checkedCount(installs: Installation[]) {
  return installs.filter((i) => checkedKeys.value.has(i.key)).length
}
function checkedState(installs: Installation[]): boolean | 'indeterminate' {
  if (!installs.length) return false
  const n = checkedCount(installs)
  return n === installs.length || (n ? 'indeterminate' : false)
}
</script>
<template>
  <BTreeView class="cap-skill-tree" :items="tree.items" :model-value="[]" :expanded="expanded" :label="t('按 Agent 与来源浏览 Skills')"
    show-lines @update:expanded="setExpanded" @update:model-value="select">
    <template #label="{ item }">
      <template v-for="node in [tree.nodes.get(item.id)!]" :key="node.id">
        <div
          v-if="node.row"
          class="cap-tree-leaf"
          :data-checked="(selecting && checkedState(node.installs) === true) || undefined"
        >
          <span v-if="selecting" class="cap-tree-check" @click.stop>
            <BCheckbox
              size="sm"
              :label="t('选择 ') + node.label"
              :model-value="checkedState(node.installs)"
              @update:model-value="emit('check', node.installs, $event)"
            />
          </span>
          <button
            type="button"
            tabindex="-1"
            class="cap-tree-skill"
            :data-name="node.label"
            :data-node="node.id"
            :data-disabled-skill="node.disabledSkill || undefined"
            :aria-label="(selecting ? t('选择 ') : t('查看 ')) + node.label"
            :title="node.description || node.label"
          >
            <span class="cap-tree-name"><strong>{{ node.label }}</strong><small v-if="node.disabledSkill">{{ t('已禁用') }}</small><small v-if="node.row.drift || node.row.stateDrift">{{ t('有漂移') }}</small></span>
            <span v-if="node.description" class="cap-tree-description">{{ node.description }}</span>
          </button>
        </div>
        <span v-else class="cap-tree-branch" :title="node.path || node.label">
          <span v-if="selecting" class="cap-tree-check" @click.stop>
            <BCheckbox
              size="sm"
              :label="t('选择 ') + node.label"
              :model-value="checkedState(node.installs)"
              @update:model-value="emit('check', node.installs, $event)"
            />
          </span>
          <AgentIcon v-if="node.agent" :agent="node.agent" /><Folder v-else aria-hidden="true" />{{ node.label }}
        </span>
      </template>
    </template>
    <template #actions="{ item }">
      <template v-for="node in [tree.nodes.get(item.id)!]" :key="node.id">
        <template v-if="node.row">
          <template v-if="selecting">
            <span v-if="node.count > 1" class="cap-tree-count">{{ node.count }}</span>
          </template>
          <template v-else>
            <span class="cap-tree-count">{{ node.count }}</span>
            <CapabilityInstallationMenu kind="skill" :installs="node.row.installs" :label="node.label + t(' 操作')" :busy="busy"
              @edit="emit('edit', $event)" @batch="(action, installs) => emit('batch', action, installs)" />
          </template>
        </template>
        <span v-else class="cap-tree-count" :data-has-selection="(selecting && checkedCount(node.installs) > 0) || undefined">
          <template v-if="selecting && checkedCount(node.installs) > 0">{{ checkedCount(node.installs) }} / {{ node.installs.length }}</template>
          <template v-else>{{ node.count }}{{ node.children && tree.items.includes(node) ? t(' 个 Skill') : '' }}</template>
        </span>
      </template>
    </template>
  </BTreeView>
</template>
<style scoped>
.cap-skill-tree { border-radius: var(--au-radius-small); --au-tree-indent: 19px; --au-icon-size: 15px; }
.cap-skill-tree :deep(.au-tree-scroll) { max-height: none; }
.cap-skill-tree :deep(.au-tree-scroll > .au-scroll-area-viewport) { padding: 0; }
.cap-skill-tree :deep(.au-tree-item) { gap: 6px; min-height: 36px; border-radius: 0; font-size: 13px; }
.cap-skill-tree :deep(.au-tree-item[aria-level='1']) { background: var(--au-bg); min-height: 42px; }
.cap-skill-tree :deep(.au-tree-item[aria-level='1']:not(:first-child)) { border-top: 1px solid var(--au-line); }
.cap-skill-tree :deep(.au-tree-item[aria-level='3']) { min-height: 54px; }
.cap-skill-tree :deep(.au-tree-item[aria-level='3'] > .au-tree-toggle) { display: none; }
.cap-skill-tree :deep(.au-tree-actions) { gap: 6px; }
.cap-tree-branch, .cap-tree-name { display: flex; align-items: center; min-width: 0; gap: 7px; }
.cap-tree-branch { font-weight: 550; overflow-wrap: anywhere; }
.cap-tree-branch > svg { width: 15px; height: 15px; flex: none; }
.cap-tree-count, .cap-tree-description { color: var(--au-text-secondary); font-size: 12px; }
.cap-tree-count { font-variant-numeric: tabular-nums; white-space: nowrap; }
.cap-tree-count[data-has-selection] { color: var(--au-accent-text, var(--au-accent)); font-weight: 500; }
.cap-tree-leaf { display: flex; align-items: center; gap: 10px; width: 100%; min-width: 0; }
.cap-tree-check { flex: none; display: inline-flex; align-items: center; }
.cap-tree-check :deep(.au-field) { gap: 0; }
.cap-tree-check :deep(.au-choice) {
  grid-template-columns: var(--au-choice-mark-size);
  gap: 0;
  min-height: 0;
  padding: 2px;
  align-items: center;
  justify-content: center;
}
.cap-tree-check :deep(.au-choice-mark) { margin-block-start: 0; }
.cap-tree-check :deep(.au-choice-text) {
  position: absolute;
  width: 1px;
  height: 1px;
  clip-path: inset(50%);
  overflow: hidden;
  white-space: nowrap;
}
.cap-tree-skill { flex: 1; min-width: 0; display: grid; gap: 3px; width: 100%; padding: 4px 0; border: 0; background: transparent; color: var(--au-text); font: inherit; text-align: start; cursor: pointer; }
.cap-tree-name strong, .cap-tree-description { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.cap-tree-name strong { font-weight: 550; }
.cap-tree-name small { flex: none; color: var(--au-warning); font-size: 12px; }
.cap-tree-skill[data-disabled-skill] strong { color: var(--au-text-secondary); font-weight: 400; }
.cap-skill-tree :deep(.au-tree-item:has(.cap-tree-leaf[data-checked])),
.cap-skill-tree :deep(.au-tree-item:has(.cap-tree-leaf[data-checked]):hover) {
  background: var(--au-selection-surface);
}
@container capability-content (max-width: 400px) {
  .cap-skill-tree { --au-tree-indent: 12px; }
  .cap-skill-tree :deep(.au-tree-item) { gap: 4px; padding-inline-end: 4px; }
}
</style>
