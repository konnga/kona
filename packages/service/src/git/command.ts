import { gitExecutable } from './executable'
import { t } from '@kona/shared/i18n'
import { spawn } from 'node:child_process'

export class GitCommandError extends Error {
  constructor(message: string, readonly output: Buffer, readonly exitCode: number | null, readonly interrupted: boolean, readonly missingGit = false) { super(message) }
}

const MISSING_GIT_STDERR_RE = /xcrun:\s*error:\s*invalid active developer path|xcode-select:\s*note:\s*no developer tools were found/i

function env(index?: string, nonInteractive = false, network = false): NodeJS.ProcessEnv {
  const value = { ...process.env }
  // Never let the app's launch environment redirect operations to another index/repository.
  for (const key of Object.keys(value)) if (key.startsWith('GIT_')) delete value[key]
  return { ...value, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', ...(index ? { GIT_INDEX_FILE: index } : {}), ...(nonInteractive ? { GIT_EDITOR: 'true', GIT_SEQUENCE_EDITOR: 'false', GIT_MERGE_AUTOEDIT: 'no' } : {}), ...(network ? { GIT_ASKPASS: 'false', SSH_ASKPASS: 'false', SSH_ASKPASS_REQUIRE: 'never', GCM_INTERACTIVE: 'never' } : {}) }
}
export async function git(root: string, args: string[], index?: string, timeout = 15000, input?: Buffer, nonInteractive = false, options: { signal?: AbortSignal; network?: boolean; nativePathspecs?: boolean } = {}): Promise<Buffer> {
  if (options.signal?.aborted) throw new Error(t('Git 检查已取消。'))
  return new Promise((resolve, reject) => {
    const child = spawn(gitExecutable(), ['--no-pager', ...(options.nativePathspecs ? [] : ['--literal-pathspecs']), '-c', 'core.quotepath=false', '-c', 'color.ui=false', ...args], { cwd: root, env: env(index, nonInteractive, options.network), stdio: ['pipe', 'pipe', 'pipe'], detached: process.platform !== 'win32', windowsHide: true })
    const chunks: Buffer[] = []; let size = 0, stderr = '', fault = '', missingGit = false, killTimer: ReturnType<typeof setTimeout> | undefined
    const kill = (signal: NodeJS.Signals) => { try { if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, signal); else child.kill(signal) } catch {} }
    const stop = (reason: string) => { if (fault) return; fault = reason; kill('SIGTERM'); killTimer = setTimeout(() => kill('SIGKILL'), 1000) }
    const timer = setTimeout(() => stop(t('Git 操作超时，结果可能已经生效，请刷新后确认。')), timeout)
    const abort = () => stop(t('Git 检查已取消。'))
    options.signal?.addEventListener('abort', abort, { once: true })
    child.stdin.on('error', error => { if ((error as NodeJS.ErrnoException).code !== 'EPIPE') stop(t('无法将差异块传给 Git，请刷新后重试。')) })
    child.stdin.end(input)
    child.stdout.on('data', (bytes: Buffer) => { size += bytes.length; if (size > 8 * 1024 * 1024) stop(t('Git 输出超过 8 MB，请在原工具中处理。')); else chunks.push(bytes) })
    child.stderr.on('data', (bytes: Buffer) => { stderr = (stderr + bytes.toString()).slice(-6000) })
    child.on('error', error => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') missingGit = true
      fault = t('无法启动 Git，请检查安装与工作目录。')
    })
    child.on('close', code => {
      clearTimeout(timer); if (killTimer) clearTimeout(killTimer)
      options.signal?.removeEventListener('abort', abort)
      if (fault) kill('SIGKILL')
      if (!missingGit && MISSING_GIT_STDERR_RE.test(stderr)) missingGit = true
      if (fault || code !== 0) reject(new GitCommandError(fault || stderr.trim().slice(0, 2500) || t('Git 操作失败，请检查仓库。'), Buffer.concat(chunks), code, !!fault, missingGit))
      else resolve(Buffer.concat(chunks))
    })
  })
}
