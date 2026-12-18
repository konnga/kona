<script setup lang="ts">
import { t, intlLocale } from '../i18n'
import { computed } from 'vue'
import { BButton } from '@buddy-ui/vue'
import type { Snapshot } from '../../../shared/protocol'

const props = defineProps<{ projectId: string; snapshot: Snapshot }>()
const emit = defineEmits<{ open: [sessionId: string, runId: string] }>()
const results = computed(() => {
  const sessions = new Map(props.snapshot.sessions.filter(session => session.projectId === props.projectId).map(session => [session.id, session]))
  return (props.snapshot.latestRuns ?? []).flatMap(run => {
    const session = sessions.get(run.sessionId)
    return session ? [{ run, title: session.title }] : []
  })
})
</script>
<template>
  <section class="session-results" :aria-label="t('项目执行结果')">
    <div class="result-context">
      <p v-if="!results.length" role="status">{{ t('此项目尚无执行记录。') }}</p>
      <BButton v-for="{ run, title } in results" :key="run.id" class="history-commit" variant="ghost" @click="emit('open', run.sessionId, run.id)">
        <strong>{{ title }}</strong><span>{{ new Date(run.startedAt).toLocaleString(intlLocale()) }}</span>
      </BButton>
    </div>
  </section>
</template>
