<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { BTextField } from '@buddy-ui/vue'

const props = withDefaults(defineProps<{
  initialValue?: string
  label: string
  placeholder?: string
  selectStem?: boolean
}>(), {
  initialValue: '',
  placeholder: '',
  selectStem: false,
})
const emit = defineEmits<{ finish: [value?: string]; draft: [value: string] }>()
const original = props.initialValue
const draft = ref(original)
const container = ref<HTMLElement>()
const field = ref<InstanceType<typeof BTextField>>()
let finished = false

onMounted(() => {
  if (container.value?.closest('.au-tree-sticky')) return
  field.value?.focus()
  const input = field.value?.$el?.querySelector('input') as HTMLInputElement | null | undefined
  if (!input) return
  if (props.selectStem && original) {
    const dot = original.lastIndexOf('.')
    if (dot > 0) {
      input.setSelectionRange(0, dot)
      return
    }
  }
  input.select()
})

function finish(cancel = false) {
  if (finished) return
  finished = true
  const value = draft.value.trim()
  emit('finish', !cancel && value ? value : undefined)
}

function keydown(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229 || (event.key !== 'Enter' && event.key !== 'Escape')) return
  event.preventDefault()
  finish(event.key === 'Escape')
  const input = event.target as HTMLElement
  input.closest<HTMLElement>('[role="treeitem"]')?.focus({ preventScroll: true })
}
</script>

<template>
  <div ref="container" class="file-name-editor" @pointerdown.stop @click.stop @dblclick.stop @contextmenu.stop @keydown.stop="keydown">
    <BTextField
      ref="field"
      :model-value="draft"
      :label="label"
      hidden-label
      :placeholder="placeholder"
      :maxlength="255"
      autocomplete="off"
      :spellcheck="false"
      @update:model-value="draft = $event; emit('draft', $event)"
      @blur="finish()"
    />
  </div>
</template>

<style>
.file-name-editor {
  min-width: 0;
  flex: 1 1 auto;
  --au-control-height: 24px;
  --au-type-control: 12px;
}
.file-name-editor .au-field-frame {
  border-radius: 4px;
  box-shadow: none;
}
.file-name-editor .au-field-input {
  padding: 1px 6px;
  user-select: text;
}
</style>
