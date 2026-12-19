<script setup lang="ts">
import { intlLocale, t, liveI18n } from '../i18n'
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { BButton, BSearchField, BSegmentedControl, BSpinner } from '@buddy-ui/vue'
import { ChevronRight, Download, Star } from '@lucide/vue'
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
  installed?: ReadonlySet<string>
}>()
const emit = defineEmits<{ skill: [SkillMarketBundle]; mcp: [McpMarketCandidate] }>()
type Source = SkillMarketSource | McpMarketSource | 'local'
type Entry = {
  key: string
  title: string
  description: string
  source: string
  installs?: number
  stars?: number | null
  tags?: string[]
} & ({ skill: SkillMarketItem } | { mcp: McpMarketItem } | { local: McpMarketCandidate })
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
const countFormatter = computed(
  () => new Intl.NumberFormat(intlLocale(), { notation: 'compact', maximumFractionDigits: 1 }),
)
function formatCount(value: number) {
  return countFormatter.value.format(value)
}
function isInstalled(title: string) {
  return Boolean(props.installed?.has(title))
}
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
    installs: skill.installs,
    stars: skill.stars,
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
        tags: mcp.tags,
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
function clearSearch() {
  inputError.value = ''
  if (source.value === 'local') return
  if (applied.value) {
    applied.value = ''
    void load()
  }
}
defineExpose({
  reload: () => {
    if (selected.value) void inspect(selected.value)
    else void load()
  },
})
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
    <div class="market-toolbar">
      <BSegmentedControl
        class="market-sources"
        :model-value="source"
        :label="t('市场来源')"
        :options="sources"
        @update:model-value="chooseSource"
      />
      <div class="market-search">
        <BSearchField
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
          @search="search"
          @clear="clearSearch"
        />
      </div>
    </div>
    <div v-if="inputError || error" class="market-error" role="alert">
      <span>{{ inputError || error }}</span>
      <div v-if="error" class="market-error-actions">
        <BButton size="sm" @click="load(retryMore)">{{ t('重试') }}</BButton>
        <BButton
          v-if="source === 'mcpso'"
          size="sm"
          variant="ghost"
          @click="chooseSource('modelscope', true)"
        >{{ t('在魔搭查找') }}</BButton>
      </div>
    </div>
    <details v-if="notices.length" class="market-notices">
      <summary>{{ t('扫描提示（') }}{{ notices.length }}）</summary>
      <p v-for="note in notices" :key="note">{{ note }}</p>
    </details>
    <div v-if="busy && !rows.length" class="market-loading" role="status">
      <BSpinner size="sm" :label="source === 'local' ? t('正在扫描本机包') : t('正在读取市场')" />
      <span>{{ source === 'local' ? t('正在扫描本机包') : t('正在读取市场') }}</span>
    </div>
    <p v-else-if="ready && !shown.length" class="capability-empty" role="status">
      {{ source === 'local' && !rows.length ? t('没有发现本机 MCP 包') : t('没有匹配的结果') }}
    </p>
    <ul v-if="shown.length" class="market-results">
      <li v-for="row in shown" :key="row.key">
        <button type="button" class="market-item" :aria-label="t('预览 ') + row.title" @click="inspect(row)">
          <span class="market-item-main">
            <span class="market-item-head">
              <strong>{{ row.title }}</strong>
              <span v-if="isInstalled(row.title)" class="market-installed">{{ t('已安装') }}</span>
            </span>
            <span v-if="row.description" class="market-desc">{{ row.description }}</span>
            <span class="market-meta">
              <span class="market-source">{{ row.source }}</span>
              <span v-for="tag in (row.tags ?? []).slice(0, 3)" :key="tag" class="market-tag">{{ tag }}</span>
            </span>
          </span>
          <span class="market-item-trailing">
            <span v-if="row.installs" class="market-stat">
              <Download aria-hidden="true" />{{ formatCount(row.installs) }}
            </span>
            <span v-if="row.stars" class="market-stat">
              <Star aria-hidden="true" />{{ formatCount(row.stars) }}
            </span>
            <ChevronRight class="market-chevron" aria-hidden="true" />
          </span>
        </button>
      </li>
    </ul>
    <div v-if="hasMore && !error" class="market-footer">
      <BButton size="sm" variant="secondary" :disabled="busy" @click="load(true)">
        {{ t('加载更多（') }}{{ rows.length }} / {{ total }}）
      </BButton>
    </div>
  </section>
</template>
<style scoped>
.cap-discovery {
  display: grid;
  gap: 12px;
  min-width: 0;
}
.market-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.market-sources {
  flex: none;
}
.market-search {
  flex: 1 1 200px;
  min-width: 0;
}
.market-error {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 12px;
  border: 1px solid color-mix(in srgb, var(--au-danger) 30%, var(--au-line));
  border-radius: var(--au-radius-control);
  background: color-mix(in srgb, var(--au-danger) 7%, var(--au-surface));
  color: var(--au-danger);
  font-size: 13px;
}
.market-error-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}
.market-notices {
  padding: 8px 12px;
  border: 1px solid var(--au-line);
  border-radius: var(--au-radius-control);
  background: var(--au-bg);
  font-size: 12px;
  color: var(--au-text-secondary);
}
.market-notices summary {
  cursor: pointer;
}
.market-notices p {
  margin: 6px 0 0;
}
.market-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 36px 12px;
  color: var(--au-text-secondary);
  font-size: 13px;
}
.market-results {
  list-style: none;
  padding: 0;
  margin: 0;
  border: 1px solid var(--au-line);
  border-radius: var(--au-radius-control);
  background: var(--au-surface);
  overflow: hidden;
}
.market-results li + li {
  border-top: 1px solid var(--au-line);
}
.market-item {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 12px;
  text-align: start;
  padding: 11px 14px;
  font: inherit;
  border: 0;
  background: transparent;
  color: var(--au-text);
  cursor: pointer;
  transition: background-color 120ms ease;
}
.market-item:hover {
  background: var(--au-surface-muted);
}
.market-item:focus-visible {
  outline: 2px solid var(--au-accent);
  outline-offset: -2px;
}
.market-item-main {
  display: grid;
  flex: 1;
  min-width: 0;
  gap: 4px;
}
.market-item-head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.market-item-head strong {
  font-size: 13.5px;
  font-weight: 550;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.market-installed {
  flex: none;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--au-selection-surface);
  color: var(--au-accent-text, var(--au-accent));
  font-size: 11px;
  font-weight: 500;
}
.market-desc {
  color: var(--au-text-secondary);
  font-size: 12px;
  line-height: 1.45;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}
.market-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
  font-size: 12px;
  color: var(--au-text-tertiary);
}
.market-source {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 100%;
}
.market-tag {
  padding: 0 6px;
  border: 1px solid var(--au-line);
  border-radius: 999px;
  font-size: 11px;
  color: var(--au-text-secondary);
}
.market-item-trailing {
  display: flex;
  flex: none;
  align-items: center;
  gap: 10px;
  color: var(--au-text-tertiary);
}
.market-stat {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--au-text-secondary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.market-stat .lucide {
  width: 12px;
  height: 12px;
  color: var(--au-text-tertiary);
}
.market-chevron {
  width: 14px;
  height: 14px;
  flex: none;
}
.market-footer {
  display: flex;
  justify-content: center;
  padding-block: 4px;
}
@container capability-content (max-width: 460px) {
  .market-item {
    padding: 10px 12px;
    gap: 8px;
  }
  .market-item-trailing {
    gap: 6px;
  }
}
</style>
