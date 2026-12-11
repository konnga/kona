<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { BButton } from '@buddy-ui/vue'
import type { Session } from '../../../shared/protocol'
import type { CapabilityRuntimeReport } from '../../../shared/capability-management'
const props = defineProps<{ session: Session; kind: 'skill' | 'mcp' }>()
const report = ref<CapabilityRuntimeReport | null>(null),
  busy = ref(false),
  error = ref('')
let generation = 0
watch(
  () => props.session.id,
  () => {
    generation++
    report.value = null
    busy.value = false
    error.value = ''
  },
)
onBeforeUnmount(() => generation++)
async function inspect() {
  const seq = ++generation
  busy.value = true
  error.value = ''
  try {
    const result = await window.desktop!.inspectCapabilityRuntime(props.session.id)
    if (seq === generation) report.value = result
  } catch (cause) {
    if (seq === generation) error.value = cause instanceof Error ? cause.message : '原生核验失败。'
  } finally {
    if (seq === generation) busy.value = false
  }
}
</script>
<template>
  <div class="cap-stack">
    <p>读取现有 Codex 会话的原生清单。MCP 发现可能建立连接。</p>
    <div>
      <BButton :disabled="busy" @click="inspect">{{ busy ? '正在核验…' : '核验当前进程' }}</BButton>
    </div>
    <p v-if="error" role="alert" class="capability-error">{{ error }}</p>
    <template v-if="report"
      ><small>{{ new Date(report.checkedAt).toLocaleString() }} · {{ report.detail }}</small>
      <template v-if="kind === 'mcp'"
        ><article v-for="server in report.servers" :key="server.name" class="capability-item">
          <strong>{{ server.name }} · {{ server.status }}</strong>
          <p>认证：{{ server.auth }}</p>
          <p>工具：{{ server.tools.join('、') || '无' }}</p>
        </article></template
      >
      <template v-else
        ><article v-for="skill in report.skills" :key="skill.path" class="capability-item">
          <strong>{{ skill.name }} · {{ skill.enabled ? '启用' : '停用' }}</strong
          ><code>{{ skill.path }}</code>
        </article></template
      >
    </template>
  </div>
</template>
