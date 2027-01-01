import { ref, watch } from 'vue'
import type { AgentInfo } from '@kona/shared/protocol'
import { modelEnvironment } from '../model-catalog'

// The settings panel can be closed when a parent changes the project or agent.
export function useTaskModel(agent: () => AgentInfo | undefined, projectId: () => string) {
  const model = ref('')
  watch([
    projectId,
    () => agent()?.id,
    () => agent()?.selectedProfile?.id,
    () => modelEnvironment(agent()),
  ], () => { model.value = '' })
  return model
}
