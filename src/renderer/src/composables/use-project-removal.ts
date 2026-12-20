import { computed, ref } from 'vue'
import type { Ref } from 'vue'
import type { Project, Snapshot } from '../../../shared/protocol'
import { t } from '../i18n'
import type { provideAppMessage } from '../message'

export interface ProjectRemovalHost {
  snapshot: Ref<Snapshot>
  error: Ref<string>
  message: ReturnType<typeof provideAppMessage>
  removeProject(id: string): Promise<boolean>
  /** Releases what still references the removed project; receives the session ids captured before removal. */
  onRemoved(target: Project, sessionIds: string[]): Promise<void>
}

/** Confirmation dialog and flow for removing a project from the sidebar. */
export function useProjectRemoval(host: ProjectRemovalHost) {
  const removeProjectTarget = ref<Project | null>(null)
  const removeProjectOpen = ref(false)
  const removeProjectBusy = ref(false)
  const removeProjectDescription = computed(() => {
    const target = removeProjectTarget.value
    if (!target) return ''
    return t('仅从 Kona 项目列表中移除，不会删除本地项目文件、Agent 原生历史，也不会删除 Kona 中已保存的会话与任务记录；以后重新添加该目录即可恢复。')
  })
  function requestRemoveProject(id: string) {
    const target = host.snapshot.value.projects.find(item => item.id === id)
    if (!target) return
    removeProjectTarget.value = target
    removeProjectOpen.value = true
  }
  async function confirmRemoveProject() {
    const target = removeProjectTarget.value
    if (!target || removeProjectBusy.value) return
    removeProjectBusy.value = true
    const removedSessionIds = host.snapshot.value.sessions.filter(item => item.projectId === target.id).map(item => item.id)
    try {
      const ok = await host.removeProject(target.id)
      if (!ok) {
        host.message.error(host.error.value || t('移除项目失败'), { duration: 4500, closable: true })
        return
      }
      await host.onRemoved(target, removedSessionIds)
      host.message.success(t('已移除项目「{0}」', { 0: target.name }), { duration: 2800 })
    } finally {
      removeProjectBusy.value = false
      removeProjectOpen.value = false
      removeProjectTarget.value = null
    }
  }
  return { removeProjectTarget, removeProjectOpen, removeProjectBusy, removeProjectDescription, requestRemoveProject, confirmRemoveProject }
}
