<script setup lang="ts">
import { computed, ref } from 'vue'
import { AgentApproval, BButton, BChip, BList, BListRow, BProgress, BScrollArea, BSearchField, BSegmentedControl } from '@buddy-ui/vue'
import type { AgentApprovalRequest } from '@buddy-ui/vue'
import type { Locale, WorkbenchShotId } from '../../i18n/content'
import BrandSvg from './BrandSvg.vue'
import type { BrandKey } from '../../data/brands'

const props = defineProps<{
  lang: Locale
  approvalState: 'pending' | 'approved' | 'denied'
}>()

const emit = defineEmits<{
  selectTab: [tab: WorkbenchShotId]
  decide: [allowed: boolean]
  resetApproval: []
}>()

const zh = props.lang === 'zh'
const filter = ref('all')
const search = ref('')
const progress = ref(0)

const filterOptions = [
  { value: 'all', label: zh ? '所有 Agent' : 'All agents' },
  { value: 'worktree', label: zh ? '仅独立副本' : 'Worktrees only' },
]

const approvalRequest = computed<AgentApprovalRequest>(() => ({
  id: 'req-release-check',
  version: '1',
  title: zh ? 'worktree/release-check · 构建与产物校验' : 'worktree/release-check · Build & artifact verification',
  target: 'Write · dist/release-manifest.json',
  scope: ['kona', 'Claude Code', zh ? '独立副本' : 'Worktree'],
}))

const RECENT: { id: string; brand: BrandKey; title: string; kind: 'worktree' | 'main'; meta: string; tab: WorkbenchShotId; badge?: string }[] = [
  {
    id: '1',
    brand: 'codex',
    title: zh ? 'worktree/auth-race · RefreshQueue 互斥锁' : 'worktree/auth-race · RefreshQueue deduplication',
    kind: 'worktree',
    meta: zh ? 'kona · Codex · 刚刚' : 'kona · Codex · now',
    tab: 'diff',
  },
  {
    id: '2',
    brand: 'pi',
    title: zh ? 'worktree/usage-heatmap · 多来源日志聚合' : 'worktree/usage-heatmap · Multi-source log aggregation',
    kind: 'worktree',
    meta: zh ? 'kona · Pi · 刚刚' : 'kona · Pi · now',
    tab: 'usage',
  },
  {
    id: '3',
    brand: 'deepseek',
    title: zh ? '审查 Git 单行暂存与冲突边界' : 'Audit Git single-line staging & conflict guards',
    kind: 'main',
    meta: zh ? 'kona · DeepSeek Harness · 刚刚' : 'kona · DeepSeek Harness · now',
    tab: 'routing',
  },
  {
    id: '4',
    brand: 'claude',
    title: zh ? '排查认证刷新竞态与 Worktree 清理边界' : 'Fix token refresh race & worktree cleanup guards',
    kind: 'main',
    meta: 'kona · Claude Code',
    tab: 'orchestrate',
    badge: zh ? '检查结果' : 'Review',
  },
]

const visibleRecent = computed(() => {
  const q = search.value.trim().toLowerCase()
  return RECENT.filter((item) => {
    if (filter.value === 'worktree' && item.kind !== 'worktree') return false
    if (q && !item.title.toLowerCase().includes(q) && !item.meta.toLowerCase().includes(q)) return false
    return true
  })
})

function onDecide(d: { allowed: boolean }) {
  if (d.allowed) {
    progress.value = 35
    setTimeout(() => { progress.value = 100 }, 160)
  }
  emit('decide', d.allowed)
}

function onReset() {
  progress.value = 0
  emit('resetApproval')
}
</script>

