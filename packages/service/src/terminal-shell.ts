import { t } from '@kona/shared/i18n'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir, userInfo } from 'node:os'
import { basename, delimiter, isAbsolute, join, win32 } from 'node:path'

const SHIM_VERSION = 'v2'
const BASH_SHIM_VERSION = 'v2'
const PWSH_SHIM_VERSION = 'v1'

export type TerminalShellKind = 'zsh' | 'bash' | 'pwsh' | 'cmd' | 'posix'

export interface ResolvedTerminalShell {
  shell: string
  args: string[]
  kind: TerminalShellKind
}

const ZSHENV_SCRIPT = `# Kona shell integration shim (${SHIM_VERSION})
if [[ -n "\${__KONA_ZDOTDIR:-}" ]]; then
  _kona_shim_dir="$__KONA_ZDOTDIR"
  if [[ -n "\${__KONA_ORIG_ZDOTDIR+x}" ]]; then
    export ZDOTDIR="$__KONA_ORIG_ZDOTDIR"
  else
    unset ZDOTDIR
  fi
  if [[ -r "\${ZDOTDIR:-$HOME}/.zshenv" ]]; then
    source "\${ZDOTDIR:-$HOME}/.zshenv"
  fi
  if [[ -o interactive ]]; then
    export ZDOTDIR="$_kona_shim_dir"
  fi
  unset _kona_shim_dir
fi
`

const ZSHRC_SCRIPT = `# Kona shell integration shim (${SHIM_VERSION})
if [[ -n "\${__KONA_ORIG_ZDOTDIR+x}" ]]; then
  export ZDOTDIR="$__KONA_ORIG_ZDOTDIR"
else
  unset ZDOTDIR
fi
unset __KONA_ORIG_ZDOTDIR __KONA_ZDOTDIR

if [[ -r "\${ZDOTDIR:-$HOME}/.zshrc" ]]; then
  source "\${ZDOTDIR:-$HOME}/.zshrc"
fi

__kona_osc7() {
  emulate -L zsh
  local p="$PWD"
  p="\${p//\\%/%25}"
  p="\${p// /%20}"
  p="\${p//#/%23}"
  p="\${p//\\?/%3F}"
  printf '\\e]7;file://%s%s\\a' "\${HOST:-localhost}" "$p"
}

__kona_git_branch() {
  emulate -L zsh
  local dir="$PWD" head="" ref="" gitdir=""
  while [[ -n "$dir" ]]; do
    if [[ -f "$dir/.git/HEAD" ]]; then
      read -r head < "$dir/.git/HEAD" 2>/dev/null || return
      break
    elif [[ -f "$dir/.git" ]]; then
      read -r gitdir < "$dir/.git" 2>/dev/null || return
      gitdir="\${gitdir#gitdir: }"
      [[ "$gitdir" != /* ]] && gitdir="$dir/$gitdir"
      if [[ -f "$gitdir/HEAD" ]]; then
        read -r head < "$gitdir/HEAD" 2>/dev/null || return
        break
      fi
    fi
    [[ "$dir" == "/" ]] && break
    dir="\${dir:h}"
  done
  if [[ "$head" == ref:\\ refs/heads/* ]]; then
    ref="\${head#ref: refs/heads/}"
  elif [[ -n "$head" ]]; then
    ref="\${head[1,7]}"
  fi
  [[ -n "$ref" ]] && printf ' %%F{magenta}%s%%f' "$ref"
}

__kona_precmd() {
  local last_status=$?
  __kona_osc7
  if [[ "\${__kona_prompt_styled:-0}" == "1" ]]; then
    __kona_git_info="$(__kona_git_branch)"
    if (( last_status != 0 )); then
      __kona_status_info=" %F{red}✗ \${last_status}%f"
    else
      __kona_status_info=""
    fi
  fi
}

autoload -Uz add-zsh-hook 2>/dev/null
if typeset -f add-zsh-hook >/dev/null 2>&1; then
  add-zsh-hook precmd __kona_precmd
  add-zsh-hook chpwd __kona_osc7
else
  precmd_functions+=(__kona_precmd)
  chpwd_functions+=(__kona_osc7)
fi

if [[ -z "\${ZSH:-}" && -z "\${STARSHIP_SHELL:-}" && -z "\${POWERLEVEL9K_MODE:-}" && -z "\${RPROMPT:-}" && "$PS1" != *"%F"* && "$PS1" != *"%K"* && "$PS1" != *$'\\e'* ]]; then
  __kona_prompt_styled=1
  setopt PROMPT_SUBST
  PROMPT='%B%F{blue}%2~%f%b\${__kona_git_info}\${__kona_status_info} %(?.%F{green}❯%f.%F{red}❯%f) '
fi
`

