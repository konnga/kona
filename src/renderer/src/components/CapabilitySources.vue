<script setup lang="ts">
import { computed, ref } from 'vue'
import { BDisclosureGroup, BSearchField } from '@buddy-ui/vue'
import type { Inventory, CapabilityKind } from '../capability-inventory'
import { scopeLabel } from '../capability-inventory'
const props = defineProps<{ inventories: Inventory[]; kind: CapabilityKind }>()
const query = ref(''),
  opened = ref<Record<string, boolean>>({})
const label = {
  native: '原生配置候选',
  disabled: '本会话已禁用',
  isolated: '隔离配置',
  unknown: '生效范围待核验',
}
// The library scans each Agent globally and per project; name the scope so repeated Agents stay distinct.
const scopeName = ({ context }: Inventory) =>
  context.id.startsWith('capability:user:') ? '全局'
    : context.id.startsWith('capability:project:') ? context.cwd.split(/[\\/]/).filter(Boolean).pop() ?? '项目'
    : '当前会话'
const lists = computed(() =>
  props.inventories.map((inv) => ({
    inv,
    name: inv.agentName + ' · ' + scopeName(inv),
    sources: inv.report.sources.filter(
      (s) =>
        s.kind === props.kind &&
        (s.path + ' ' + scopeLabel(s.scope)).toLowerCase().includes(query.value.trim().toLowerCase()),
    ),
  })),
)
</script>
<template>
  <div class="cap-stack">
    <BSearchField v-model="query" label="筛选来源" hidden-label placeholder="搜索来源目录" />
    <section v-for="{ inv, name, sources } in lists" :key="inv.context.id" :aria-label="name" class="cap-stack">
      <div class="cap-actions">
        <strong>{{ name }}</strong
        ><small>{{ label[kind === 'skill' ? inv.report.policy.skills : inv.report.policy.mcp] }}</small>
      </div>
      <BDisclosureGroup
        :open="!!opened[inv.context.id]"
        @update:open="opened[inv.context.id] = $event"
        label="会话加载范围"
        variant="plain"
        ><div class="cap-stack">
          <p
            v-for="line in [...inv.report.policy.details, inv.report.processNote, ...inv.report.warnings]"
            :key="line"
          >
            {{ line }}
          </p>
        </div></BDisclosureGroup
      >
      <article v-for="(s, i) in sources" :key="i" class="capability-item">
        <div class="cap-actions">
          <strong>{{ scopeLabel(s.origin) }}</strong
          ><small>{{
            s.status === 'missing' ? '未找到' : s.status === 'error' ? '读取失败' : '已扫描'
          }}</small>
        </div>
        <code class="capability-path">{{ s.path }}</code>
        <p v-if="s.problem" class="capability-error">{{ s.problem }}</p>
      </article>
      <p v-if="!sources.length" class="capability-empty">没有匹配的来源</p>
    </section>
  </div>
</template>
