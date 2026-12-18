<script setup lang="ts">
import { t } from '../i18n'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { BButton, BScrollArea } from '@buddy-ui/vue'
import {
  Compass,
  Cpu,
  FileDiff,
  GitBranch,
  Layers,
  Minimize2,
  Plus,
  SearchCode,
  Shield,
  ShieldAlert,
  Sparkles,
  Users,
  X,
  Zap,
} from '@lucide/vue'
import type { AgentId, Session } from '../../../shared/protocol'
import { capabilityVersion, releaseInventory, scanInventory } from '../capability-inventory'
import {
  filterSlashCommands,
  filterSlashSkills,
  type ComposerSlashCommand,
  type ComposerSlashCommandId,
  type ComposerSlashSkill,
} from '../composer-slash'

const props = defineProps<{
  open: boolean
  query: string
  agentId: AgentId
  agentName: string
  projectId: string
  session: Session | null
  canDelegate: boolean
}>()

const emit = defineEmits<{
  close: []
  runCommand: [id: ComposerSlashCommandId]
  selectSkill: [skill: ComposerSlashSkill]
}>()

const skills = ref<ComposerSlashSkill[]>([])
const loadingSkills = ref(false)
const activeIndex = ref(0)
const listHost = ref<HTMLElement>()
const owner = Symbol('composer-slash-skills')
let loadedKey = ''
let controller: AbortController | null = null

const scopeKey = computed(() =>
  JSON.stringify([props.session?.id ?? '', props.agentId, props.projectId, capabilityVersion.value]),
)

async function loadSkills() {
  if (!props.open || !window.desktop?.capabilityContext || !window.desktop?.inspectAgentCapabilities) return
  const key = scopeKey.value
  if (loadedKey === key) return
  controller?.abort()
  const run = new AbortController()
  controller = run
  loadingSkills.value = true
  try {
    const context = props.session ?? await window.desktop.capabilityContext(props.agentId, props.projectId || null)
    const inv = await scanInventory(context, props.agentName, owner, run.signal, 'skill')
    if (run.signal.aborted) return
    const seen = new Set<string>()
    const list: ComposerSlashSkill[] = []
    for (const item of inv.report.skills) {
      if (!item.enabled || item.problem || seen.has(item.name)) continue
      seen.add(item.name)
      list.push({
        id: item.id,
        name: item.name,
        description: item.description || item.path,
        scope: item.scope === 'project' ? 'project' : 'global',
      })
    }
    skills.value = list
    loadedKey = key
  } catch {
    if (!run.signal.aborted) skills.value = []
  } finally {
    if (controller === run) loadingSkills.value = false
  }
}

watch([() => props.open, scopeKey], ([open, key], previous) => {
  if (previous && key !== previous[1]) {
    loadedKey = ''
    skills.value = []
  }
  if (open) void loadSkills()
}, { immediate: true })

onBeforeUnmount(() => {
  controller?.abort()
  releaseInventory(owner)
})

const matchedCommands = computed(() =>
  filterSlashCommands(props.query, { hasSession: Boolean(props.session), canDelegate: props.canDelegate }),
)
const matchedSkills = computed(() => filterSlashSkills(props.query, skills.value))

type FlatRow =
  | { kind: 'command'; command: ComposerSlashCommand }
  | { kind: 'skill'; skill: ComposerSlashSkill }

const flatRows = computed<FlatRow[]>(() => [
  ...matchedCommands.value.map(command => ({ kind: 'command' as const, command })),
  ...matchedSkills.value.map(skill => ({ kind: 'skill' as const, skill })),
])

watch([() => props.open, () => props.query], () => {
  activeIndex.value = 0
})

watch(() => flatRows.value.length, count => {
  activeIndex.value = count > 0 ? Math.min(activeIndex.value, count - 1) : 0
})

function commandIcon(id: ComposerSlashCommandId) {
  switch (id) {
    case 'plan': return Compass
    case 'default': return Shield
    case 'auto': return Zap
    case 'full-access': return ShieldAlert
    case 'review': return SearchCode
    case 'compact': return Minimize2
    case 'diff': return FileDiff
    case 'worktree': return GitBranch
    case 'delegate': return Users
    case 'new': return Plus
    case 'skills': return Layers
    case 'providers': return Cpu
  }
}

function scrollActiveIntoView() {
  void nextTick(() => {
    const active = listHost.value?.querySelector<HTMLElement>('.slash-row[data-active]')
    active?.scrollIntoView({ block: 'nearest' })
  })
}

