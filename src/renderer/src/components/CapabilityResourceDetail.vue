<script setup lang="ts">
import CapabilityInstallationMenu from './CapabilityInstallationMenu.vue'
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { BButton, BSelectButton, BSpinner, BScrollArea } from '@buddy-ui/vue'
import AgentIcon from './AgentIcon.vue'
import type { CapabilityBatchAction } from '../../../shared/capability-management'
import type { CapabilityMcp, CapabilitySkill } from '../../../shared/agent-capabilities'
import type { CapabilityKind, Installation, ResourceGroup } from '../capability-inventory'
import type { SkillMarketBundle } from '../../../shared/capability-market'
import { scopeLabel } from '../capability-inventory'
import { previewSkillFile } from '../capability-discovery'
const props = defineProps<{ kind: CapabilityKind; group: ResourceGroup; showTitle: boolean; busy: boolean; active: boolean }>()
const emit = defineEmits<{
  edit: [Installation]
  batch: [CapabilityBatchAction, Installation[]]
  legacy: [Installation]
}>()
const inspected = ref(''),
  file = ref('body'),
  bundle = shallowRef<SkillMarketBundle | null>(null),
  loading = ref(false),
  error = ref('')
let generation = 0
const preview = computed(() => (bundle.value ? previewSkillFile(bundle.value, file.value) : null))
const fileOptions = computed(() => [
  { value: 'body', label: 'SKILL.md' },
  ...(bundle.value?.files ?? []).map((f, i) => ({ value: String(i), label: f.path })),
])
function reset() {
  generation++
  inspected.value = ''
  bundle.value = null
  file.value = 'body'
  loading.value = false
  error.value = ''
}
function inspectedSkill(group: ResourceGroup) {
  const item = group.installs.find((install) => install.key === inspected.value)?.item
  return item && 'hash' in item ? item : undefined
}
watch(
  () => props.group,
  (next, previous) => {
    if (!inspected.value) return
    const before = inspectedSkill(previous),
      after = inspectedSkill(next)
    if (
      next.name !== previous.name ||
      !after?.contentHash ||
      after.contentHash !== before?.contentHash ||
      after.hash !== before.hash ||
      after.target !== before.target
    )
      reset()
  },
)
watch(
  () => props.active,
  (active) => {
    if (!active && loading.value) reset()
  },
)
onBeforeUnmount(reset)
async function inspect(inst: Installation) {
  if (inspected.value === inst.key) {
    reset()
    return
  }
  reset()
  const id = generation,
    { context, report } = inst.inventory
  inspected.value = inst.key
  loading.value = true
  try {
    const value = await window.desktop!.readCapabilitySkillBundle(context.id, report.revision, inst.item.id)
    if (id === generation) bundle.value = value
  } catch (cause) {
    // The bounded directory may contain a nested link, but the checked Markdown can still be read.
    try {
      const value = await window.desktop!.readCapabilitySkill(context.id, report.revision, inst.item.id)
      if (id === generation) {
        bundle.value = { name: inst.item.name, text: value.text, files: [] }
        error.value = '附属文件无法读取。'
      }
    } catch {
      if (id === generation) error.value = cause instanceof Error ? cause.message : '读取失败。'
    }
  } finally {
    if (id === generation) loading.value = false
  }
}
const mcp = (i: Installation) => i.item as CapabilityMcp
const skill = (i: Installation) => i.item as CapabilitySkill
</script>
<template>
  <section class="cap-stack">
    <h3 v-if="showTitle">{{ group.name }}</h3>
    <small v-if="group.drift">同名内容不同</small>
    <article v-for="inst in group.installs" :key="inst.key" class="capability-item">
      <div class="cap-actions">
        <strong class="cap-agent"
          ><AgentIcon :agent="inst.inventory.context.agentId" />{{ inst.inventory.agentName }}</strong
        >
        <CapabilityInstallationMenu
          :kind="kind" :installs="[inst]" :label="inst.inventory.agentName + ' 安装操作'" :busy="busy"
          @edit="emit('edit', $event)" @batch="(action, installs) => emit('batch', action, installs)"
        />
      </div>
      <div class="cap-meta">
        {{ scopeLabel(inst.item.scope)
        }}<template v-if="inst.item.origin !== inst.item.scope">
          · {{ scopeLabel(inst.item.origin) }}</template
        ><template v-if="kind === 'mcp'"> · {{ mcp(inst).surface }} · {{ mcp(inst).transport }}</template
        >{{ inst.item.enabled === false ? ' · 已停用' : '' }}{{ !inst.item.targetId ? ' · 只读' : '' }}
      </div>
      <p v-if="kind === 'skill' && skill(inst).description">{{ skill(inst).description }}</p>
      <code class="capability-path">{{ inst.item.path }}</code>
      <template v-if="kind === 'mcp'">
        <p class="cap-meta">
          {{
            mcp(inst).prerequisites === 'missing'
              ? '缺少引用：' + mcp(inst).missing.join('、')
              : mcp(inst).prerequisites === 'oauth'
                ? '需要 OAuth，尚未核验'
                : mcp(inst).prerequisites === 'present'
                  ? '未发现缺失引用'
                  : '引用状态未知'
          }}
        </p>
        <p v-if="mcp(inst).referenceNames.length" class="cap-meta">
          引用：{{ mcp(inst).referenceNames.join('、') }}
        </p>
        <div v-if="mcp(inst).toggleSupported && !inst.inventory.context.id.startsWith('capability:')">
          <BButton
            size="sm"
            variant="ghost"
            :disabled="busy || inst.inventory.context.archived"
            @click="emit('legacy', inst)"
            >{{ inst.item.enabled === false ? '启用配置…' : '停用配置…' }}</BButton
          >
        </div>
      </template>
      <template v-else>
        <p v-if="skill(inst).problem" class="capability-error">{{ skill(inst).problem }}</p>
        <div>
          <BButton size="sm" variant="ghost" :disabled="busy || !skill(inst).hash" @click="inspect(inst)">{{
            inspected === inst.key ? '收起正文' : '查看正文'
          }}</BButton>
        </div>
        <div v-if="inspected === inst.key" class="cap-stack">
          <BSpinner v-if="loading" label="正在读取 Skill" />
          <p v-if="error" role="alert" class="capability-error">{{ error }}</p>
          <BSelectButton
            v-if="fileOptions.length > 1"
            v-model="file"
            label="Skill 文件"
            :options="fileOptions"
          />
          <BScrollArea v-if="preview && preview.text !== null" :label="preview.path" class="capability-body">
            <pre>{{ preview.text }}</pre>
          </BScrollArea>
          <p v-if="preview?.note">{{ preview.note }}</p>
        </div>
      </template>
    </article>
  </section>
</template>