<template>
  <BScrollArea class="bvo-scroll" :label="zh ? '工作总览' : 'Work overview'">
    <div class="bvo">
      <div class="bvo-head">
        <h3>{{ zh ? '总览' : 'Overview' }}</h3>
        <BButton variant="secondary" size="sm" @click="emit('selectTab', 'orchestrate')">
          {{ zh ? '新会话' : 'New session' }}
        </BButton>
      </div>

      <div class="bvo-toolbar">
        <BSegmentedControl v-model="filter" :options="filterOptions" :label="zh ? '筛选任务类型' : 'Filter tasks'" />
        <BSearchField
          v-model="search"
          :label="zh ? '搜索任务' : 'Search tasks'"
          hidden-label
          :placeholder="zh ? '搜索任务、会话或项目' : 'Search tasks, sessions, or projects'"
          class="bvo-search"
        />
      </div>

      <!-- Real Buddy UI AgentApproval Component -->
      <div class="bvo-sec">
        <div class="bvo-sec-head">
          <span class="bvo-dot" />
          <span>{{ zh ? '需要处理' : 'Needs attention' }}</span>
          <i class="bvo-cnt">{{ approvalState === 'pending' ? 1 : 0 }}</i>
          <BButton v-if="approvalState !== 'pending'" variant="ghost" size="sm" class="bvo-reset" @click="onReset">
            {{ zh ? '恢复待确认' : 'Reset' }}
          </BButton>
        </div>

        <AgentApproval
          :request="approvalRequest"
          :state="approvalState"
          :allow-label="zh ? '允许' : 'Allow'"
          :deny-label="zh ? '拒绝' : 'Deny'"
          @decide="onDecide"
        />
        <BProgress
          v-if="approvalState === 'approved' && progress > 0"
          :value="progress"
          :label="zh ? '构建校验进度' : 'Verification progress'"
          size="sm"
        />
      </div>

      <!-- Real Buddy UI Grouped Inset BList -->
      <div class="bvo-sec">
        <div class="bvo-sec-head">
          <span>{{ zh ? '最近工作' : 'Recent work' }}</span>
          <i class="bvo-cnt">{{ visibleRecent.length }}</i>
        </div>

        <BList>
          <BListRow
            v-for="row in visibleRecent"
            :key="row.id"
            interactive
            @click="emit('selectTab', row.tab)"
          >
            <div class="bvo-row-main">
              <BrandSvg :brand="row.brand" :size="15" />
              <strong>{{ row.title }}</strong>
              <BChip v-if="row.kind === 'worktree'" :label="zh ? '独立副本' : 'Worktree'" tone="neutral" class="bvo-tag" />
            </div>
            <template #trailing>
              <div class="bvo-row-end">
                <BChip v-if="row.badge" :label="row.badge" tone="accent" class="bvo-tag" />
                <span class="bvo-rmeta">{{ row.meta }}</span>
              </div>
            </template>
          </BListRow>
        </BList>
      </div>
    </div>
  </BScrollArea>
</template>

<style scoped>
.bvo-scroll { flex: 1; min-height: 0; background: var(--au-bg); }
.bvo { padding: 20px 26px; display: flex; flex-direction: column; gap: 15px; }

.bvo-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.bvo-head h3 { margin: 0; font-size: 20px; font-weight: 760; letter-spacing: -0.02em; color: var(--au-text); }

.bvo-toolbar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.bvo-search { width: 240px; max-width: 100%; }

.bvo-sec { display: grid; gap: 8px; }
.bvo-sec-head {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  font-weight: 600;
  color: var(--au-text-secondary);
}
.bvo-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--au-accent); }
.bvo-cnt { font-style: normal; font-family: var(--au-font-mono); font-size: 11px; color: var(--au-text-tertiary); }
.bvo-reset { margin-left: auto; }

.bvo-row-main { display: flex; align-items: center; gap: 8px; min-width: 0; }
.bvo-row-main strong { font-size: 12.5px; font-weight: 560; color: var(--au-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bvo-row-end { display: inline-flex; align-items: center; gap: 8px; }
.bvo-rmeta { font-size: 11.5px; color: var(--au-text-tertiary); white-space: nowrap; }
.bvo-tag { transform: scale(0.84); transform-origin: left center; }

@media (max-width: 720px) {
  .bvo { padding: 16px; }
  .bvo-rmeta { display: none; }
}
</style>
