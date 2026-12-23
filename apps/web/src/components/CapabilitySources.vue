<script setup lang="ts">
import { t, liveI18n } from '../i18n'
import { computed, ref } from 'vue'
import { BDisclosureGroup, BSearchField } from '@buddy-ui/vue'
import AgentIcon from './AgentIcon.vue'
import type { Inventory, CapabilityKind } from '../capability-inventory'
import { scopeLabel } from '../capability-inventory'
const props = defineProps<{ inventories: Inventory[]; kind: CapabilityKind }>()
const query = ref(''),
  opened = ref<Record<string, boolean>>({})
const label = liveI18n(() => ({
  native: t('原生配置候选'),
  disabled: t('本会话已禁用'),
  isolated: t('隔离配置'),
  unknown: t('生效范围待核验'),
}))
// The library scans each Agent globally and per project; name the scope so repeated Agents stay distinct.
const scopeName = ({ context }: Inventory) =>
  context.id.startsWith('capability:user:') ? t('全局')
    : context.id.startsWith('capability:project:') ? context.cwd.split(/[\\/]/).filter(Boolean).pop() ?? t('项目')
    : t('当前会话')
const lists = computed(() =>
  props.inventories.map((inv) => ({
    inv,
    name: inv.agentName + ' · ' + scopeName(inv),
    policy: props.kind === 'skill' ? inv.report.policy.skills : inv.report.policy.mcp,
    sources: inv.report.sources.filter(
      (s) =>
        s.kind === props.kind &&
        (s.path + ' ' + scopeLabel(s.scope)).toLowerCase().includes(query.value.trim().toLowerCase()),
    ),
  })),
)
</script>
<template>
  <div class="cap-sources-view">
    <div class="cap-sources-search">
      <BSearchField v-model="query" :label="t('筛选来源')" hidden-label :placeholder="t('搜索来源目录')" />
    </div>
    <section v-for="{ inv, name, policy, sources } in lists" :key="inv.context.id" :aria-label="name" class="cap-source-section">
      <header class="cap-source-section-head">
        <strong class="cap-agent"><AgentIcon :agent="inv.context.agentId" />{{ name }}</strong>
        <span class="sheet-pill" :data-tone="policy === 'native' ? 'success' : policy === 'disabled' ? 'warning' : 'neutral'">{{ label[policy] }}</span>
      </header>
      <div class="cap-source-disclosure">
        <BDisclosureGroup
          :open="!!opened[inv.context.id]"
          @update:open="opened[inv.context.id] = $event"
          :label="t('会话加载范围')"
          variant="plain"
        >
          <div class="cap-source-notes">
            <p
              v-for="line in [...inv.report.policy.details, inv.report.processNote, ...inv.report.warnings]"
              :key="line"
            >
              {{ line }}
            </p>
          </div>
        </BDisclosureGroup>
      </div>
      <div v-if="sources.length" class="cap-source-cards">
        <article v-for="(s, i) in sources" :key="i" class="cap-source-row">
          <div class="cap-source-row-top">
            <strong>{{ scopeLabel(s.origin) }}</strong>
            <span class="sheet-pill" :data-tone="s.status === 'scanned' ? 'success' : s.status === 'error' ? 'danger' : 'neutral'">{{
              s.status === 'missing' ? t('未找到') : s.status === 'error' ? t('读取失败') : t('已扫描')
            }}</span>
          </div>
          <code class="capability-path">{{ s.path }}</code>
          <p v-if="s.problem" class="capability-error">{{ s.problem }}</p>
        </article>
      </div>
      <p v-else class="cap-source-empty">{{ t('没有匹配的来源') }}</p>
    </section>
  </div>
</template>
<style scoped>
.cap-sources-view { display: grid; gap: 16px; min-width: 0; }
.cap-sources-search { max-width: 360px; }
.cap-source-section { display: grid; gap: 8px; min-width: 0; }
.cap-source-section-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.cap-source-disclosure { padding: 2px 4px; }
.cap-source-notes { display: grid; gap: 6px; padding-top: 6px; font-size: 12px; color: var(--au-text-secondary); line-height: 1.55; }
.cap-source-notes p { margin: 0; overflow-wrap: anywhere; }
.cap-source-cards { border: 1px solid var(--au-line); border-radius: var(--au-radius-control, 8px); overflow: hidden; background: var(--au-surface); min-width: 0; }
.cap-source-row { display: grid; gap: 4px; padding: 10px 14px; border-bottom: 1px solid var(--au-line); min-width: 0; }
.cap-source-row:last-child { border-bottom: 0; }
.cap-source-row-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.cap-source-row-top strong { font-size: 13px; font-weight: 550; }
.cap-source-empty { margin: 0; padding: 14px; border: 1px solid var(--au-line); border-radius: var(--au-radius-control, 8px); color: var(--au-text-secondary); font-size: 12.5px; text-align: center; }
</style>
