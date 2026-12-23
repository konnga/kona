<script setup lang="ts">
import { t } from '../i18n'
import { onMounted, ref } from 'vue'
import { BTextField } from '@buddy-ui/vue'

const props = defineProps<{ title: string }>()
const emit = defineEmits<{ finish: [title?: string] }>()
const original = props.title
const draft = ref(original)
const field = ref<InstanceType<typeof BTextField>>()
let finished = false

onMounted(() => {
  field.value?.focus()
  field.value?.$el.querySelector('input')?.select()
})

function finish(cancel = false) {
  if (finished) return
  finished = true
  const title = draft.value.trim()
  emit('finish', !cancel && title && title !== original.trim() ? title : undefined)
}
function keydown(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229 || (event.key !== 'Enter' && event.key !== 'Escape')) return
  event.preventDefault()
  finish(event.key === 'Escape')
  const input = event.target as HTMLElement
  const owner = input.closest<HTMLElement>('[role="treeitem"]')
    ?? input.closest('.conversation-header')?.querySelector<HTMLElement>('[aria-haspopup="menu"]')
  owner?.focus({ preventScroll: true })
}
</script>

<template>
  <div class="session-title-editor" @pointerdown.stop @click.stop @dblclick.stop @keydown.stop="keydown">
    <BTextField ref="field" v-model="draft" :label="t('会话名称')" hidden-label :maxlength="200"
      autocomplete="off" :spellcheck="false" @blur="finish()" />
  </div>
</template>

<style>
.session-title-editor {
  min-width: 0;
  --au-control-height: 26px;
  --au-type-control: 13px;
  -webkit-app-region: no-drag;
}
.session-title-editor .au-field-frame { border-radius: 5px; box-shadow: none; }
.session-title-editor .au-field-input { padding: 2px 6px; user-select: text; }
.conversation-heading .session-title-editor {
  max-width: 480px;
  --au-type-control: 15px;
  margin-block: -3px;
}
.conversation-heading .session-title-editor .au-field-input { font-weight: 600; }
</style>
