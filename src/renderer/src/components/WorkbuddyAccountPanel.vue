<script setup lang="ts">
import { t } from '../i18n'
import { computed, onUnmounted, ref, watch } from 'vue'
import { BButton, BSpinner } from '@buddy-ui/vue'
import type { WorkbuddyAgent, WorkbuddyAccountStatus } from '../../../shared/workbuddy-account'
import PanelFrame from './PanelFrame.vue'
import { useAppMessage } from '../message'
const props = defineProps<{ agentId: WorkbuddyAgent; embedded?: boolean }>()
const emit = defineEmits<{ changed: [] }>()
const message = useAppMessage()
const open = defineModel<boolean>('open', { required: true })
const status = ref<WorkbuddyAccountStatus | null>(null), error = ref(''), pendingAction = ref<'' | 'signin' | 'cancel' | 'signout'>('')
const busy = computed(() => pendingAction.value !== '')
let generation = 0
function api() { if (!window.desktop) throw new Error(t('请在桌面应用中登录。')); return window.desktop }
async function sync(): Promise<void> {
  const seq = generation
  try { const result = await api().workbuddyAccountStatus(props.agentId); if (seq === generation && open.value) { status.value = result; emit('changed') } }
  catch { if (seq === generation) error.value = t('读取账号状态失败。') }
}
watch([open, () => props.agentId], () => { generation++; status.value = null; error.value = ''; pendingAction.value = ''; if (open.value) void sync() }, { immediate: true })
const unsubscribe = window.desktop?.onWorkbuddyAccountChange(() => { if (open.value) void sync() })
onUnmounted(() => { generation++; unsubscribe?.() })
async function action(kind: 'signin' | 'cancel' | 'signout') {
  if (busy.value) return
  const seq = generation, id = props.agentId; pendingAction.value = kind; error.value = ''
  try {
    if (kind === 'signin') await api().signInWorkbuddyAccount(id)
    else if (kind === 'cancel') await api().cancelWorkbuddyAccountSignIn(id)
    else await api().signOutWorkbuddyAccount(id)
    if (seq === generation) {
      await sync()
      if (kind === 'signout') message.success(t('已退出账号'), { duration: 2500 })
      else if (kind === 'cancel') message.info(t('已取消登录'), { duration: 2400 })
    }
  } catch (value) {
    const detail = value instanceof Error ? value.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('操作失败。')
    if (seq === generation) {
      error.value = detail
      message.error(detail, { duration: 4500, closable: true })
    }
  } finally {
    if (seq === generation) pendingAction.value = ''
  }
}
</script>
<template>
  <PanelFrame v-model:open="open" :embedded="embedded" :inline="embedded" :title="agentId === 'workbuddy' ? t('WorkBuddy 账号') : t('WorkBuddy AI 账号')">
    <div :class="embedded ? 'workbuddy-account-embedded' : 'session-options'">
      <div class="workbuddy-account-copy">
        <h4 v-if="embedded">
          {{ agentId === 'workbuddy' ? t('WorkBuddy 账号') : t('WorkBuddy AI 账号') }}
          <span v-if="status?.signedIn" class="workbuddy-account-badge">{{ status.name || t('已登录') }}<template v-if="status.expiresAt"> · {{ new Date(status.expiresAt).toLocaleDateString() }}</template></span>
        </h4>
        <p v-else-if="status?.signedIn">{{ status.name || t('已登录') }}<span v-if="status.expiresAt"> · {{ new Date(status.expiresAt).toLocaleDateString() }}</span></p>
        <p class="agent-setup-hint">{{ t('使用此版本的 WorkBuddy 账号与本地会话目录。登录兼容官方客户端接口，可能随供应商更新失效。') }}</p>
        <p v-if="!embedded" class="agent-setup-hint">{{ t('继续原生会话前，请结束 WorkBuddy 中的同一任务，避免两个客户端同时写入。') }}</p>
        <p v-if="error || status?.error" class="inspection-error" role="alert">{{ error || status?.error }}</p>
      </div>
      <div :class="embedded ? 'agent-setup-actions' : 'inline-actions'">
        <template v-if="status?.signingIn">
          <BSpinner size="sm" :label="t('等待浏览器登录')" />
          <BButton size="sm" variant="ghost" :loading="pendingAction === 'cancel'" :disabled="busy" @click="action('cancel')">{{ t('取消登录') }}</BButton>
        </template>
        <template v-else>
          <BButton variant="primary" size="sm" :loading="pendingAction === 'signin'" :disabled="busy || !status" @click="action('signin')">{{ status?.signedIn ? t('重新登录') : t('在浏览器登录') }}</BButton>
          <BButton v-if="status?.signedIn" size="sm" variant="ghost" :loading="pendingAction === 'signout'" :disabled="busy" @click="action('signout')">{{ t('退出账号') }}</BButton>
          <BButton v-if="error && !status" size="sm" variant="ghost" :loading="pendingAction === 'signout'" :disabled="busy" @click="action('signout')">{{ t('移除本机登录') }}</BButton>
        </template>
      </div>
    </div>
  </PanelFrame>
</template>
<style>
.workbuddy-account-embedded {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px 20px;
}
.workbuddy-account-copy {
  display: flex;
  flex-direction: column;
  gap: 3px;
  flex: 1 1 240px;
  min-width: 0;
}
.workbuddy-account-copy h4 {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.workbuddy-account-badge {
  font-size: 12px;
  font-weight: 500;
  color: var(--au-success-text);
}
@container agent-setup (max-width: 520px) {
  .workbuddy-account-embedded {
    flex-direction: column;
    align-items: stretch;
  }
  .workbuddy-account-copy {
    flex-basis: auto;
  }
}
</style>
