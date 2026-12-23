<script setup lang="ts">
import { t } from '../i18n'
import { BButton } from '@buddy-ui/vue'
import { CornerDownRight, ListOrdered, Paperclip, Pencil, X } from '@lucide/vue'
import type { QueuedFollowUp } from '../use-workbench'

defineProps<{
  items: readonly QueuedFollowUp[]
  canSteer?: boolean
  steering?: boolean
}>()

const emit = defineEmits<{
  edit: [id: string]
  remove: [id: string]
  steer: [id: string]
}>()
</script>

<template>
  <section v-if="items.length" class="composer-queue-bar" :aria-label="t('待发消息队列')">
    <header class="composer-queue-head">
      <span class="composer-queue-title">
        <ListOrdered aria-hidden="true" />
        {{ t('待发队列 ·') }} {{ items.length }}
      </span>
    </header>
    <ul class="composer-queue-list">
      <li v-for="item in items" :key="item.id" class="composer-queue-row">
        <span class="composer-queue-text" :title="item.text || t('{0} 个附件', { 0: item.attachments.length })">
          {{ item.text || t('{0} 个附件', { 0: item.attachments.length }) }}
        </span>
        <span v-if="item.attachments.length && item.text" class="composer-queue-badge">
          <Paperclip aria-hidden="true" />{{ item.attachments.length }}
        </span>
        <span v-if="item.executionMode === 'plan'" class="composer-queue-badge" data-mode="plan">{{ t('规划') }}</span>
        <span v-else-if="item.executionMode === 'auto'" class="composer-queue-badge" data-mode="auto">{{ t('自动') }}</span>
        <span v-else-if="item.executionMode === 'full-access'" class="composer-queue-badge" data-mode="full-access">{{ t('完全访问') }}</span>
        <div class="composer-queue-actions">
          <BButton
            v-if="canSteer && item.text && !item.attachments.length"
            size="sm"
            variant="ghost"
            :disabled="steering"
            :aria-label="t('立即作为插话发送')"
            @click="emit('steer', item.id)"
          >
            <CornerDownRight aria-hidden="true" />{{ t('插话') }}
          </BButton>
          <BButton
            size="sm"
            variant="ghost"
            icon-only
            :aria-label="t('移回输入框编辑')"
            :title="t('移回输入框编辑')"
            @click="emit('edit', item.id)"
          >
            <Pencil aria-hidden="true" />
          </BButton>
          <BButton
            size="sm"
            variant="ghost"
            icon-only
            :aria-label="t('取消排队消息')"
            :title="t('取消排队消息')"
            @click="emit('remove', item.id)"
          >
            <X aria-hidden="true" />
          </BButton>
        </div>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.composer-queue-bar {
  display: grid;
  gap: 4px;
  margin-bottom: 6px;
  padding: 6px 10px;
  border: 1px solid var(--au-line);
  border-radius: var(--au-radius, 12px);
  background: var(--au-surface-muted);
}
.composer-queue-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.composer-queue-title {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--au-text-secondary);
}
.composer-queue-title svg {
  width: 13px;
  height: 13px;
}
.composer-queue-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 3px;
}
.composer-queue-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding: 3px 4px;
  border-radius: 7px;
  background: var(--au-surface);
  border: 1px solid color-mix(in srgb, var(--au-line) 75%, transparent);
}
.composer-queue-text {
  flex: 1;
  min-width: 0;
  padding-inline-start: 4px;
  font-size: 12.5px;
  color: var(--au-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.composer-queue-badge {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  flex: none;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 500;
  background: var(--au-surface-muted);
  color: var(--au-text-secondary);
}
.composer-queue-badge svg {
  width: 11px;
  height: 11px;
}
.composer-queue-badge[data-mode='plan'] {
  background: color-mix(in srgb, var(--au-accent) 14%, transparent);
  color: var(--au-accent);
}
.composer-queue-badge[data-mode='auto'] {
  background: color-mix(in srgb, var(--au-warning, #d97706) 15%, transparent);
  color: var(--au-warning, #d97706);
}
.composer-queue-badge[data-mode='full-access'] {
  background: color-mix(in srgb, var(--au-danger) 14%, transparent);
  color: var(--au-danger);
}
.composer-queue-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex: none;
}
</style>