const BASHRC_SCRIPT = `# Kona bash shell integration (${BASH_SHIM_VERSION})
if [ -n "\${MSYSTEM:-}" ] && [ -r /etc/profile ]; then . /etc/profile; fi
if [ -r /etc/bash.bashrc ]; then . /etc/bash.bashrc; fi
if [ -r "$HOME/.bashrc" ]; then . "$HOME/.bashrc"; fi

__kona_osc7() {
  local p="$PWD"
  p="\${p//\\%/%25}"
  p="\${p// /%20}"
  p="\${p//#/%23}"
  p="\${p//\\?/%3F}"
  printf '\\033]7;file://%s%s\\007' "\${HOSTNAME:-localhost}" "$p"
}

__kona_bash_prompt() {
  local last_status=$?
  __kona_osc7
  if [ "\${__kona_prompt_styled:-0}" = "1" ]; then
    local dir="$PWD"
    if [ "$dir" = "$HOME" ]; then
      dir="~"
    elif [ "\${dir#$HOME/}" != "$dir" ]; then
      dir="~/\${dir#$HOME/}"
    fi
    local parent="\${dir%/*}"
    local base="\${dir##*/}"
    local short="$dir"
    if [ -n "$parent" ] && [ "$parent" != "$dir" ] && [ "$parent" != "/" ]; then
      short="\${parent##*/}/$base"
    fi
    local status_part=""
    local arrow="\\[\\033[32m\\]❯\\[\\033[0m\\]"
    if [ "$last_status" -ne 0 ]; then
      status_part=" \\[\\033[31m\\]✗ \${last_status}\\[\\033[0m\\]"
      arrow="\\[\\033[31m\\]❯\\[\\033[0m\\]"
    fi
    PS1="\\[\\033[1;34m\\]\${short}\\[\\033[0m\\]\${status_part} \${arrow} "
  fi
}

if [ -z "\${STARSHIP_SHELL:-}" ] && [[ "\${PS1:-}" != *$'\\033'* ]] && [[ "\${PS1:-}" != *'\\e['* ]] && [[ "\${PS1:-}" != *'\\033['* ]]; then
  __kona_prompt_styled=1
fi

case ";\${PROMPT_COMMAND:-};" in
  *";__kona_bash_prompt;"*) ;;
  *) PROMPT_COMMAND="__kona_bash_prompt\${PROMPT_COMMAND:+;$PROMPT_COMMAND}" ;;
esac
`

const PWSH_INIT_SCRIPT = `# Kona PowerShell shell integration (${PWSH_SHIM_VERSION})
$__konaOrigPrompt = if (Test-Path Function:\\prompt) { $function:prompt } else { $null }
function global:prompt {
  $lastOk = $?
  $loc = $executionContext.SessionState.Path.CurrentLocation
  if ($loc.Provider.Name -eq 'FileSystem') {
    $p = $loc.ProviderPath -replace '\\\\', '/'
    if ($p -match '^[A-Za-z]:') { $p = "/$p" }
    $encoded = [System.Uri]::EscapeUriString($p)
    [Console]::Write("$([char]27)]7;file://$($env:COMPUTERNAME)$encoded$([char]7)")
  }
  if ($__konaOrigPrompt) {
    return & $__konaOrigPrompt
  }
  $leaf = Split-Path -Leaf $loc.Path
  if (-not $leaf) { $leaf = $loc.Path }
  $e = [char]27
  $arrow = if ($lastOk) { "$e[32m>$e[0m" } else { "$e[31m>$e[0m" }
  return "$e[1;34m$leaf$e[0m $arrow "
}
`

let preparedZshDir: string | null = null
let preparedBashFile: string | null = null
let preparedPwshFile: string | null = null

function runtimeUid(): string {
  return typeof process.getuid === 'function' ? String(process.getuid()) : 'user'
}

export function classifyShell(shellPath: string): TerminalShellKind {
  const name = basename(shellPath.replace(/\\/g, '/')).toLowerCase().replace(/\.exe$/, '')
  if (name === 'zsh') return 'zsh'
  if (name === 'bash') return 'bash'
  if (name === 'pwsh' || name === 'powershell') return 'pwsh'
  if (name === 'cmd') return 'cmd'
  return 'posix'
}

