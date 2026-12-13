<script setup lang="ts">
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
    error.value = cause instanceof Error ? cause.message : '读取失败。'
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
    error.value = cause instanceof Error ? cause.message : '保存失败。'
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
    error.value = '请填写唯一的技能包名称。'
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
    error.value = '当前后台版本暂不支持自动同步 SkillBuddy，请重启或更新后台后重试。'
    return
  }
  busy.value = true
  error.value = ''
  try {
    const result = await window.desktop.syncSkillBuddyGroups()
    snapshot.value = { revision: result.revision, groups: result.groups }
    editing.value = false
    if (!result.found) {
      toast.notify({ title: '未检测到本机 SkillBuddy 技能包', tone: 'neutral', duration: 3000 })
    } else if (result.added || result.updated) {
      const parts = [
        result.added ? `新增 ${result.added} 个` : '',
        result.updated ? `更新 ${result.updated} 个` : '',
      ].filter(Boolean)
      toast.notify({ title: `已从 SkillBuddy 同步技能包（${parts.join('，')}）`, tone: 'success', duration: 3200 })
    } else {
      toast.notify({ title: '已是最新，无需更新', tone: 'neutral', duration: 2400 })
    }
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '同步 SkillBuddy 技能包失败。'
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
    if (file.size > 256 * 1024) throw new Error('技能包超过 256 KiB。')
    let group
    try {
      group = parsePresetDocument(await file.text())
    } catch {
      throw new Error('请选择有效的 SkillBuddy v1 技能包 JSON。')
    }
    const existing = snapshot.value.groups.find((g) => g.name === group.name)
    const merged = mergePreset(existing ? [portable(existing)] : [], group)
    edit(merged.groups[0]!)
    original.value = existing?.name ?? ''
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '读取文件失败。'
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
      aria-label="导入技能包 JSON"
      hidden
      :disabled="busy"
      @change="importGroup"
    />
    <p v-if="error" class="capability-error" role="alert">
      {{ error }} <BButton size="sm" variant="ghost" @click="load">重新读取</BButton>
    </p>
    <template v-if="editing">
      <BTextField v-model="name" label="技能包名称" :maxlength="120" />
      <BTextField v-model="description" label="说明（可选）" :maxlength="200" />
      <BTextArea v-model="members" label="Skill 名称（每行一个）" :rows="7" />
      <div class="cap-actions">
        <BButton size="sm" :disabled="busy" @click="editing = false">取消</BButton>
        <BButton size="sm" variant="primary" :disabled="busy || !name.trim()" @click="submit">保存技能包</BButton>
      </div>
    </template>
    <template v-else>
      <article v-for="group in snapshot.groups" :key="group.name" class="capability-item">
        <div class="cap-actions">
          <strong>{{ group.name }}</strong>
          <BButton size="sm" @click="emit('use', group)">查看成员（{{ group.skills.length }}）</BButton>
        </div>
        <p v-if="group.description">{{ group.description }}</p>
        <div class="cap-action-line">
          <BButton variant="ghost" size="sm" @click="edit(group)">编辑</BButton>
          <BButton variant="ghost" size="sm" @click="exportGroup(group)">导出 JSON</BButton>
          <BButton variant="ghost" size="sm" @click="removal = group.name">删除技能包</BButton>
        </div>
        <div v-if="removal === group.name" class="cap-actions">
          <span>移除这个分组？安装的 Skill 会保留。</span>
          <BButton size="sm" @click="removal = ''">取消</BButton>
          <BButton
            size="sm"
            :disabled="busy"
            @click="save(snapshot.groups.filter((g) => g.name !== group.name))"
          >确认删除</BButton>
        </div>
      </article>
      <p v-if="!busy && !snapshot.groups.length" class="capability-empty">还没有技能包</p>
    </template>
  </div>
</template>
