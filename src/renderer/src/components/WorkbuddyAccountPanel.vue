<script setup lang="ts">
import { onUnmounted, ref, watch } from 'vue'
import { BButton, BSpinner } from '@buddy-ui/vue'
import type { WorkbuddyAgent, WorkbuddyAccountStatus } from '../../../shared/workbuddy-account'
import PanelFrame from './PanelFrame.vue'
const props = defineProps<{ agentId: WorkbuddyAgent; embedded?: boolean }>()
const emit = defineEmits<{ changed: [] }>()
const open = defineModel<boolean>('open', { required: true })
const status = ref<WorkbuddyAccountStatus | null>(null), error = ref(''), busy = ref(false)
let generation = 0
function api() { if (!window.desktop) throw new Error('请在桌面应用中登录。'); return window.desktop }
async function sync(): Promise<void> {
  const seq = generation
  try { const result = await api().workbuddyAccountStatus(props.agentId); if (seq === generation && open.value) { status.value = result; emit('changed') } }
  catch { if (seq === generation) error.value = '读取账号状态失败。' }
}
watch([open, () => props.agentId], () => { generation++; status.value = null; error.value = ''; busy.value = false; if (open.value) void sync() }, { immediate: true })
const unsubscribe = window.desktop?.onWorkbuddyAccountChange(() => { if (open.value) void sync() })
onUnmounted(() => { generation++; unsubscribe?.() })
async function action(kind: 'signin' | 'cancel' | 'signout') {
  if (busy.value) return
  const seq = generation, id = props.agentId; busy.value = true; error.value = ''
  try { if (kind === 'signin') await api().signInWorkbuddyAccount(id); else if (kind === 'cancel') await api().cancelWorkbuddyAccountSignIn(id); else await api().signOutWorkbuddyAccount(id); if (seq === generation) await sync() }
  catch (value) { if (seq === generation) error.value = value instanceof Error ? value.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '操作失败。' }
  finally { if (seq === generation) busy.value = false }
}
</script>
<template>
  <PanelFrame v-model:open="open" :embedded="embedded" :title="agentId === 'workbuddy' ? 'WorkBuddy 账号' : 'WorkBuddy AI 账号'">
    <div class="session-options">
      <p v-if="status?.signedIn">{{ status.name || '已登录' }}<span v-if="status.expiresAt"> · {{ new Date(status.expiresAt).toLocaleDateString() }}</span></p>
      <p class="muted">通过公开 CodeBuddy CLI 运行，并使用此版本的 WorkBuddy 账号与原生会话。登录兼容官方客户端的非公开接口，可能随供应商更新失效，账号使用风险需自行确认。</p>
      <p v-if="!embedded" class="muted">先安装 @tencent-ai/codebuddy-code，在 Agent 设置中填写 codebuddy 可执行路径。继续原生会话前，请结束 WorkBuddy 中的同一任务，避免两个客户端同时写入。</p>
      <div class="inline-actions">
        <template v-if="status?.signingIn"><BSpinner size="sm" label="等待浏览器登录" /><BButton :disabled="busy" @click="action('cancel')">取消登录</BButton></template>
        <template v-else><BButton variant="primary" :disabled="busy || !status" @click="action('signin')">{{ status?.signedIn ? '重新登录' : '在浏览器登录' }}</BButton><BButton v-if="status?.signedIn" :disabled="busy" @click="action('signout')">退出账号</BButton></template>
      </div>
      <p v-if="error || status?.error" class="inspection-error" role="alert">{{ error || status?.error }}</p>
      <BButton v-if="error && !status" :disabled="busy" @click="action('signout')">移除本机登录</BButton>
    </div>
  </PanelFrame>
</template>
