<script setup lang="ts">
import { t } from '../i18n'
import { ref, watch } from 'vue'
import { BButton, BTextArea, BTextField } from '@buddy-ui/vue'
import type { SkillGroup, SkillGroups } from '../../../shared/agent-capabilities'
import { mergePreset, parsePresetDocument, serializePreset } from '../../../shared/skill-group-format'
import { useAppToast } from '../toast'

const props = defineProps<{ selected: string[]; active: boolean }>()
const emit = defineEmits<{ use: [SkillGroup]; count: [number] }>()
const toast = useAppToast()
const snapshot = ref<SkillGroups>({ revision: 0, groups: [] }),
  name = ref(''),
  description = ref(''),
  members = ref('')
const editing = ref(false),
  original = ref(''),
  error = ref(''),
  busy = ref(false),
  removal = ref('')
const fileInput = ref<HTMLInputElement>()

watch(snapshot, (value) => emit('count', value.groups.length))

async function load() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    snapshot.value = await window.desktop!.skillGroups()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('读取失败。')
  } finally {
    busy.value = false
  }
}

watch(() => props.active, (active) => {
  if (active && !editing.value) void load()
}, { immediate: true })
watch(() => props.selected, (names) => { if (names.length) edit(undefined, names) }, { immediate: true })

function edit(group?: SkillGroup, initialMembers: string[] = []) {
  original.value = group?.name ?? ''
  name.value = original.value
  description.value = group?.description ?? ''
  members.value = (group?.skills ?? initialMembers).join('\n')
  editing.value = true
  removal.value = ''
  error.value = ''
}

async function save(groups: SkillGroup[]) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    snapshot.value = await window.desktop!.saveSkillGroups(
      snapshot.value.revision,
      JSON.parse(JSON.stringify(groups)),
    )
    editing.value = false
    removal.value = ''
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('保存失败。')
  } finally {
    busy.value = false
  }
}

function submit() {
  const key = name.value.trim(),
    skills = [
      ...new Set(
        members.value
          .split('\n')
          .map((item) => item.trim())
          .filter(Boolean),
      ),
    ]
  if (!key || snapshot.value.groups.some((g) => g.name === key && g.name !== original.value)) {
    error.value = t('请填写唯一的技能包名称。')
    return
  }
  void save([
    ...snapshot.value.groups.filter((g) => g.name !== original.value),
    { name: key, skills, ...(description.value.trim() ? { description: description.value.trim() } : {}) },
  ])
}

async function syncSkillBuddy() {
  if (busy.value) return
  if (!window.desktop?.syncSkillBuddyGroups) {
    error.value = t('当前后台版本暂不支持自动同步 SkillBuddy，请重启或更新后台后重试。')
    return
  }
  busy.value = true
  error.value = ''
  try {
    const result = await window.desktop.syncSkillBuddyGroups()
    snapshot.value = { revision: result.revision, groups: result.groups }
    editing.value = false
    if (!result.found) {
      toast.notify({ title: t('未检测到本机 SkillBuddy 技能包'), tone: 'info', duration: 3000 })
    } else if (result.added || result.updated) {
      const parts = [
        result.added ? t('新增 {0} 个', { 0: result.added }) : '',
        result.updated ? t('更新 {0} 个', { 0: result.updated }) : '',
      ].filter(Boolean)
      toast.notify({ title: t('已从 SkillBuddy 同步技能包（{0}）', { 0: parts.join('，') }), tone: 'success', duration: 3200 })
    } else {
      toast.notify({ title: t('已是最新，无需更新'), tone: 'info', duration: 2400 })
    }
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('同步 SkillBuddy 技能包失败。')
  } finally {
    busy.value = false
  }
}

function importJson() {
  if (busy.value) return
  fileInput.value?.click()
}

async function importGroup(event: Event) {
  const input = event.target as HTMLInputElement,
    file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    if (file.size > 256 * 1024) throw new Error(t('技能包超过 256 KiB。'))
    let group
    try {
      group = parsePresetDocument(await file.text())
    } catch {
      throw new Error(t('请选择有效的 SkillBuddy v1 技能包 JSON。'))
    }
    const existing = snapshot.value.groups.find((g) => g.name === group.name)
    const merged = mergePreset(existing ? [portable(existing)] : [], group)
    edit(merged.groups[0]!)
    original.value = existing?.name ?? ''
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('读取文件失败。')
  }
}

function portable({ name, skills, description }: SkillGroup) {
  return { name, skills, ...(description ? { description } : {}) }
}

