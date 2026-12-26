<script setup lang="ts">
import { t } from '../i18n'
import { BButton, BScrollArea } from '@buddy-ui/vue'
import { ArrowUp, CornerDownRight, ListOrdered, Paperclip, Pencil, X } from '@lucide/vue'
import type { QueuedFollowUp } from '../use-workbench'

const props = defineProps<{
  items: readonly QueuedFollowUp[]
  canSendNow?: boolean
  canSteer?: boolean
  running?: boolean
  busy?: boolean
}>()

const emit = defineEmits<{
  edit: [id: string]
  remove: [id: string]
  sendNow: [id: string]
}>()

function sendNowLabel(item: QueuedFollowUp): string {
  if (!props.running) return t('立即发送')
  if (props.canSteer && item.text && !item.attachments.length) return t('立即作为插话发送')
  return t('立即停止当前轮次并发送')
}
</script>

<template>
  <section v-if="items.length" class="composer-queue-bar" :aria-label="t('待发消息队列')">
    <header class="composer-queue-head">
      <span class="composer-queue-title">
        <ListOrdered aria-hidden="true" />
        <span>{{ t('待发队列 ·') }}</span>
        <span class="composer-queue-count">{{ items.length }}</span>
      </span>
    </header>
    <BScrollArea class="composer-queue-scroll" :label="t('待发消息队列')" :viewport-attrs="{ tabindex: -1 }">
      <ul class="composer-queue-list">
        <li v-for="item in items" :key="item.id" class="composer-queue-row">
          <CornerDownRight class="composer-queue-row-icon" aria-hidden="true" />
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
              v-if="canSendNow"
              size="sm"
              variant="ghost"
              class="composer-queue-send"
              :disabled="busy"
              :aria-label="sendNowLabel(item)"
              :title="sendNowLabel(item)"
              @click="emit('sendNow', item.id)"
            >
              <ArrowUp aria-hidden="true" />{{ t('立即发送') }}
            </BButton>
            <BButton
              size="sm"
              variant="ghost"
              icon-only
              class="composer-queue-icon-btn"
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
              class="composer-queue-icon-btn is-remove"
              :aria-label="t('取消排队消息')"
              :title="t('取消排队消息')"
              @click="emit('remove', item.id)"
            >
              <X aria-hidden="true" />
            </BButton>
          </div>
        </li>
      </ul>
    </BScrollArea>
  </section>
</template>

<style scoped>
.composer-queue-bar {
  margin: 0 12px -1px;
  border: 1px solid var(--au-line);
  border-bottom: 0;
  border-radius: 12px 12px 0 0;
  background: color-mix(in srgb, var(--au-surface-muted) 65%, var(--au-surface));
  overflow: hidden;
}
.composer-queue-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 12px;
  border-bottom: 1px solid color-mix(in srgb, var(--au-line) 55%, transparent);
}
.composer-queue-title {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 500;
  color: var(--au-text-secondary);
  line-height: 1.3;
}
.composer-queue-title svg {
  width: 12px;
  height: 12px;
  opacity: 0.8;
}
.composer-queue-count {
  font-variant-numeric: tabular-nums;
}
.composer-queue-scroll {
  max-height: 140px;
}
.composer-queue-list {
  list-style: none;
  margin: 0;
  padding: 2px 0;
  display: grid;
}
.composer-queue-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  min-height: 30px;
  padding: 3px 8px 3px 12px;
  transition: background-color 120ms ease;
}
.composer-queue-row + .composer-queue-row {
  border-top: 1px solid color-mix(in srgb, var(--au-line) 45%, transparent);
}
.composer-queue-row:hover {
  background: var(--au-item-hover);
}
.composer-queue-row-icon {
  width: 12px;
  height: 12px;
  flex: none;
  color: var(--au-text-tertiary);
}
.composer-queue-text {
  flex: 1;
  min-width: 0;
  font-size: 12.5px;
  line-height: 1.4;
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
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 500;
  line-height: 1.45;
  background: color-mix(in srgb, var(--au-text) 6%, transparent);
  color: var(--au-text-secondary);
}
.composer-queue-badge svg {
  width: 11px;
  height: 11px;
}
.composer-queue-badge[data-mode='plan'] {
  background: color-mix(in srgb, var(--au-accent) 12%, transparent);
  color: var(--au-accent);
}
.composer-queue-badge[data-mode='auto'] {
  background: color-mix(in srgb, var(--au-warning, #d97706) 13%, transparent);
  color: var(--au-warning, #d97706);
}
.composer-queue-badge[data-mode='full-access'] {
  background: color-mix(in srgb, var(--au-danger) 12%, transparent);
  color: var(--au-danger);
}
.composer-queue-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex: none;
}
.composer-queue-actions :deep(.composer-queue-send.au-button) {
  min-height: 24px;
  height: 24px;
  padding: 0 7px;
  gap: 3px;
  border-radius: 6px;
  font-size: 11.5px;
  color: var(--au-text-secondary);
}
.composer-queue-actions :deep(.composer-queue-send.au-button:hover:not(:disabled)) {
  color: var(--au-accent);
  background: color-mix(in srgb, var(--au-accent) 10%, transparent);
}
.composer-queue-actions :deep(.composer-queue-send.au-button svg) {
  width: 12px;
  height: 12px;
}
.composer-queue-actions :deep(.composer-queue-icon-btn.au-button) {
  width: 24px;
  min-width: 24px;
  height: 24px;
  min-height: 24px;
  padding: 0;
  border-radius: 6px;
  color: var(--au-text-secondary);
}
.composer-queue-actions :deep(.composer-queue-icon-btn.au-button svg) {
  width: 13px;
  height: 13px;
}
.composer-queue-actions :deep(.composer-queue-icon-btn.is-remove.au-button:hover:not(:disabled)) {
  color: var(--au-danger);
  background: color-mix(in srgb, var(--au-danger) 10%, transparent);
}
@media (max-width: 480px) {
  .composer-queue-bar { margin-inline: 6px; }
  .composer-queue-head { padding: 5px 10px; }
  .composer-queue-row { padding: 3px 6px 3px 10px; }
}
</style>
