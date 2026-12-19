<script setup lang="ts">
import { t } from '../i18n'
import { BSkeleton } from '@buddy-ui/vue'

withDefaults(defineProps<{ variant?: 'panel' | 'diff'; label?: string }>(), {
  variant: 'diff',
})

const lineWidths = ['46%', '78%', '62%', '84%', '38%', '71%', '54%', '88%', '42%', '66%']
</script>

<template>
  <div class="change-diff-skeleton" role="status" :aria-label="label || t('正在加载…')">
    <div v-if="variant === 'panel'" class="change-diff-skeleton-head">
      <BSkeleton class="change-diff-skeleton-file" shape="text" :lines="1" :label="label || t('正在加载…')" />
      <BSkeleton class="change-diff-skeleton-stat" shape="text" :lines="1" :label="label || t('正在加载…')" />
    </div>
    <div class="change-diff-skeleton-hunk">
      <BSkeleton class="change-diff-skeleton-hunk-bar" shape="text" :lines="1" :label="label || t('正在加载…')" />
    </div>
    <div class="change-diff-skeleton-lines">
      <div v-for="(width, idx) in lineWidths" :key="idx" class="change-diff-skeleton-row">
        <BSkeleton class="change-diff-skeleton-num" shape="text" :lines="1" :label="label || t('正在加载…')" />
        <BSkeleton class="change-diff-skeleton-code" shape="text" :lines="1" :style="{ width }" :label="label || t('正在加载…')" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.change-diff-skeleton {
  display: flex;
  flex-direction: column;
  min-width: 0;
  width: 100%;
}
.change-diff-skeleton-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 36px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--au-line);
  background: var(--au-bg);
}
.change-diff-skeleton-file {
  width: min(220px, 55%);
}
.change-diff-skeleton-file :deep(.au-skeleton-block) {
  width: 100%;
  height: 13px;
}
.change-diff-skeleton-stat {
  width: 56px;
  flex: none;
}
.change-diff-skeleton-stat :deep(.au-skeleton-block) {
  width: 100%;
  height: 12px;
}
.change-diff-skeleton-hunk {
  padding: 7px 12px;
  border-bottom: 1px solid var(--au-line);
  background: color-mix(in srgb, var(--au-surface-muted) 45%, transparent);
}
.change-diff-skeleton-hunk-bar {
  width: min(190px, 48%);
}
.change-diff-skeleton-hunk-bar :deep(.au-skeleton-block) {
  width: 100%;
  height: 11px;
}
.change-diff-skeleton-lines {
  display: grid;
  gap: 10px;
  padding: 12px;
}
.change-diff-skeleton-row {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 0;
}
.change-diff-skeleton-num {
  width: 28px;
  flex: none;
}
.change-diff-skeleton-num :deep(.au-skeleton-block) {
  width: 100%;
  height: 11px;
  opacity: 0.65;
}
.change-diff-skeleton-code {
  min-width: 0;
}
.change-diff-skeleton-code :deep(.au-skeleton-block) {
  width: 100%;
  height: 12px;
}
</style>