function move(delta: number): void {
  const count = flatRows.value.length
  if (!count) return
  activeIndex.value = (activeIndex.value + delta + count) % count
  scrollActiveIntoView()
}

function selectActive(): boolean {
  const row = flatRows.value[activeIndex.value]
  if (!row) return false
  if (row.kind === 'command') emit('runCommand', row.command.id)
  else emit('selectSkill', row.skill)
  return true
}

function hasItems(): boolean {
  return flatRows.value.length > 0
}

defineExpose({ move, selectActive, hasItems })
</script>

<template>
  <div v-if="open" class="slash-popup settings-card" role="dialog" :aria-label="t('斜杠命令与 Skills')">
    <header class="slash-popup-head">
      <span class="slash-popup-title">{{ t('命令与 Skills') }}</span>
      <BButton size="sm" variant="ghost" icon-only :aria-label="t('关闭命令菜单')" @click="emit('close')"><X aria-hidden="true" /></BButton>
    </header>
    <div ref="listHost">
      <BScrollArea :label="t('命令候选项')" class="slash-popup-list">
        <p v-if="!flatRows.length && !loadingSkills" class="muted slash-empty">{{ t('没有匹配的命令或 Skill。') }}</p>
        <template v-if="matchedCommands.length">
          <div class="slash-group-label">{{ t('快捷命令') }}</div>
          <button
            v-for="(cmd, idx) in matchedCommands"
            :key="cmd.id"
            type="button"
            class="slash-row"
            :data-active="idx === activeIndex || undefined"
            @mouseenter="activeIndex = idx"
            @mousedown.prevent
            @click="emit('runCommand', cmd.id)"
          >
            <component :is="commandIcon(cmd.id)" aria-hidden="true" />
            <div class="slash-row-body">
              <div class="slash-row-head">
                <code>/{{ cmd.name }}</code>
                <strong>{{ cmd.label }}</strong>
              </div>
              <span class="muted">{{ cmd.description }}</span>
            </div>
          </button>
        </template>
        <template v-if="matchedSkills.length || loadingSkills">
          <div class="slash-group-label">{{ t('已安装 Skills') }}</div>
          <p v-if="loadingSkills && !matchedSkills.length" class="muted slash-empty">{{ t('正在读取可用 Skills…') }}</p>
          <button
            v-for="(skill, idx) in matchedSkills"
            :key="skill.id"
            type="button"
            class="slash-row"
            :data-active="matchedCommands.length + idx === activeIndex || undefined"
            @mouseenter="activeIndex = matchedCommands.length + idx"
            @mousedown.prevent
            @click="emit('selectSkill', skill)"
          >
            <Sparkles aria-hidden="true" />
            <div class="slash-row-body">
              <div class="slash-row-head">
                <code>/{{ skill.name }}</code>
                <span class="slash-scope">{{ skill.scope === 'project' ? t('项目') : t('全局') }}</span>
              </div>
              <span class="muted">{{ skill.description }}</span>
            </div>
          </button>
        </template>
      </BScrollArea>
    </div>
  </div>
</template>

<style scoped>
.slash-popup {
  display: grid;
  gap: 4px;
  padding: 8px;
  margin-bottom: 6px;
  box-shadow: 0 6px 20px color-mix(in srgb, var(--au-text) 10%, transparent);
}
.slash-popup-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 2px 0 6px;
}
.slash-popup-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--au-text-secondary);
}
.slash-popup-list {
  max-height: 240px;
}
.slash-group-label {
  padding: 6px 8px 3px;
  font-size: 11px;
  font-weight: 600;
  color: var(--au-text-tertiary);
}
.slash-empty {
  margin: 8px;
  font-size: 12px;
}
.slash-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  width: 100%;
  padding: 7px 10px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--au-text);
  text-align: left;
  font-size: 13px;
  cursor: pointer;
}
.slash-row:hover,
.slash-row[data-active] {
  background: var(--au-selection-surface);
}
.slash-row svg {
  width: 14px;
  height: 14px;
  margin-top: 2px;
  flex: none;
  color: var(--au-text-secondary);
}
.slash-row-body {
  display: grid;
  gap: 2px;
  min-width: 0;
  flex: 1;
}
.slash-row-head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.slash-row-head code {
  font: 600 12px var(--au-font-mono);
  color: var(--au-accent);
  flex: none;
}
.slash-row-head strong {
  font-size: 12.5px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.slash-scope {
  font-size: 11px;
  padding: 0 5px;
  border-radius: 4px;
  background: var(--au-surface-muted);
  color: var(--au-text-secondary);
  flex: none;
}
.slash-row-body > span {
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
