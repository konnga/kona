<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { BProgress, BScrollArea, BSearchField } from '@buddy-ui/vue'
import { Check, ChevronDown, ChevronRight, X } from '@lucide/vue'
import type { Locale, WorkbenchShotId } from '../../i18n/content'
import BrandSvg from './BrandSvg.vue'
import type { BrandKey } from '../../data/brands'

const props = defineProps<{
  lang: Locale
  approvalState: 'pending' | 'approved' | 'denied'
  demoStep?: number
}>()

const emit = defineEmits<{
  selectTab: [tab: WorkbenchShotId]
  decide: [allowed: boolean]
  resetApproval: []
}>()

const search = ref('')
const progress = ref(0)

watch(
  () => props.demoStep ?? 0,
  (step) => {
    if (step === 0) {
      progress.value = 0
      emit('resetApproval')
    } else if (step === 1) {
      progress.value = 58
      emit('decide', true)
    } else {
      progress.value = 100
      emit('decide', true)
    }
  },
  { immediate: true },
)

const RECENT: { id: string; brand: BrandKey; title: string; kind: 'worktree' | 'main'; meta: string; badge?: string }[] = [
  {
    id: '1',
    brand: 'codex',
    title: 'worktree/auth-race · RefreshQueue deduplication',
    kind: 'worktree',
    meta: 'kona · Codex   now',
  },
  {
    id: '2',
    brand: 'pi',
    title: 'worktree/usage-heatmap · Multi-source log aggregation',
    kind: 'worktree',
    meta: 'kona · Pi   now',
  },
  {
    id: '3',
    brand: 'deepseek',
    title: 'Audit Git single-line staging & conflict guards',
    kind: 'main',
    meta: 'kona · DeepSeek Harness   now',
  },
  {
    id: '4',
    brand: 'claude',
    title: 'Fix token refresh race & worktree cleanup guards',
    kind: 'main',
    meta: 'kona · Claude Code   now',
    badge: 'Review',
  },
]

const visibleRecent = computed(() => RECENT)
</script>

<template>
  <BScrollArea class="bvo-scroll" label="Work overview">
    <div class="bvo">
      <div class="bvo-head">
        <h3>Overview</h3>
        <span class="bvo-new-btn">New session</span>
      </div>

      <!-- Exact real Kona soft-filled filter pills matching overview-light.webp -->
      <div class="bvo-toolbar">
        <span class="bvo-drop">All projects <ChevronDown :size="13" /></span>
        <span class="bvo-drop">All agents <ChevronDown :size="13" /></span>
        <div class="bvo-search-wrap">
          <BSearchField
            v-model="search"
            label="Search tasks, sessions, or projects"
            hidden-label
            placeholder="Search tasks, sessions, or projects"
          />
        </div>
      </div>

      <!-- Needs Attention Card (exact match to overview-light.webp: amber Allow + flat ghost actions) -->
      <section class="bvo-sec">
        <div class="bvo-sec-head">
          <span class="bvo-dot" />
          <span>Needs attention</span>
          <i class="bvo-cnt">{{ approvalState === 'pending' ? 1 : 0 }}</i>
        </div>

        <div class="bvo-attn-card" :class="approvalState">
          <div class="bvo-attn-main">
            <div class="bvo-attn-title">
              <span class="bvo-wait-tag" :class="approvalState">
                {{ approvalState === 'pending' ? 'Awaiting approval' : 'Allowed' }}
              </span>
              <strong>worktree/release-check · Build &amp; artifact check</strong>
            </div>

            <div class="bvo-attn-target">Write · approved.txt</div>

            <div class="bvo-attn-meta">
              <BrandSvg brand="claude" :size="14" />
              <span>kona · Claude Code</span>
              <span class="bvo-wt-pill">Worktree</span>
              <span>now</span>
            </div>
          </div>

          <div class="bvo-attn-actions">
            <span class="bvo-allow" :class="{ done: approvalState === 'approved' }">
              <Check :size="14" />
              <span>{{ approvalState === 'approved' ? 'Allowed' : 'Allow' }}</span>
            </span>
            <span class="bvo-ghost-act"><X :size="13" /> Deny</span>
            <span class="bvo-ghost-act">Inspect</span>
            <span class="bvo-ghost-act">Stop</span>
          </div>
        </div>

        <BProgress
          v-if="approvalState === 'approved' && progress > 0"
          :value="progress"
          label="Verifying release artifact"
          size="sm"
        />
      </section>

      <!-- Recent Work (exact clean card matching overview-light.webp) -->
      <section class="bvo-sec">
        <div class="bvo-sec-head">
          <span>Recent work</span>
          <i class="bvo-cnt">{{ visibleRecent.length }}</i>
        </div>

        <div class="bvo-recent-card">
          <div v-for="row in visibleRecent" :key="row.id" class="bvo-rrow">
            <BrandSvg :brand="row.brand" :size="16" />
            <span class="bvo-rtitle">{{ row.title }}</span>
            <span v-if="row.kind === 'worktree'" class="bvo-wt-pill">Worktree</span>
            <span class="bvo-rend">
              <span v-if="row.badge" class="bvo-review-tag">{{ row.badge }}</span>
              <span class="bvo-rmeta">{{ row.meta }}</span>
              <ChevronRight :size="14" class="bvo-chev" />
            </span>
          </div>
        </div>
      </section>
    </div>
  </BScrollArea>
