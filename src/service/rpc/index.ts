import { registerCapabilityInstructionRoutes } from './capabilities-instructions'
import { registerFilesGitPrRoutes } from './files-git-pr'
import { registerPlatformOrchestrationRoutes } from './platform-orchestration'
import { RpcRouter } from './router'
import { registerSessionNativeRoutes } from './sessions-native'
import { registerTaskPresetRoutes } from './tasks-presets'
import { registerUsageProviderRoutes } from './usage-providers'

export { RpcRouter, type RpcContext } from './router'

export function createServiceRouter(): RpcRouter {
  const router = new RpcRouter()
  registerUsageProviderRoutes(router)
  registerCapabilityInstructionRoutes(router)
  registerSessionNativeRoutes(router)
  registerFilesGitPrRoutes(router)
  registerTaskPresetRoutes(router)
  registerPlatformOrchestrationRoutes(router)
  return router
}
