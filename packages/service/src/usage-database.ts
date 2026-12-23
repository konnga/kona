import { t } from '@kona/shared/i18n'
import { DatabaseSync } from 'node:sqlite'
import { lstat } from 'node:fs/promises'
import { setImmediate as yieldLoop } from 'node:timers/promises'
import type { UsageFile, UsageFact } from '@kona/shared/usage-dashboard'
import type { UsageRoot } from './usage-store'
import { count, tokens } from './session-usage'
import { usageHash } from './usage-parsers'

const text = (value: unknown) => typeof value === 'string' ? value : ''
const time = (value: unknown) => { const n = typeof value === 'number' ? value : Number(value) || Date.parse(text(value)); return Number.isFinite(n) && n > 0 ? n < 1e12 ? n * 1000 : n : 0 }
export async function readUsageDatabase(root: UsageRoot, signal: AbortSignal) {
  if (!root.database) return null
  let meta
  try { meta = await lstat(root.database) } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error }
  if (!meta.isFile() || meta.isSymbolicLink()) throw new Error(t('用量数据库不是普通文件'))
  const db = new DatabaseSync(root.database, { readOnly: true }), sessions = new Map<string, UsageFile>(), cwd = new Map<string, string>(), issues: string[] = []
  const add = (id: string, directory: string, fact: UsageFact) => {
    if (!id || !fact.at) return
    let file = sessions.get(id)
    if (!file) { file = { nativeId: id, cwd: directory, parentId: null, facts: [], issues: [] }; sessions.set(id, file) }
    file.facts.push(fact)
  }
  let processed = 0
  async function checkpoint() { if (++processed > 500000) throw new Error(t('用量数据库记录超过读取上限')); if (processed % 500 === 0) { await yieldLoop(); signal.throwIfAborted() } }
  try {
    db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=1000; BEGIN')
    const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row => String(row.name)))
    if (root.agent.startsWith('workbuddy')) {
      if (tables.has('sessions')) for (const row of db.prepare('SELECT id,cwd FROM sessions').iterate()) { await checkpoint(); cwd.set(text(row.id), text(row.cwd)) }
      if (tables.has('session_usage')) for (const row of db.prepare('SELECT session_id,used,updated_at FROM session_usage').iterate()) {
        await checkpoint()
        const total = count(row.used), id = text(row.session_id), at = time(row.updated_at)
        if (!total || !at) continue
        // This table has no input/output/model history. Never pretend the whole total is input.
        add(id, cwd.get(id) ?? '', { id: usageHash(['ledger', id]), nativeId: id, at, model: null, tokens: null, totalOnly: total, fallback: true, requests: null })
      }
    } else if (root.agent === 'codex' && tables.has('threads')) {
      const columns = new Set(db.prepare('PRAGMA table_info(threads)').all().map(row => String(row.name)))
      const fields = ['id', 'cwd', 'tokens_used', 'recency_at_ms', 'created_at_ms', 'model'].map(field => columns.has(field) ? field : `NULL AS ${field}`).join(',')
      for (const row of db.prepare(`SELECT ${fields} FROM threads`).iterate()) {
        await checkpoint()
        const id = text(row.id), total = count(row.tokens_used), at = time(row.recency_at_ms) || time(row.created_at_ms)
        if (total && at) add(id, text(row.cwd), { id: usageHash(['ledger', id]), nativeId: id, at, model: text(row.model) || null, tokens: null, totalOnly: total, fallback: true, requests: null })
      }
    } else if (root.agent === 'zcode') {
      if (tables.has('session')) for (const row of db.prepare('SELECT id,directory FROM session').iterate()) { await checkpoint(); cwd.set(text(row.id), text(row.directory)) }
      if (tables.has('model_usage')) {
        const query = `SELECT u.id,u.session_id,u.model_id,u.started_at,u.completed_at,u.input_tokens,u.output_tokens,u.reasoning_tokens,
          u.cache_creation_input_tokens,u.cache_read_input_tokens,u.computed_total_tokens,
          ${tables.has('message') ? "json_extract(m.data,'$.path.root')" : "''"} AS cwd
          FROM model_usage u ${tables.has('message') ? 'LEFT JOIN message m ON m.id=u.assistant_message_id' : ''}
          WHERE u.computed_total_tokens>0`
        for (const row of db.prepare(query).iterate()) {
          await checkpoint()
          const id = text(row.session_id), reasoning = count(row.reasoning_tokens) ?? 0, output = count(row.output_tokens)
          // ZCode model_usage output excludes the separately reported reasoning amount.
          const measured = tokens(row.input_tokens, output === null ? null : output + reasoning, row.cache_read_input_tokens ?? 0, row.cache_creation_input_tokens ?? 0)
          add(id, text(row.cwd) || cwd.get(id) || '', { id: usageHash([id, row.id]), nativeId: id, at: time(row.completed_at) || time(row.started_at), model: text(row.model_id) || null, tokens: measured, reasoning, requests: 1, singleRequest: true })
        }
      } else if (tables.has('message')) {
        const query = `SELECT id,session_id,json_extract(data,'$.providerID') AS provider,json_extract(data,'$.providerId') AS provider2,
          json_extract(data,'$.modelID') AS model,json_extract(data,'$.modelId') AS model2,json_extract(data,'$.tokens') AS tokens,
          json_extract(data,'$.time.completed') AS completed,json_extract(data,'$.time.created') AS created,
          json_extract(data,'$.path.root') AS cwd FROM message WHERE json_extract(data,'$.role')='assistant'`
        for (const row of db.prepare(query).iterate()) {
          await checkpoint()
          const provider = (text(row.provider) || text(row.provider2)).toLowerCase()
          if (!provider || /anthropic|openai|google/.test(provider)) continue
          let u: any; try { u = JSON.parse(text(row.tokens)) } catch { continue }
          const reasoning = count(u?.reasoning) ?? 0, output = count(u?.output)
          const measured = tokens(u?.input, output === null ? null : output + reasoning, u?.cache?.read ?? 0, u?.cache?.write ?? 0, true)
          const id = text(row.session_id)
          add(id, text(row.cwd) || cwd.get(id) || '', { id: usageHash([id, row.id]), nativeId: id, at: time(row.completed) || time(row.created), model: text(row.model) || text(row.model2) || null, tokens: measured, reasoning, requests: 1, singleRequest: true })
        }
      } else issues.push(t('未识别到用量表'))
    }
    db.exec('COMMIT')
    return { files: [...sessions].map(([id, file]) => ({ path: `database:${id}`, file })), cwd, issues, stamp: usageHash([meta.ino, meta.size, meta.mtimeMs, processed]) }
  } finally { db.close() }
}
