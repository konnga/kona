<script setup lang="ts">
import { t } from '../i18n'
import { BSkeleton } from '@buddy-ui/vue'
import { Image as ImageIcon } from '@lucide/vue'

defineProps<{ label?: string | undefined; title?: string | undefined }>()
</script>

<template>
  <span class="image-thumbnail-skeleton" :aria-description="title">
    <BSkeleton shape="rectangle" loading animated :label="label || t('正在读取图片…')" />
    <ImageIcon class="image-thumbnail-skeleton-icon" aria-hidden="true" />
  </span>
</template>

<style scoped>
.image-thumbnail-skeleton {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 120px;
  height: 108px;
  flex: none;
  border: 1px solid var(--au-line);
  border-radius: var(--au-radius-md, 10px);
  overflow: hidden;
  background: var(--au-surface-muted);
}
.image-thumbnail-skeleton :deep(.au-skeleton) {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  gap: 0;
}
.image-thumbnail-skeleton :deep(.au-skeleton[data-shape='rectangle'] .au-skeleton-block) {
  width: 100%;
  height: 100%;
  min-height: 0;
  border-radius: 0;
}
.image-thumbnail-skeleton-icon {
  position: relative;
  z-index: 1;
  width: 22px;
  height: 22px;
  color: var(--au-text-tertiary);
  opacity: 0.42;
  pointer-events: none;
}
</style>
