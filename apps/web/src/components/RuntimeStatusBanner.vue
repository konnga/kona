<script setup lang="ts">
import { t } from '../i18n'
import { ref, watch } from 'vue'
import { BButton } from '@buddy-ui/vue'
import type { RuntimeStatus } from '@kona/shared/runtime'

const props = defineProps<{
  runtime: RuntimeStatus
  inset?: boolean
}>()

const emit = defineEmits<{
  reconnect: []
  restart: []
}>()

const confirming = ref(false)
watch(() => props.runtime.state, state => {
  if (state === 'connected' || state === 'updating' || state === 'update-pending') confirming.value = false
})

function requestForceRestart() {
  confirming.value = true
}

function confirmForceRestart() {
  confirming.value = false
  emit('restart')
}
</script>

<template>
  <div v-if="runtime.detail && runtime.state !== 'connected' && runtime.state !== 'updating' && runtime.state !== 'update-pending'" class="runtime-banner" :data-inset="inset || undefined" role="status">
    <span>{{ confirming ? t('立即切换将关闭旧后台中打开的终端和进行中的操作，历史会话均已保留，确认切换吗？') : runtime.detail }}</span>
    <div class="runtime-banner-actions">
      <template v-if="confirming">
        <BButton variant="ghost" size="sm" @click="confirming = false">{{ t('取消') }}</BButton>
        <BButton variant="primary" size="sm" @click="confirmForceRestart">{{ t('确认切换') }}</BButton>
      </template>
      <template v-else>
        <BButton v-if="runtime.canForceRestart && !runtime.canRestart" size="sm" @click="requestForceRestart">{{ t('立即切换后台') }}</BButton>
        <BButton v-if="runtime.canRestart || runtime.state === 'disconnected' || !runtime.canForceRestart" size="sm" :disabled="runtime.state === 'update-pending' && !runtime.canRestart" @click="emit('reconnect')">{{ t('重新连接') }}</BButton>
      </template>
    </div>
  </div>
</template>
