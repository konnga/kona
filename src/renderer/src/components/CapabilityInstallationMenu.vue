<script setup lang="ts">
import { t } from '../i18n'
import { computed } from 'vue'
import { BMenu } from '@buddy-ui/vue'
import { Ellipsis } from '@lucide/vue'
import ActionButton from './ActionButton.vue'
import type { CapabilityBatchAction } from '../../../shared/capability-management'
import type { CapabilityKind, Installation } from '../capability-inventory'

const props = defineProps<{ kind: CapabilityKind; installs: Installation[]; label: string; busy: boolean }>()
const emit = defineEmits<{ edit: [Installation]; batch: [CapabilityBatchAction, Installation[]] }>()
function actions(inst: Installation) {
  const target = inst.inventory.report.targets.find((t) => t.id === inst.item.targetId)
  const editable = !!target && !inst.inventory.context.archived
  const prefix = inst.key + '/'
  return [
    { id: prefix + 'edit', label: props.kind === 'skill' ? t('管理 Skill…') : t('编辑／移除…'), disabled: !editable },
    { id: prefix + 'copy', label: t('安装到其他位置…') },
    { id: prefix + 'sync', label: t('同步到其他位置…') },
    { id: prefix + (inst.item.enabled === false ? 'enable' : 'disable'), label: inst.item.enabled === false ? t('启用…') : t('停用…'), disabled: !editable || !target?.toggle },
    { id: prefix + 'remove', label: t('移除…'), danger: true, separatorBefore: true, disabled: !editable },
  ]
}
const items = computed(() => props.installs.length === 1 ? actions(props.installs[0]!) : props.installs.map((inst) => ({
  id: inst.key, label: inst.inventory.agentName + ' · ' + inst.item.path, children: actions(inst),
})))
function select(id: string) {
  const slash = id.lastIndexOf('/')
  const inst = props.installs.find((i) => i.key === id.slice(0, slash))
  if (!inst) return
  const action = id.slice(slash + 1)
  if (action === 'edit') emit('edit', inst)
  else if (action === 'enable' || action === 'disable' || action === 'remove' || action === 'copy' || action === 'sync')
    emit('batch', action, [inst])
}
</script>
<template>
  <BMenu :items="items" @select="select">
    <ActionButton variant="ghost" size="sm" icon-only :label="label" :disabled="busy"><Ellipsis aria-hidden="true" /></ActionButton>
  </BMenu>
</template>
