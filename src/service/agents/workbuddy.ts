import { t } from '../../shared/i18n'
import { existsSync } from 'node:fs'
import { lstat, mkdir, readlink, realpath, symlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { z } from 'zod'
import type { WorkbuddyAgent } from '../../shared/workbuddy-account'
import type { WorkbuddyRuntimeCredential } from '../../shared/workbuddy-runtime'
import type { DriverEvent, Launch } from './driver'
import { AcpDriver } from './acp'

const header = z.string().max(512).refine(value => !/[\r\n\0]/.test(value))
export const workbuddyCredentialSchema = z.object({ access: z.string().min(1).max(32768).refine(value => !/[\r\n\0]/.test(value)), expiresAt: z.number().finite().positive(), uid: header.min(1), domain: header, enterpriseId: header }).strict()
export function workbuddyHome(id: WorkbuddyAgent): string { return id === 'workbuddy' ? process.env.WORKBUDDY_CONFIG_DIR?.trim() || join(homedir(), '.workbuddy') : process.env.WORKBUDDY_AI_CONFIG_DIR?.trim() || join(homedir(), '.workbuddy-ai') }

export async function prepareWorkbuddyRuntime(home: string, id: WorkbuddyAgent, nativeHome = workbuddyHome(id)): Promise<string> {
  const config = join(home, 'workbuddy-runtime', id)
  await mkdir(config, { recursive: true, mode: 0o700 })
  for (const name of ['projects', 'blobs']) {
    const target = join(nativeHome, name), link = join(config, name)
    await mkdir(target, { recursive: true, mode: 0o700 })
    const canonical = await realpath(target)
    try {
      const entry = await lstat(link)
      if (!entry.isSymbolicLink() || await realpath(resolve(dirname(link), await readlink(link))) !== canonical) throw new Error(t('WorkBuddy 会话目录关联已变化，请检查 Kona 数据目录；原文件未修改。'))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      // An existing broken link must not be silently replaced.
      await symlink(canonical, link, process.platform === 'win32' ? 'junction' : 'dir')
    }
  }
  return config
}
export function workbuddyEnvironment(id: WorkbuddyAgent, config: string, raw: WorkbuddyRuntimeCredential): NodeJS.ProcessEnv {
  const auth = workbuddyCredentialSchema.parse(raw)
  if (auth.expiresAt <= Date.now()) throw new Error(t('WorkBuddy 登录已过期，请重新登录。'))
  const env: NodeJS.ProcessEnv = {}
  for (const key of Object.keys(process.env)) if (key.startsWith('CODEBUDDY_')) env[key] = ''
  for (const key of ['ACC_PRODUCT_CONFIG_V2', 'ACC_PRODUCT_CONFIG_V3', 'ACC_PRODUCT_CONFIG_PATH', 'ACC_USER_ID', 'ACC_USER_NICKNAME']) env[key] = ''
  const headers = { 'X-Product': 'SaaS', 'X-IDE-Type': 'WorkBuddy', 'X-IDE-Name': 'WorkBuddy', 'X-IDE-Version': '5.9.3', 'X-Requested-With': 'XMLHttpRequest', 'X-Domain': auth.domain || (id === 'workbuddy' ? 'copilot.tencent.com' : 'www.workbuddy.ai'), 'X-User-Id': encodeURIComponent(auth.uid), ...(auth.enterpriseId ? { 'X-Enterprise-Id': auth.enterpriseId, 'X-Tenant-Id': auth.enterpriseId } : {}) }
  return { ...env, CODEBUDDY_CONFIG_DIR: config, CODEBUDDY_AUTH_TOKEN: auth.access, CODEBUDDY_API_KEY: '', CODEBUDDY_API_KEY_HELPER_DISABLED: '1', CODEBUDDY_BASE_URL: '', CODEBUDDY_INTERNET_ENVIRONMENT: id === 'workbuddy' ? 'internal' : '', CODEBUDDY_CUSTOM_HEADERS: Object.entries(headers).map(([key, value]) => `${key}: ${value}`).join('\n') }
}
export function workbuddyDesktopCliCandidates(id: WorkbuddyAgent): string[] {
  if (process.platform !== 'darwin') return []
  const suffix = 'Contents/Resources/app.asar.unpacked/cli/bin/codebuddy'
  const app = id === 'workbuddy-ai' ? 'WorkBuddy AI.app' : 'WorkBuddy.app'
  return [`/Applications/${app}/${suffix}`, join(homedir(), 'Applications', app, suffix)]
}
export function isWorkbuddyDesktopCli(command: string): boolean {
  try {
    const dist = resolve(dirname(command), '../dist')
    return existsSync(join(dist, 'codebuddy-lite-wb.mjs'))
      && !existsSync(join(dist, 'codebuddy.js'))
      && !existsSync(join(dist, 'codebuddy-headless.js'))
  } catch {
    return false
  }
}
export class WorkbuddyDriver extends AcpDriver {
  constructor(launch: Launch, emit: (event: DriverEvent) => void) {
    const hasNativeAuth = Boolean(launch.env?.CODEBUDDY_AUTH_TOKEN && launch.env.CODEBUDDY_CONFIG_DIR)
    const hasCustomProvider = Boolean(
      launch.env?.CODEBUDDY_DISABLE_BUILTIN_MODELS === '1'
      && launch.env.CODEBUDDY_API_KEY
      && launch.env.CODEBUDDY_CONFIG_DIR
      && launch.env.WORKBUDDY_CONFIG_DIR,
    )
    if (!launch.env || (!hasNativeAuth && !hasCustomProvider)) throw new Error(t('请先登录对应版本的 WorkBuddy，或配置自定义模型供应商，不能沿用 CodeBuddy 默认登录。'))
    const desktopLite = isWorkbuddyDesktopCli(launch.command)
    const args = [
      ...(desktopLite ? ['--serve', '--port', '0', '--host', '127.0.0.1'] : []),
      '--acp', '--permission-mode', 'default', '--strict-mcp-config', '--setting-sources', '',
      ...(launch.probe ? ['--no-session-persistence'] : []),
    ]
    const env = desktopLite ? { ...launch.env, CODEBUDDY_FORCE_LITE_WB_BUNDLE: '1' } : launch.env
    const requireDefault = !launch.executionMode || launch.executionMode === 'default'
    super({ ...launch, env }, emit, { args, requireDefault })
  }
}
