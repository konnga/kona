// Single dispatcher for the package.json `verify:*` scripts: `pnpm verify --list`
// groups them by prefix, `pnpm verify <name> [-- <args>…]` runs one and mirrors its exit code.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const PREFIX = 'verify:'
const INDENT = '  '
const root = fileURLToPath(new URL('..', import.meta.url))
const scripts = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts
const names = Object.keys(scripts).filter(key => key.startsWith(PREFIX)).map(key => key.slice(PREFIX.length)).sort()
const usage = `Usage:
  pnpm verify --list                  List every verify:* script, grouped by prefix
  pnpm verify <name> [-- <args>...]    Run verify:<name>; accepts the short name or verify:name,
                                      passes arguments through and mirrors the exit code`

function list() {
  const groups = new Map()
  for (const name of names) {
    const prefix = name.includes('-') ? name.slice(0, name.indexOf('-')) : 'general'
    groups.set(prefix, [...(groups.get(prefix) ?? []), name])
  }
  console.log(`verify:* scripts (${names.length})\n`)
  const ordered = [...groups.keys()].sort((a, b) => Number(a === 'general') - Number(b === 'general') || a.localeCompare(b))
  for (const prefix of ordered) {
    const members = groups.get(prefix)
    console.log(`${prefix} (${members.length})`)
    // One name per line when piped; fill the terminal width when attached to one.
    const width = Math.max(...members.map(member => member.length)) + 2
    const columns = process.stdout.isTTY ? Math.max(1, Math.floor(((process.stdout.columns ?? 120) - INDENT.length) / width)) : 1
    for (let index = 0; index < members.length; index += columns) {
      console.log((INDENT + members.slice(index, index + columns).map(member => member.padEnd(width)).join('')).trimEnd())
    }
    console.log()
  }
}

const rawArgs = process.argv.slice(2)
// pnpm forwards `--` literally; strip a leading separator before the script name or flag.
if (rawArgs[0] === '--') rawArgs.shift()
const input = rawArgs[0]
if (input === '--list') { list(); process.exit(0) }
if (input === '--help' || input === '-h') { console.log(usage); process.exit(0) }
if (!input) { console.error(usage); process.exit(1) }

const name = input.replace(/^verify:/, '')
if (!name || !names.includes(name)) {
  const near = name ? names.filter(candidate => candidate.includes(name)) : []
  console.error(`Unknown verify script: ${input}`)
  if (near.length) console.error(`Did you mean:\n${near.map(candidate => INDENT + candidate).join('\n')}`)
  else console.error('Run `pnpm verify --list` to see every verify:* script.')
  process.exit(1)
}

const args = rawArgs.slice(1)
// pnpm forwards the `--` separator literally; it only separates options meant for the script.
if (args[0] === '--') args.shift()
const quote = value => process.platform === 'win32' ? `"${value.replaceAll('"', '\\"')}"` : `'${value.replaceAll("'", "'\"'\"'")}'`
const pathKey = Object.keys(process.env).find(key => key.toLowerCase() === 'path') ?? 'PATH'
const pathValue = [join(root, 'node_modules', '.bin'), process.env[pathKey]].filter(Boolean).join(delimiter)
const result = spawnSync([scripts[PREFIX + name], ...args.map(quote)].join(' '), { cwd: root, stdio: 'inherit', shell: true, env: { ...process.env, [pathKey]: pathValue } })
if (result.error) { console.error(result.error.message); process.exit(1) }
if (result.signal) process.kill(process.pid, result.signal)
process.exit(result.status ?? 1)