</template>

<style scoped>
.bvo-scroll { flex: 1; min-height: 0; background: var(--au-surface); }
.bvo { padding: 26px 36px; display: flex; flex-direction: column; gap: 20px; max-width: 980px; margin: 0 auto; width: 100%; }

.bvo-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.bvo-head h3 { margin: 0; font-size: 24px; font-weight: 600; letter-spacing: -0.02em; color: var(--au-text); }
.bvo-new-btn {
  display: inline-flex; align-items: center; height: 34px; padding: 0 14px;
  border-radius: 10px; border: 1px solid var(--au-line); background: var(--au-surface-raised);
  font-size: 13px; font-weight: 500; color: var(--au-text);
}

.bvo-toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.bvo-drop {
  height: 36px;
  padding: 0 14px;
  border-radius: 10px;
  background: var(--au-surface-muted);
  color: var(--au-text);
  font-size: 13.5px;
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.bvo-search-wrap { width: 260px; max-width: 100%; }

.bvo-sec { display: grid; gap: 10px; }
.bvo-sec-head {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 550;
  color: var(--au-text-secondary);
}
.bvo-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--au-accent); }
.bvo-cnt { font-style: normal; font-family: var(--au-font-mono); font-size: 12px; color: var(--au-text-tertiary); }

.bvo-attn-card {
  padding: 18px 20px;
  border-radius: 14px;
  border: 1px solid var(--au-line);
  background: color-mix(in srgb, var(--au-accent-subtle) 42%, var(--au-surface-raised));
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}
.bvo-attn-card.approved { border-color: rgba(21, 128, 61, 0.28); background: color-mix(in srgb, #15803d 6%, var(--au-surface-raised)); }

.bvo-attn-main { display: grid; gap: 7px; min-width: 0; }
.bvo-attn-title { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; }
.bvo-attn-title strong { font-size: 14.5px; font-weight: 580; color: var(--au-text); }

.bvo-wait-tag {
  padding: 2.5px 9px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--au-accent) 16%, transparent);
  color: var(--au-accent-text);
  font-size: 11.5px;
  font-weight: 580;
}
.bvo-wait-tag.approved { background: rgba(21, 128, 61, 0.14); color: #15803d; }

.bvo-attn-target { font-size: 13px; color: var(--au-text-secondary); font-family: var(--au-font-mono); }
.bvo-attn-meta { display: flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--au-text-tertiary); flex-wrap: wrap; }

.bvo-attn-actions { display: inline-flex; align-items: center; gap: 14px; flex-wrap: wrap; }
.bvo-allow {
  display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 15px;
  border-radius: 9px; background: var(--au-accent); color: var(--au-on-accent, #ffffff);
  font-size: 13.5px; font-weight: 560;
}
.bvo-allow.done { background: #15803d; }
.bvo-ghost-act {
  display: inline-flex; align-items: center; gap: 4px;
  font-size: 13.5px; color: var(--au-text-secondary);
}

.bvo-wt-pill {
  padding: 2px 8px;
  border-radius: 6px;
  background: var(--au-surface-muted);
  font-size: 11.5px;
  color: var(--au-text-secondary);
  white-space: nowrap;
}

.bvo-recent-card {
  border-radius: 14px;
  border: 1px solid var(--au-line);
  background: var(--au-surface-raised);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.bvo-rrow {
  border-bottom: 1px solid var(--au-line);
  padding: 14px 18px;
  display: flex;
  align-items: center;
  gap: 11px;
}
.bvo-rrow:last-child { border-bottom: 0; }

.bvo-rtitle {
  font-size: 14px;
  font-weight: 500;
  color: var(--au-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bvo-rend {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 12px;
  flex: none;
}
.bvo-review-tag { font-size: 13px; color: var(--au-text-secondary); font-weight: 500; }
.bvo-rmeta { font-size: 12.5px; color: var(--au-text-tertiary); white-space: nowrap; }
.bvo-chev { color: var(--au-text-tertiary); opacity: 0.65; }

@media (max-width: 760px) {
  .bvo { padding: 16px; }
  .bvo-rmeta { display: none; }
}
</style>
