<script setup lang="ts">
import { t, liveI18n } from '../i18n'
import ActionButton from './ActionButton.vue'
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { BButton, BSelectButton, BSpinner, BTextField } from '@buddy-ui/vue'
import { ChevronRight, RefreshCw, Search } from '@lucide/vue'
import type {
  McpMarketCandidate,
  McpMarketItem,
  SkillMarketBundle,
  SkillMarketInspection,
  SkillMarketChoice,
  SkillMarketItem,
  SkillMarketSource,
  McpMarketSource,
} from '../../../shared/capability-market'
import CapabilityMarketPreview from './CapabilityMarketPreview.vue'
import { githubRepository } from '../capability-discovery'

const props = defineProps<{
  kind: 'skill' | 'mcp'
  canInstall: boolean
  contextId: string
  active: boolean
}>()
const emit = defineEmits<{ skill: [SkillMarketBundle]; mcp: [McpMarketCandidate] }>()
type Source = SkillMarketSource | McpMarketSource | 'local'
type Entry = { key: string; title: string; description: string; source: string } & (
  { skill: SkillMarketItem } | { mcp: McpMarketItem } | { local: McpMarketCandidate }
)
const skillSources = [
  { value: 'skills-sh', label: 'skills.sh' },
  { value: 'skillhub', label: 'SkillHub' },
  { value: 'github', label: 'GitHub' },
]
const mcpSources = liveI18n(() => ([
  { value: 'modelscope', label: t('魔搭') },
  { value: 'mcpso', label: 'mcp.so' },
  { value: 'local', label: t('本机 npm / npx') },
]))
const sources = computed(() => (props.kind === 'skill' ? skillSources : mcpSources))
const source = ref<Source>(props.kind === 'skill' ? 'skills-sh' : 'modelscope')
const draft = ref(''),
  applied = ref(''),
  inputError = ref('')
const rows = shallowRef<Entry[]>([]),
  total = ref(0),
  page = ref(0),
  hasMore = ref(false)
const busy = ref(false),
  ready = ref(false),
  error = ref(''),
  retryMore = ref(false),
  notices = ref<string[]>([])
const selected = shallowRef<Entry | null>(null),
  inspection = shallowRef<SkillMarketInspection | null>(null),
  candidates = shallowRef<McpMarketCandidate[]>([])
const detailBusy = ref(false),
  detailError = ref('')
let listEpoch = 0,
  detailEpoch = 0
