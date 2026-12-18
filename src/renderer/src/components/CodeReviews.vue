<script setup lang="ts">
import { t } from '../i18n'
import { computed, onUnmounted, ref, watch } from 'vue'
import { BButton, BDisclosureGroup, BSpinner } from '@buddy-ui/vue'
import { reviewLocation, type CodeReview } from '../../../shared/code-reviews'

const props = defineProps<{
  sessionId: string; open: boolean; available: boolean; running: boolean
  target: { id: string } | null; focusReady: boolean
}>()
const emit = defineEmits<{ openFile: [path: string] }>()
const section = ref<HTMLElement>()
const reviews = ref<CodeReview[]>([])
const targetedReview = ref<CodeReview | null>(null)
const waitingForFocus = ref('')
const displayedReviews = computed(() => {
  const targeted = targetedReview.value
  return targeted && !reviews.value.some(review => review.id === targeted.id) ? [targeted, ...reviews.value] : reviews.value
})
const excerpts = ref<Record<string, boolean>>({})
const cursor = ref<number | null>(null)
const loading = ref(false), updating = ref(''), error = ref('')
let request = 0

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(cause)
}

async function load(before?: number): Promise<void> {
  const api = window.desktop
  if (!api) return
  const id = props.sessionId, generation = ++request
  const targetId = before === undefined ? props.target?.id : undefined
  loading.value = true; error.value = ''
  try {
    const page = await api.codeReviews(id, before)
    if (generation !== request) return
    if (before === undefined) {
      const targeted = targetId ? page.reviews.find(review => review.id === targetId) ?? await api.codeReview(id, targetId) : null
      if (generation !== request) return
      targetedReview.value = targeted
      if (targetId && !targeted) error.value = t('这条批注已不可用。')
    }
    reviews.value = before === undefined ? page.reviews : [...reviews.value, ...page.reviews]
    cursor.value = page.nextCursor
  } catch (cause) {
    if (generation === request) error.value = errorMessage(cause)
  } finally {
    if (generation === request) loading.value = false
  }
}

async function setResolved(review: CodeReview): Promise<void> {
  const api = window.desktop, id = props.sessionId
  if (!api || !props.available || loading.value || updating.value) return
  const generation = request
  updating.value = review.id; error.value = ''
  try {
    await api.resolveCodeReview(id, review.id, !review.resolved)
    if (generation === request) review.resolved = !review.resolved
  } catch (cause) {
    if (generation === request) error.value = errorMessage(cause)
  } finally {
    if (generation === request) updating.value = ''
  }
}

watch([() => props.open, () => props.sessionId, () => props.available, () => props.target], ([open, id, available, target], [, previousId]) => {
  request++; loading.value = false; updating.value = ''; error.value = ''
  if (id !== previousId) { reviews.value = []; cursor.value = null; excerpts.value = {}; targetedReview.value = null }
  else if (!target || target.id !== targetedReview.value?.id) targetedReview.value = null
  waitingForFocus.value = open ? target?.id ?? '' : ''
  if (open && available) void load()
}, { immediate: true })
watch([waitingForFocus, loading, displayedReviews, () => props.focusReady], ([id, busy, , ready]) => {
  if (!id || busy || !ready || !props.open) return
  const card = [...(section.value?.querySelectorAll<HTMLElement>('[data-sent-review]') ?? [])].find(node => node.dataset.sentReview === id)
  if (!card) return
  waitingForFocus.value = ''
  card.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  card.focus({ preventScroll: true })
}, { flush: 'post' })
watch(() => props.running, (running, wasRunning) => {
  if (wasRunning && !running && props.open && props.available && !updating.value) void load()
})
onUnmounted(() => { request++ })
</script>

<template>
  <section v-if="displayedReviews.length || error || (loading && target)" ref="section" class="review-notes" :aria-label="t('已发送的代码批注')">
    <h3>{{ t('复审批注') }}</h3>
    <p v-if="error" role="alert" class="inspection-error">{{ error }}</p>
    <article v-for="review in displayedReviews" :key="review.id" class="review-note" :aria-label="`${review.path}，${reviewLocation(review)}`" :data-sent-review="review.id" tabindex="-1">
      <div class="review-note-heading"><strong>{{ review.path }}</strong><span class="muted">{{ review.resolved ? t('已解决') : t('待复审') }}</span></div>
      <span class="muted">{{ reviewLocation(review) }}</span>
      <p>{{ review.comment }}</p>
      <BDisclosureGroup :label="t('原审阅片段')" variant="plain" :open="!!excerpts[review.id]" @update:open="excerpts[review.id] = $event"><pre>{{ review.code }}</pre></BDisclosureGroup>
      <div class="review-note-actions">
        <BButton size="sm" variant="ghost" @click="emit('openFile', review.path)">{{ t('查看当前文件') }}</BButton>
        <BButton size="sm" :disabled="!available || loading || !!updating" @click="setResolved(review)">{{ review.resolved ? t('重新打开') : t('标记已解决') }}</BButton>
      </div>
    </article>
    <BSpinner v-if="loading" :label="t('读取已发送的批注')" />
    <BButton v-else-if="error || cursor !== null" size="sm" variant="ghost" :disabled="!available || !!updating" @click="load(error ? undefined : cursor ?? undefined)">{{ error ? t('重新读取批注') : t('加载更多') }}</BButton>
  </section>
</template>
