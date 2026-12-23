import { t } from '@kona/shared/i18n'
import { spawn } from 'node:child_process'
import { copyFile, cp, mkdir, readFile, realpath, stat } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import type { ProjectWorktreeConfig } from '@kona/shared/platform-governance'

export interface WorktreeSetupOutcome {
  copiedFiles: string[]
  setupRan: boolean
  setupPassed: boolean | null
  setupOutput: string
}

export function parseWorktreeInclude(raw: string): string[] {
  const out: string[] = []
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const clean = trimmed.replace(/^\/+/, '').replace(/\/+$/, '')
    if (!clean || clean.includes('\0') || clean.split(/[\\/]/).some(part => part === '..' || part === '.git')) continue
    if (!out.includes(clean)) out.push(clean)
    if (out.length >= 40) break
  }
  return out
}

async function safeCopyEntry(projectRoot: string, worktreePath: string, relPath: string): Promise<boolean> {
  if (!relPath || isAbsolute(relPath) || relPath.split(/[\\/]/).some(p => !p || p === '.' || p === '..' || p.toLowerCase() === '.git')) {
    return false
  }
  const sourcePath = join(projectRoot, relPath)
  const destPath = join(worktreePath, relPath)
  try {
    const [realRoot, realSrc] = await Promise.all([realpath(projectRoot), realpath(sourcePath)])
    const rel = relative(realRoot, realSrc)
    if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) return false
    // Do not overwrite if already tracked/present in worktree
    try { await stat(destPath); return false } catch {}
    const info = await stat(realSrc)
    if (info.isFile()) {
      if (info.size > 20 * 1024 * 1024) return false
      await mkdir(dirname(destPath), { recursive: true })
      await copyFile(realSrc, destPath)
      return true
    }
    if (info.isDirectory()) {
      await mkdir(dirname(destPath), { recursive: true })
      await cp(realSrc, destPath, { recursive: true, errorOnExist: false })
      return true
    }
    return false
  } catch {
    return false
  }
}

async function runSetupCommand(cwd: string, command: string, timeoutMs = 90_000): Promise<{ passed: boolean; output: string }> {
  return new Promise(resolve => {
    const shell = process.platform === 'win32' ? 'cmd.exe' : '/bin/sh'
    const args = process.platform === 'win32' ? ['/c', command] : ['-lc', command]
    const child = spawn(shell, args, {
      cwd,
      env: { ...process.env, CI: 'true' },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
      windowsHide: true,
    })
    let output = ''
    let timedOut = false
    const append = (chunk: Buffer) => { output = (output + chunk.toString()).slice(-12000) }
    child.stdout.on('data', append)
    child.stderr.on('data', append)
    const timer = setTimeout(() => {
      timedOut = true
      try {
        if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, 'SIGTERM')
        else child.kill('SIGTERM')
      } catch {}
    }, timeoutMs)
    child.on('error', err => {
      clearTimeout(timer)
      resolve({ passed: false, output: err.message })
    })
    child.on('close', code => {
      clearTimeout(timer)
      resolve({
        passed: !timedOut && code === 0,
        output: (timedOut ? t('{0}\n[初始化脚本超时已终止]', { 0: output }) : output).trim(),
      })
    })
  })
}

export async function prepareWorktreeEnvironment(
  projectRoot: string,
  worktreePath: string,
  config?: ProjectWorktreeConfig,
): Promise<WorktreeSetupOutcome> {
  const filePatterns: string[] = []
  try {
    const raw = await readFile(join(projectRoot, '.worktreeinclude'), 'utf8')
    filePatterns.push(...parseWorktreeInclude(raw))
  } catch {
    // .worktreeinclude is optional
  }
  const merged = [...new Set([...filePatterns, ...parseWorktreeInclude((config?.includePatterns ?? []).join('\n'))])]
  const copiedFiles: string[] = []
  for (const relPath of merged) {
    if (await safeCopyEntry(projectRoot, worktreePath, relPath)) {
      copiedFiles.push(relPath)
    }
  }

  let setupRan = false
  let setupPassed: boolean | null = null
  let setupOutput = ''
  if (config?.setupEnabled && config.setupCommand.trim()) {
    setupRan = true
    const result = await runSetupCommand(worktreePath, config.setupCommand.trim())
    setupPassed = result.passed
    setupOutput = result.output
  }

  return { copiedFiles, setupRan, setupPassed, setupOutput }
}