const shown = computed(() => {
  const q = draft.value.trim().toLocaleLowerCase()
  return source.value === 'local' && q
    ? rows.value.filter((r) => (r.title + ' ' + r.description).toLocaleLowerCase().includes(q))
    : rows.value
})
function message(e: unknown) {
  return e instanceof Error
    ? e.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
    : t('读取失败。')
}
function skillEntry(skill: SkillMarketItem): Entry {
  return {
    key: skill.key,
    title: skill.name,
    description: skill.description,
    source: skill.repository || skill.source,
    skill,
  }
}
function back() {
  detailEpoch++
  selected.value = null
  detailBusy.value = false
  detailError.value = ''
  inspection.value = null
  candidates.value = []
}
async function inspect(row: Entry | null, choice?: SkillMarketChoice) {
  if (!row || !props.active) return
  if (!choice) back()
  const id = ++detailEpoch
  selected.value = row
  detailError.value = ''
  if ('local' in row) {
    candidates.value = [row.local]
    return
  }
  detailBusy.value = true
  try {
    if ('skill' in row) {
      const result = await window.desktop!.inspectMarketSkill(row.skill, choice)
      if (id === detailEpoch) inspection.value = result
    } else {
      const result = await window.desktop!.fetchMcpMarketCandidates(row.mcp)
      if (id === detailEpoch) candidates.value = result
    }
  } catch (e) {
    if (id === detailEpoch) detailError.value = message(e)
  } finally {
    if (id === detailEpoch) detailBusy.value = false
  }
}
async function load(append = false) {
  if (!props.active || (append && (busy.value || !hasMore.value))) return
  const id = ++listEpoch,
    src = source.value,
    nextPage = append ? page.value + 1 : 1
  if (!append) {
    back()
    rows.value = []
    ready.value = false
    hasMore.value = false
    page.value = 0
    notices.value = []
  }
  busy.value = true
  error.value = ''
  retryMore.value = append
  try {
    let incoming: Entry[], count: number
    if (src === 'local') {
      const r = await window.desktop!.discoverLocalMcpPackages()
      if (id !== listEpoch) return
      incoming = r.candidates.map((local, i) => ({
        key: 'local:' + i,
        title: local.label,
        description: local.description,
        source: t('本机 npm / npx'),
        local,
      }))
      notices.value = [...r.issues, ...(r.limited ? [t('扫描达到上限，清单不完整。')] : [])]
      count = incoming.length
    } else if (src === 'modelscope' || src === 'mcpso') {
      const r = await window.desktop!.searchMcpMarket(applied.value, nextPage, src)
      if (id !== listEpoch) return
      incoming = r.items.map((mcp) => ({
        key: mcp.key,
        title: mcp.name,
        description: mcp.description,
        source: mcp.publisher || src,
        mcp,
      }))
      count = r.total
    } else {
      const r = await window.desktop!.searchSkillMarket(src, applied.value, nextPage)
      if (id !== listEpoch) return
      incoming = r.items.map(skillEntry)
      count = r.total
    }
    const known = new Set(rows.value.map((r) => r.key))
    const unique = incoming.filter((r) => {
      if (known.has(r.key)) return false
      known.add(r.key)
      return true
    })
    rows.value = [...rows.value, ...unique]
    page.value = nextPage
    total.value = count
    hasMore.value = src !== 'local' && unique.length > 0 && rows.value.length < count && nextPage < 40
    ready.value = true
  } catch (e) {
    if (id === listEpoch) error.value = message(e)
  } finally {
    if (id === listEpoch) busy.value = false
  }
}
function chooseSource(next: string, keepSearch = false) {
  if (next === source.value || !sources.value.some((s) => s.value === next)) return
  source.value = next as Source
  if (!keepSearch) draft.value = ''
  applied.value = draft.value.trim()
  inputError.value = ''
  void load()
}
function search() {
  inputError.value = ''
  const q = draft.value.trim()
  if (source.value === 'local') return
  if (props.kind === 'skill' && /^(?:https?:\/\/|(?:www\.)?github\.com\/)/i.test(q)) {
    const item = githubRepository(q)
    if (!item) {
      inputError.value = t('请输入 GitHub 仓库地址，如 https://github.com/owner/repo。')
      return
    }
    void inspect(skillEntry(item))
    return
  }
  applied.value = q
  void load()
}
watch(
  () => props.active,
  (active) => {
    if (active && !ready.value && !busy.value) void load()
  },
  { immediate: true },
)
watch(
  () => props.contextId,
  () => {
    back()
    if (source.value === 'local' && props.active) void load()
  },
)
onBeforeUnmount(() => {
  listEpoch++
  detailEpoch++
})
</script>
<template>
  <CapabilityMarketPreview
    v-if="selected"
    :kind="kind"
    :title="selected.title"
    :description="selected.description"
    :source="selected.source"
    :busy="detailBusy"
    :error="detailError"
    :inspection="inspection"
    @variant="inspect(selected, $event)"
    :candidates="candidates"
    :can-install="canInstall"
    @back="back"
    @retry="inspect(selected)"
    @skill="emit('skill', $event)"
    @mcp="emit('mcp', $event)"
  />
  <section v-else class="cap-discovery" :aria-label="kind === 'skill' ? t('Skill 市场') : t('MCP 市场')">
    <div class="cap-actions">
      <BSelectButton
        :model-value="source"
        :label="t('市场来源')"
        :options="sources"
        @update:model-value="chooseSource"
      /><ActionButton
        icon-only
        size="sm"
        variant="ghost"
        :disabled="busy"
        :label="source === 'local' ? t('重新扫描') : t('刷新市场')"
        @click="load()"
        ><RefreshCw aria-hidden="true"
      /></ActionButton>
    </div>
    <form class="cap-market-search" @submit.prevent="search">
      <BTextField
        v-model="draft"
        :label="source === 'local' ? t('筛选本机包') : t('搜索市场')"
        hidden-label
        :maxlength="kind === 'skill' ? 120 : 200"
        :placeholder="
          source === 'local'
            ? t('按包名筛选')
            : kind === 'skill'
              ? t('搜索 Skill 或输入 GitHub 仓库地址')
              : t('搜索 MCP 服务')
        "
      />
      <ActionButton v-if="source !== 'local'" type="submit" size="sm" icon-only :label="t('搜索市场')"
        ><Search aria-hidden="true"
      /></ActionButton>
    </form>
    <p v-if="inputError || error" class="capability-error" role="alert">
      {{ inputError || error }} <BButton v-if="error" size="sm" @click="load(retryMore)">{{ t('重试') }}</BButton>
      <BButton
        v-if="error && source === 'mcpso'"
        size="sm"
        variant="ghost"
        @click="chooseSource('modelscope', true)"
        >{{ t('在魔搭查找') }}</BButton
      >
    </p>
    <details v-if="notices.length">
      <summary>{{ t('扫描提示（') }}{{ notices.length }}）</summary>
      <p v-for="note in notices" :key="note">{{ note }}</p>
    </details>
    <BSpinner v-if="busy && !rows.length" :label="source === 'local' ? t('正在扫描本机包') : t('正在读取市场')" />
    <p v-else-if="ready && !shown.length" class="capability-empty" role="status">
      {{ source === 'local' && !rows.length ? t('没有发现本机 MCP 包') : t('没有匹配的结果') }}
    </p>
    <ul v-if="shown.length" class="market-results">
      <li v-for="row in shown" :key="row.key">
        <button type="button" class="market-item" :aria-label="t('预览 ') + row.title" @click="inspect(row)">
          <span
            ><strong>{{ row.title }}</strong
            ><span v-if="row.description" class="summary">{{ row.description }}</span
            ><small>{{ row.source }}</small></span
          ><ChevronRight aria-hidden="true" />
        </button>
      </li>
    </ul>
    <BButton v-if="hasMore && !error" size="sm" :disabled="busy" @click="load(true)"
      >{{ t('加载更多（') }}{{ rows.length }} / {{ total }}）</BButton
    >
  </section>
</template>
<style scoped>
.cap-discovery {
  display: grid;
  gap: 12px;
  min-width: 0;
}
.cap-market-search {
  display: flex;
  align-items: center;
  gap: 8px;
}
.cap-market-search > :first-child {
  flex: 1;
  min-width: 0;
}
.market-results {
  list-style: none;
  padding: 0;
  margin: 0;
}
.market-results li {
  border-bottom: 1px solid var(--au-line);
}
.market-item {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 12px;
  text-align: start;
  padding: 8px 6px;
  font: inherit;
  border: 0;
  background: transparent;
  color: var(--au-text);
  cursor: pointer;
  border-radius: var(--au-radius-small);
}
.market-item > span {
  display: grid;
  flex: 1;
  min-width: 0;
  gap: 4px;
  overflow-wrap: anywhere;
}
.market-item strong {
  font-weight: 550;
}
.market-item > .lucide {
  width: 14px;
}
.market-item:hover {
  background: var(--au-surface-muted);
}
.market-item:focus-visible {
  outline: 2px solid var(--au-accent);
  outline-offset: -2px;
}
.market-item small,
.market-item > .lucide {
  color: var(--au-text-tertiary);
}
.summary {
  color: var(--au-text-secondary);
  font-size: 12px;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}
</style>
