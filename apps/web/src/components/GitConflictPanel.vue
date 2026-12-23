<script setup lang="ts">
import { t } from '../i18n'
import { computed, defineAsyncComponent, onUnmounted, ref, watch } from 'vue'
import { BButton, BDisclosureGroup, BSpinner, BScrollArea } from '@buddy-ui/vue'
import type { WorkspaceContext } from '@kona/shared/workspace'
import type { GitConflict } from '@kona/shared/git-conflicts'
import { conflictBlocks, conflictMarkers } from '@kona/shared/git-conflicts'
import { conflictDrafts, conflictText, dirtyConflictDraft, draftKey, openConflictDraft, workspaceDirtyFiles } from '../file-drafts'
import { workbenchPreferences } from '../workbench-preferences'
const CodeEditor = defineAsyncComponent(() => import('@kona/editor/CodeEditor.vue'))
const props = defineProps<{ session: WorkspaceContext; sessions: WorkspaceContext[]; path: string; revision: string; refreshToken: number; stale: boolean; disabled: boolean }>()
const emit = defineEmits<{ changed: [root: string]; busy: [value: boolean] }>()
const current = ref<GitConflict | null>(null), error = ref(''), notice = ref(''), loading = ref(false), writing = ref(false), baseOpen = ref(false), diskOpen = ref(false), confirmDiscard = ref(false)
const key = computed(() => draftKey(props.session.id, props.path)), draft = computed(() => conflictDrafts.get(key.value))
const view = computed(() => draft.value?.base ?? current.value)
const text = computed(() => draft.value?.text ?? '')
const dirty = computed(() => !!draft.value && dirtyConflictDraft(draft.value))
const outdated = computed(() => !!draft.value && (!current.value || draft.value.base.version !== current.value.version))
const blocks = computed(() => conflictBlocks(text.value, view.value?.markerSize)), markers = computed(() => conflictMarkers(text.value, view.value?.markerSize))
const others = computed(() => current.value ? workspaceDirtyFiles(current.value.root, props.sessions).filter(item => {
  if (item === draft.value) return false
  const root = 'root' in item.base ? item.base.root : props.sessions.find(session => session.id === item.sessionId)?.cwd
  return !root || `${root}/${item.path}` === `${current.value!.root}/${props.path}`
}) : [])
const cannotWrite = computed(() => props.disabled || props.stale || loading.value || writing.value || outdated.value || !!current.value?.blocked || !current.value || others.value.length > 0)
const editable = computed(() => view.value?.working?.kind === 'text' && !!view.value.working.saveRevision && !view.value.blocked)
let generation = 0
function failure(value: unknown) { return value instanceof Error ? value.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('冲突操作失败。') }
async function read() {
  const seq = ++generation, id = props.session.id, path = props.path, revision = props.revision
  loading.value = true; error.value = ''; current.value = null; confirmDiscard.value = false
  try {
    const value = await window.desktop!.gitConflict(id, path, revision)
    if (seq !== generation) return
    current.value = value; openConflictDraft(id, value)
  } catch (value) { if (seq === generation) error.value = failure(value) }
  finally { if (seq === generation) loading.value = false }
}
function change(value: string) { if (draft.value && !writing.value && !loading.value) draft.value.text = value }
function chooseBlock(index: number, side: 'ours' | 'theirs' | 'both') {
  const block = blocks.value[index]; if (!block || !draft.value || writing.value || loading.value) return
  change(text.value.slice(0, block.from) + (side === 'both' ? block.ours + block.theirs : block[side]) + text.value.slice(block.to))
}
function rebaseDraft() { if (draft.value && current.value && !writing.value) { draft.value.base = current.value; diskOpen.value = false } }
function discard() {
  if (!draft.value || writing.value) return
  conflictDrafts.delete(key.value)
  if (current.value) openConflictDraft(props.session.id, current.value)
  confirmDiscard.value = false
}
async function mutate(kind: 'save' | 'resolve') {
  const value = current.value, pending = draft.value, seq = generation, id = props.session.id, path = props.path
  if (!value || !pending || cannotWrite.value || (kind === 'resolve' && (dirty.value || markers.value))) return
  let changed = false
  writing.value = true; pending.saving = true; error.value = ''; notice.value = ''; emit('busy', true)
  try {
    if (kind === 'save') {
      const saved = pending.text
      await window.desktop!.saveGitConflict(id, path, value.revision, value.version, saved)
      // Preserve an accurate clean baseline even if the panel closed while saving.
      if (pending.base.working?.kind === 'text') pending.base = { ...pending.base, working: { ...pending.base.working, text: saved } }
      if (seq === generation) notice.value = t('结果已保存；检查后可标记已解决。')
    } else {
      await window.desktop!.resolveGitConflict(id, path, value.revision, value.version)
      conflictDrafts.delete(draftKey(id, path))
      if (seq === generation) notice.value = t('已标记已解决。')
    }
    changed = true
  } catch (value) { if (seq === generation) error.value = failure(value) }
  finally { pending.saving = false; writing.value = false; emit('busy', false); if (changed) emit('changed', value.root) }
}
watch([() => props.session.id, () => props.path, () => props.revision, () => props.refreshToken], () => { notice.value = ''; baseOpen.value = false; diskOpen.value = false; void read() }, { immediate: true })
onUnmounted(() => { generation++ })
</script>
<template>
  <section class="git-conflict" :aria-label="t('解决冲突')">
    <div class="git-preview-heading"><code>{{ path }}</code><span v-if="view" class="muted">{{ view.operation }}</span></div>
    <BSpinner v-if="loading" :label="t('读取冲突版本')" />
    <p v-if="error" class="inspection-error" role="alert">{{ error }}</p>
    <p v-if="notice" role="status">{{ notice }}</p>
    <template v-if="view">
      <p v-if="view.blocked" class="inspection-error" role="alert">{{ view.blocked }}</p>
      <div class="conflict-sources">
        <section v-for="source in view.stages.slice(1)" :key="source.stage" :aria-label="source.label">
          <div class="conflict-source-heading"><h3>{{ source.label }}</h3><BButton v-if="source.text !== null && editable" size="sm" :disabled="writing || loading" :aria-label="t('采用{0}全文', { 0: source.label })" @click="change(source.text)">{{ t('采用全文') }}</BButton></div>
          <div v-if="source.text !== null" class="conflict-source-code"><CodeEditor :text="source.text" :path="path" :tab-size="workbenchPreferences.editorTabSize" :editable="false" /></div>
          <p v-else class="muted">{{ source.unavailable || t('此阶段没有文件。') }}</p>
        </section>
      </div>
      <BDisclosureGroup v-model:open="baseOpen" :label="view.stages[0]!.label">
        <div v-if="view.stages[0]!.text !== null" class="conflict-source-code"><CodeEditor :text="view.stages[0]!.text!" :path="path" :tab-size="workbenchPreferences.editorTabSize" :editable="false" /></div>
        <p v-else class="muted">{{ view.stages[0]!.unavailable || t('此阶段没有文件。') }}</p>
      </BDisclosureGroup>
      <div class="conflict-result-heading"><h3>{{ t('合并结果') }}<span v-if="dirty"> {{ t('· 未保存') }}</span></h3><span v-if="markers" class="muted">{{ blocks.length ? t('{0} 处冲突', { 0: blocks.length }) : t('仍有冲突标记') }}</span></div>
      <div v-if="editable" class="conflict-result-code"><CodeEditor :key="key" :text="text" :path="path" :tab-size="workbenchPreferences.editorTabSize" :editable="true" :disabled="writing || loading" @change="change" @save="mutate('save')" /></div>
      <p v-else-if="view.missing" class="muted">{{ t('工作文件已删除。标记已解决会暂存此删除。') }}</p>
      <BScrollArea v-if="editable && blocks.length" class="conflict-choices" :label="t('冲突处理选项')">
        <div v-for="(block, index) in blocks" :key="block.from" class="conflict-block">
          <span>{{ t('第') }} {{ block.line }} {{ t('行') }}</span><BButton size="sm" :disabled="writing || loading" :aria-label="t('第 {0} 行采用左侧', { 0: block.line })" @click="chooseBlock(index, 'ours')">{{ t('采用左侧') }}</BButton><BButton size="sm" :disabled="writing || loading" :aria-label="t('第 {0} 行采用右侧', { 0: block.line })" @click="chooseBlock(index, 'theirs')">{{ t('采用右侧') }}</BButton><BButton size="sm" :disabled="writing || loading" :aria-label="t('第 {0} 行保留双方', { 0: block.line })" @click="chooseBlock(index, 'both')">{{ t('保留双方') }}</BButton>
        </div>
      </BScrollArea>
      <template v-if="outdated && current">
        <p class="git-notice">{{ t('磁盘或冲突版本已变化。草稿已保留，请比较后更新保存基准。') }}</p>
        <BDisclosureGroup v-model:open="diskOpen" :label="t('新的磁盘结果')"><div class="conflict-source-code"><CodeEditor :text="conflictText(current)" :path="path" :tab-size="workbenchPreferences.editorTabSize" :editable="false" /></div></BDisclosureGroup>
        <BButton size="sm" :disabled="writing" @click="rebaseDraft">{{ t('采用新基准继续编辑') }}</BButton>
      </template>
      <p v-if="others.length" class="git-notice">{{ t('此文件在其他编辑器中还有未保存草稿，请先保存或放弃后再写入冲突结果。') }}</p>
      <div class="git-line-actions">
        <BButton v-if="editable" :disabled="cannotWrite || !dirty" @click="mutate('save')">{{ t('保存结果') }}</BButton>
        <BButton variant="primary" :disabled="cannotWrite || dirty || markers > 0" @click="mutate('resolve')">{{ view.missing ? t('标记删除已解决') : t('标记已解决') }}</BButton>
        <BButton v-if="dirty && !confirmDiscard" variant="ghost" :disabled="writing" @click="confirmDiscard = true">{{ t('放弃草稿') }}</BButton>
        <template v-if="confirmDiscard"><BButton :disabled="writing" @click="discard">{{ t('确认放弃草稿') }}</BButton><BButton variant="ghost" @click="confirmDiscard = false">{{ t('继续编辑') }}</BButton></template>
      </div>
    </template>
  </section>
</template>