function exportGroup(group: SkillGroup) {
  const link = document.createElement('a')
  const url = URL.createObjectURL(new Blob([serializePreset(portable(group))], { type: 'application/json' }))
  link.href = url
  link.download = group.name.replace(/[\\/:*?"<>|]/g, '-') + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

defineExpose({
  create: () => edit(),
  syncSkillBuddy,
  importJson,
  reload: load,
})
</script>
<template>
  <div class="cap-stack">
    <input
      ref="fileInput"
      type="file"
      accept="application/json,.json"
      :aria-label="t('导入技能包 JSON')"
      hidden
      :disabled="busy"
      @change="importGroup"
    />
    <p v-if="error" class="capability-error" role="alert">
      {{ error }} <BButton size="sm" variant="ghost" @click="load">{{ t('重新读取') }}</BButton>
    </p>
    <section v-if="editing" class="sheet-card cap-group-editor">
      <BTextField v-model="name" :label="t('技能包名称')" :maxlength="120" />
      <BTextField v-model="description" :label="t('说明（可选）')" :maxlength="200" />
      <BTextArea v-model="members" :label="t('Skill 名称（每行一个）')" :rows="7" />
      <div class="cap-group-editor-actions">
        <BButton size="sm" :disabled="busy" @click="editing = false">{{ t('取消') }}</BButton>
        <BButton size="sm" variant="primary" :disabled="busy || !name.trim()" @click="submit">{{ t('保存技能包') }}</BButton>
      </div>
    </section>
    <template v-else>
      <div v-if="snapshot.groups.length" class="cap-group-cards">
        <article v-for="group in snapshot.groups" :key="group.name" class="cap-group-row">
          <div class="cap-group-row-main">
            <div class="cap-group-row-head">
              <strong>{{ group.name }}</strong>
              <BButton size="sm" variant="secondary" @click="emit('use', group)">{{ t('查看成员（') }}{{ group.skills.length }}）</BButton>
            </div>
            <p v-if="group.description" class="cap-group-desc">{{ group.description }}</p>
            <div class="cap-action-line">
              <BButton variant="ghost" size="sm" @click="edit(group)">{{ t('编辑') }}</BButton>
              <BButton variant="ghost" size="sm" @click="exportGroup(group)">{{ t('导出 JSON') }}</BButton>
              <BButton variant="ghost" size="sm" class="cap-group-danger" @click="removal = group.name">{{ t('删除技能包') }}</BButton>
            </div>
          </div>
          <div v-if="removal === group.name" class="cap-group-confirm">
            <span>{{ t('移除这个分组？安装的 Skill 会保留。') }}</span>
            <div class="cap-group-confirm-actions">
              <BButton size="sm" variant="ghost" @click="removal = ''">{{ t('取消') }}</BButton>
              <BButton
                size="sm"
                variant="danger"
                :disabled="busy"
                @click="save(snapshot.groups.filter((g) => g.name !== group.name))"
              >{{ t('确认删除') }}</BButton>
            </div>
          </div>
        </article>
      </div>
      <p v-if="!busy && !snapshot.groups.length" class="cap-group-empty">{{ t('还没有技能包') }}</p>
    </template>
  </div>
</template>
<style scoped>
.cap-group-editor { max-width: 560px; }
.cap-group-editor-actions { display: flex; justify-content: flex-end; gap: 8px; }
.cap-group-cards { border: 1px solid var(--au-line); border-radius: var(--au-radius-control, 8px); overflow: hidden; background: var(--au-surface); }
.cap-group-row { display: grid; gap: 10px; padding: 12px 14px; border-bottom: 1px solid var(--au-line); min-width: 0; }
.cap-group-row:last-child { border-bottom: 0; }
.cap-group-row-main { display: grid; gap: 6px; min-width: 0; }
.cap-group-row-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.cap-group-row-head strong { font-size: 13.5px; font-weight: 600; }
.cap-group-desc { margin: 0; font-size: 12.5px; color: var(--au-text-secondary); line-height: 1.5; }
.cap-group-danger { color: var(--au-text-secondary); }
.cap-group-danger:hover:not(:disabled) { color: var(--au-danger); }
.cap-group-confirm { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; padding: 8px 10px; border-radius: var(--au-radius-small); border: 1px solid color-mix(in srgb, var(--au-danger) 30%, var(--au-line)); background: color-mix(in srgb, var(--au-danger) 6%, var(--au-surface)); font-size: 12.5px; }
.cap-group-confirm-actions { display: flex; gap: 6px; }
.cap-group-empty { margin: 0; padding: 28px 16px; border: 1px solid var(--au-line); border-radius: var(--au-radius-control, 8px); color: var(--au-text-secondary); font-size: 12.5px; text-align: center; }
</style>