function isAbsoluteForPlatform(value: string, platform: NodeJS.Platform): boolean {
  return platform === 'win32' ? win32.isAbsolute(value) : isAbsolute(value)
}

function findExecutableOnPath(
  names: string[],
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
  exists: (path: string) => boolean,
): string | null {
  const pathKey = Object.keys(env).find(key => key.toLowerCase() === 'path') ?? 'PATH'
  const rawPath = env[pathKey] ?? ''
  const sep = platform === 'win32' ? ';' : delimiter
  const joinPath = platform === 'win32' ? win32.join : join
  for (const dir of rawPath.split(sep)) {
    const trimmed = dir.trim().replace(/^"|"$/g, '')
    if (!trimmed) continue
    for (const name of names) {
      const candidate = joinPath(trimmed, name)
      if (exists(candidate)) return candidate
    }
  }
  return null
}

function defaultArgsForKind(kind: TerminalShellKind): string[] {
  if (kind === 'pwsh') return ['-NoLogo']
  if (kind === 'cmd') return []
  return ['-i']
}

function findGitBash(
  env: NodeJS.ProcessEnv,
  exists: (path: string) => boolean,
): string | null {
  const candidates: string[] = []
  const gitFromPath = findExecutableOnPath(['git.exe'], env, 'win32', exists)
  if (gitFromPath) {
    const gitDir = win32.dirname(gitFromPath)
    const gitParent = win32.dirname(gitDir)
    candidates.push(win32.join(gitDir, 'bash.exe'))
    candidates.push(win32.join(gitParent, 'bin', 'bash.exe'))
    candidates.push(win32.join(gitParent, 'usr', 'bin', 'bash.exe'))
  }
  const programFiles = env.ProgramFiles || 'C:\\Program Files'
  const programFilesX86 = env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
  const localAppData = env.LOCALAPPDATA || ''
  candidates.push(win32.join(programFiles, 'Git', 'bin', 'bash.exe'))
  candidates.push(win32.join(programFiles, 'Git', 'usr', 'bin', 'bash.exe'))
  candidates.push(win32.join(programFilesX86, 'Git', 'bin', 'bash.exe'))
  if (localAppData) {
    candidates.push(win32.join(localAppData, 'Programs', 'Git', 'bin', 'bash.exe'))
  }
  for (const candidate of candidates) {
    if (candidate && exists(candidate)) return candidate
  }
  const bashFromPath = findExecutableOnPath(['bash.exe'], env, 'win32', exists)
  if (bashFromPath && !/[\\/](?:system32|syswow64)[\\/]/i.test(bashFromPath)) {
    return bashFromPath
  }
  return null
}

export function resolveTerminalShell(
  customShell?: string,
  options: {
    platform?: NodeJS.Platform
    env?: NodeJS.ProcessEnv
    exists?: (path: string) => boolean
    userShell?: string | null
  } = {},
): ResolvedTerminalShell {
  const platform = options.platform ?? process.platform
  const env = options.env ?? process.env
  const exists = options.exists ?? existsSync

  if (customShell && isAbsoluteForPlatform(customShell, platform) && exists(customShell)) {
    const kind = classifyShell(customShell)
    return { shell: customShell, args: defaultArgsForKind(kind), kind }
  }

  if (platform === 'win32') {
    const gitBash = findGitBash(env, exists)
    if (gitBash) {
      return { shell: gitBash, args: defaultArgsForKind('bash'), kind: 'bash' }
    }
    const fromPath = findExecutableOnPath(['pwsh.exe', 'powershell.exe'], env, platform, exists)
    if (fromPath) {
      const kind = classifyShell(fromPath)
      return { shell: fromPath, args: defaultArgsForKind(kind), kind }
    }
    const programFiles = env.ProgramFiles || 'C:\\Program Files'
    const systemRoot = env.SystemRoot || 'C:\\Windows'
    const candidates = [
      win32.join(programFiles, 'PowerShell', '7', 'pwsh.exe'),
      win32.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      env.COMSPEC || win32.join(systemRoot, 'System32', 'cmd.exe'),
    ]
    for (const candidate of candidates) {
      if (candidate && exists(candidate)) {
        const kind = classifyShell(candidate)
        return { shell: candidate, args: defaultArgsForKind(kind), kind }
      }
    }
    const fallback = env.COMSPEC || 'C:\\Windows\\System32\\cmd.exe'
    return { shell: fallback, args: [], kind: classifyShell(fallback) }
  }

  const fallbackShell = options.userShell ?? userInfo().shell ?? '/bin/sh'
  if (!isAbsolute(fallbackShell)) throw new Error(t('无法确定本机默认 Shell。'))
  const kind = classifyShell(fallbackShell)
  return { shell: fallbackShell, args: defaultArgsForKind(kind), kind }
}

