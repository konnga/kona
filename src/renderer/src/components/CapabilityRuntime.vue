<script setup lang="ts">
import { t, intlLocale } from '../i18n'
import { onBeforeUnmount, ref, watch } from 'vue'
import { BButton } from '@buddy-ui/vue'
import { Activity } from '@lucide/vue'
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
    if (seq === generation) error.value = cause instanceof Error ? cause.message : t('原生核验失败。')
  } finally {
    if (seq === generation) busy.value = false
  }
}
</script>
<template>
  <div class="cap-runtime-view">
    <section class="sheet-card cap-runtime-bar">
      <div class="cap-runtime-bar-copy">
        <Activity aria-hidden="true" />
        <p class="muted">{{ t('读取现有 Codex 会话的原生清单。MCP 发现可能建立连接。') }}</p>
      </div>
      <BButton variant="secondary" size="sm" :disabled="busy" @click="inspect">{{ busy ? t('正在核验…') : t('核验当前进程') }}</BButton>
    </section>
    <p v-if="error" role="alert" class="capability-error">{{ error }}</p>
    <template v-if="report">
      <div class="cap-runtime-meta">
        <span>{{ new Date(report.checkedAt).toLocaleString(intlLocale()) }}</span>
        <span v-if="report.detail">· {{ report.detail }}</span>
      </div>
      <div v-if="kind === 'mcp'" class="cap-runtime-cards">
        <article v-for="server in report.servers" :key="server.name" class="cap-runtime-row">
          <div class="cap-runtime-row-head">
            <strong>{{ server.name }}</strong>
            <span class="sheet-pill" :data-tone="server.status === 'ready' || server.status === 'connected' ? 'success' : 'neutral'">{{ server.status }}</span>
          </div>
          <p class="cap-meta">{{ t('认证：') }}{{ server.auth }}</p>
          <div class="cap-runtime-tools">
            <span class="cap-meta">{{ t('工具：') }}</span>
            <template v-if="server.tools.length">
              <code v-for="tool in server.tools" :key="tool" class="cap-runtime-chip">{{ tool }}</code>
            </template>
            <span v-else class="cap-meta">{{ t('无') }}</span>
          </div>
        </article>
        <p v-if="!report.servers.length" class="cap-runtime-empty">{{ t('当前进程未报告 MCP 服务。') }}</p>
      </div>
      <div v-else class="cap-runtime-cards">
        <article v-for="skill in report.skills" :key="skill.path" class="cap-runtime-row">
          <div class="cap-runtime-row-head">
            <strong>{{ skill.name }}</strong>
            <span class="sheet-pill" :data-tone="skill.enabled ? 'success' : 'warning'">{{ skill.enabled ? t('启用') : t('停用') }}</span>
          </div>
          <code class="capability-path">{{ skill.path }}</code>
        </article>
        <p v-if="!report.skills.length" class="cap-runtime-empty">{{ t('当前进程未报告 Skill。') }}</p>
      </div>
    </template>
  </div>
</template>
<style scoped>
.cap-runtime-view { display: grid; gap: 14px; min-width: 0; }
.cap-runtime-bar { flex-direction: row; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; }
.cap-runtime-bar-copy { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1; }
.cap-runtime-bar-copy :deep(.lucide) { width: 15px; height: 15px; color: var(--au-text-secondary); flex: none; }
.cap-runtime-bar-copy p { margin: 0; font-size: 12.5px; }
.cap-runtime-meta { display: flex; flex-wrap: wrap; gap: 6px; font-size: 12px; color: var(--au-text-secondary); font-variant-numeric: tabular-nums; }
.cap-runtime-cards { border: 1px solid var(--au-line); border-radius: var(--au-radius-control, 8px); overflow: hidden; background: var(--au-surface); }
.cap-runtime-row { display: grid; gap: 6px; padding: 12px 14px; border-bottom: 1px solid var(--au-line); min-width: 0; }
.cap-runtime-row:last-child { border-bottom: 0; }
.cap-runtime-row-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.cap-runtime-row-head strong { font-size: 13px; font-weight: 550; }
.cap-runtime-row p { margin: 0; }
.cap-runtime-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; }
.cap-runtime-chip { padding: 1px 7px; border-radius: 999px; background: var(--au-surface-muted); font: 11.5px/1.45 var(--au-font-mono); color: var(--au-text); }
.cap-runtime-empty { margin: 0; padding: 18px; text-align: center; font-size: 12.5px; color: var(--au-text-secondary); }
</style>
