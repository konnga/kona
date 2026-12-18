<script setup lang="ts">
import { t, liveI18n } from '../i18n'
import { BScrollArea } from '@buddy-ui/vue'
import { ChevronDown, Target } from '@lucide/vue'
import type { NativeGoal } from '../../../shared/native-history'
import { conversationDuration } from '../conversation-format'
defineProps<{ goal: NativeGoal }>()
const labels = liveI18n(() => ({ active: t('进行中的目标'), paused: t('目标已暂停'), blocked: t('目标受阻'), usageLimited: t('已达用量限制'), budgetLimited: t('已达目标预算'), complete: t('目标已完成') }))
</script>
<template>
  <details class="native-goal" :data-goal-status="goal.status">
    <summary :title="goal.objective">
      <Target aria-hidden="true" /><strong>{{ labels[goal.status] }}</strong>
      <span class="native-goal-objective">{{ goal.objective }}</span>
      <time>{{ conversationDuration(goal.timeUsedSeconds * 1000) }}</time><ChevronDown class="goal-chevron" aria-hidden="true" />
    </summary>
    <BScrollArea :label="t('目标详情')" class="native-goal-scroll"><div class="native-goal-details"><p>{{ goal.objective }}</p><span>{{ goal.tokensUsed.toLocaleString() }} tokens<span v-if="goal.tokenBudget !== null"> / {{ goal.tokenBudget.toLocaleString() }}</span></span></div></BScrollArea>
  </details>
</template>
<style scoped>
.native-goal { border: 1px solid var(--au-line); border-radius: 12px 12px 0 0; margin: 0 12px -1px; background: var(--au-surface); color: var(--au-text-secondary); font-size: 13px; }
summary { display: flex; align-items: center; gap: 8px; padding: 9px 12px; cursor: pointer; min-width: 0; }
summary svg { width: 16px; height: 16px; flex: none; }
summary strong, summary time { flex: none; }
summary strong { color: var(--au-text); font-weight: 500; }
.native-goal-objective { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; min-width: 0; }
.native-goal-details { padding: 0 12px 12px; overflow-wrap: anywhere; }
.native-goal-details p { white-space: pre-wrap; margin: 4px 0 10px; }
.native-goal-scroll { max-height: 24vh; color: inherit; }
summary::-webkit-details-marker { display: none; }
summary .goal-chevron { width: 13px; }
details[open] .goal-chevron { transform: rotate(180deg); }
@media (max-width: 480px) { .native-goal { margin-inline: 4px; } summary { gap: 5px; padding: 8px; } }
</style>