function ensureZshIntegrationDir(): string | null {
  if (preparedZshDir && existsSync(join(preparedZshDir, '.zshrc'))) return preparedZshDir
  try {
    const dir = join(tmpdir(), `kona-zsh-${runtimeUid()}-${SHIM_VERSION}`)
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    writeFileSync(join(dir, '.zshenv'), ZSHENV_SCRIPT, { encoding: 'utf8', mode: 0o600 })
    writeFileSync(join(dir, '.zshrc'), ZSHRC_SCRIPT, { encoding: 'utf8', mode: 0o600 })
    preparedZshDir = dir
    return dir
  } catch {
    return null
  }
}

function ensureBashIntegrationFile(): string | null {
  if (preparedBashFile && existsSync(preparedBashFile)) return preparedBashFile
  try {
    const file = join(tmpdir(), `kona-bash-${runtimeUid()}-${BASH_SHIM_VERSION}.bashrc`)
    writeFileSync(file, BASHRC_SCRIPT, { encoding: 'utf8', mode: 0o600 })
    preparedBashFile = file
    return file
  } catch {
    return null
  }
}

function ensurePwshIntegrationFile(): string | null {
  if (preparedPwshFile && existsSync(preparedPwshFile)) return preparedPwshFile
  try {
    const file = join(tmpdir(), `kona-pwsh-${runtimeUid()}-${PWSH_SHIM_VERSION}.ps1`)
    writeFileSync(file, PWSH_INIT_SCRIPT, { encoding: 'utf8', mode: 0o600 })
    preparedPwshFile = file
    return file
  } catch {
    return null
  }
}

export function applyShellIntegration(
  resolved: ResolvedTerminalShell,
  env: Record<string, string>,
): { args: string[]; env: Record<string, string> } {
  if (resolved.kind === 'zsh') {
    const dir = ensureZshIntegrationDir()
    if (!dir) return { args: resolved.args, env }
    const next: Record<string, string> = {
      ...env,
      ZDOTDIR: dir,
      __KONA_ZDOTDIR: dir,
    }
    if (env.ZDOTDIR !== undefined) {
      next.__KONA_ORIG_ZDOTDIR = env.ZDOTDIR
    }
    return { args: resolved.args, env: next }
  }
  if (resolved.kind === 'bash') {
    const rcfile = ensureBashIntegrationFile()
    const bashEnv = process.platform === 'win32'
      ? { ...env, CHERE_INVOKING: '1', MSYSTEM: env.MSYSTEM ?? 'MINGW64' }
      : env
    if (!rcfile) return { args: resolved.args, env: bashEnv }
    return { args: ['--rcfile', rcfile, '-i'], env: bashEnv }
  }
  if (resolved.kind === 'pwsh') {
    const initFile = ensurePwshIntegrationFile()
    if (!initFile) return { args: resolved.args, env }
    return { args: ['-NoLogo', '-NoExit', '-ExecutionPolicy', 'Bypass', '-File', initFile], env }
  }
  return { args: resolved.args, env }
}

export function parseOsc7Cwd(payload: string, platform: NodeJS.Platform = process.platform): string | null {
  try {
    const url = new URL(payload.trim())
    if (url.protocol !== 'file:') return null
    let decoded = decodeURIComponent(url.pathname)
    if (!decoded) return null
    if (platform === 'win32') {
      if (/^\/[a-zA-Z]:\//.test(decoded)) {
        decoded = decoded.slice(1).replace(/\//g, '\\')
      } else if (/^\/[a-zA-Z]\/.+/.test(decoded)) {
        // Git Bash / MSYS style: /c/Users/dev -> C:\Users\dev
        decoded = `${decoded[1]!.toUpperCase()}:${decoded.slice(2).replace(/\//g, '\\')}`
      }
      return win32.isAbsolute(decoded) ? decoded : null
    }
    return isAbsolute(decoded) ? decoded : null
  } catch {
    return null
  }
}
