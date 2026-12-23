// Same immutable native-log/SQLite copies through independent Kona and reference parsers.
// No credentials are copied; temporary source bodies are removed after verification.
import { mkdtemp, mkdir, cp, rm, writeFile, readdir, stat } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { createReadStream, existsSync } from 'node:fs'
import { tmpdir, homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DatabaseSync, backup } from 'node:sqlite'
import assert from 'node:assert/strict'
import { Store } from '@kona/service/store'
import { UsageCollector, usageRoots } from '@kona/service/usage-collector'
import { aggregateDashboard } from '@kona/service/usage-dashboard'
const rawReference = process.env.KONA_USAGE_REFERENCE?.trim()
if (!rawReference) throw new Error('Set KONA_USAGE_REFERENCE to the local reference parser src directory.')
const reference = resolve(rawReference)
const workbuddy = await import(pathToFileURL(join(reference, 'parsers/workbuddy.ts')))
const zcode = await import(pathToFileURL(join(reference, 'parsers/zcode.ts')))
const antigravity = await import(pathToFileURL(join(reference, 'parsers/antigravity.ts')))
const pricing = await import(pathToFileURL(join(reference, 'pricing/matcher.ts')))
const codex = await import(pathToFileURL(join(reference, 'parsers/codex.ts')))
const tmp = await mkdtemp(join(tmpdir(), 'kona-usage-parity-')), store = new Store(join(tmp, 'kona')), collector = new UsageCollector(store.usage)
const now = Date.now(), since = new Date(now - 400 * 86400000).toISOString(), report = { date: new Date(now).toISOString(), evidence: 'same temporary copies of real native logs and SQLite read-only backups; independent reference parsers; no cloud model', passed: false, results: [] }
const previousGemini = process.env.GEMINI_HOME
const previousZcode = process.env.ZCODE_HOME, previousCodex = process.env.CODEX_HOME, previousUsageCodex = process.env.AI_USAGE_CODEX_HOME
const env = {}
const total = rows => rows.reduce((n, r) => n + r.total_tokens, 0)
try {
  for (const [agent, envKey, folder] of [['workbuddy', 'WORKBUDDY_CONFIG_DIR', '.workbuddy'], ['workbuddy-ai', 'WORKBUDDY_AI_CONFIG_DIR', '.workbuddy-ai'], ['zcode', 'ZCODE_HOME', '.zcode']]) {
    const source = join(homedir(), folder), target = join(tmp, agent); env[envKey] = target
    const sourceDb = join(source, agent === 'zcode' ? 'cli/db/db.sqlite' : 'workbuddy.db'), targetDb = join(target, agent === 'zcode' ? 'cli/db/db.sqlite' : 'workbuddy.db')
    await mkdir(agent === 'zcode' ? join(target, 'cli/db') : target, { recursive: true })
    if (!existsSync(sourceDb)) { report.results.push({ agent, state: 'missing' }); continue }
    const db = new DatabaseSync(sourceDb, { readOnly: true }); try { await backup(db, targetDb) } finally { db.close() }
    if (agent !== 'zcode' && existsSync(join(source, 'projects'))) await cp(join(source, 'projects'), join(target, 'projects'), { recursive: true, filter: (path) => !path.endsWith('.sqlite') })
    const roots = usageRoots(store.home, [], env).filter(root => root.agent === agent)
    await collector.refresh(roots, true)
    const files = store.usage.files(roots)
    // Use a wide native time floor so both parsers see the same complete retained histories.
    const result = aggregateDashboard({ days: 365, timeZone: 'UTC' }, files, [], [], [], now)
    let referenceResult
    const floor = `${result.from}T00:00:00Z`
    if (agent === 'zcode') { process.env.ZCODE_HOME = target; referenceResult = await zcode.parseZcodeIncremental({}, floor) }
    else referenceResult = await workbuddy.parseWorkbuddyIncremental({}, floor, { env: { WORKBUDDY_HOME: target }, defaultModel: 'unknown' })
    const expected = total(referenceResult.result.buckets), actual = result.totals.tokens
    const repeated = aggregateDashboard({ days: 365, timeZone: 'UTC' }, files, [], [], [], now)
    assert.equal(repeated.totals.tokens, actual)
    const row = { agent, files: files.length, konaTokens: actual, referenceTokens: expected, difference: actual - expected, unsplitTokens: result.totals.unsplitTokens, issues: store.usage.statuses(roots).flatMap(s => s.issues) }
    report.results.push(row)
    console.log(JSON.stringify(row))
  }
  const geminiTarget=join(tmp,'gemini');await mkdir(geminiTarget,{recursive:true})
  for(const variant of ['antigravity','antigravity-cli','antigravity-ide']){
    const source=join(homedir(),'.gemini',variant),target=join(geminiTarget,variant)
    if(!existsSync(join(source,'brain')))continue
    for(const id of await readdir(join(source,'brain'))){const path=join(source,'brain',id,'.system_generated/logs/transcript.jsonl');if(!existsSync(path))continue;const dest=join(target,'brain',id,'.system_generated/logs');await mkdir(dest,{recursive:true});await cp(path,join(dest,'transcript.jsonl'))}
    // Only the selected model is retained; do not copy credentials from settings.
    try{const settings=JSON.parse(await (await import('node:fs/promises')).readFile(join(source,'settings.json'),'utf8'));await writeFile(join(target,'settings.json'),JSON.stringify({model:settings.model}))}catch{}
  }
  process.env.GEMINI_HOME=geminiTarget
  const agyRoots=usageRoots(store.home,[],{GEMINI_HOME:geminiTarget}).filter(r=>r.agent==='antigravity')
  await collector.refresh(agyRoots,true)
  const agy=aggregateDashboard({days:365,timeZone:'UTC'},store.usage.files(agyRoots),[],[],[],now)
  const agyReference=await antigravity.parseAntigravityIncremental({},`${agy.from}T00:00:00Z`)
  const agyRow={agent:'antigravity',konaTokens:agy.totals.tokens,referenceTokens:total(agyReference.result.buckets),difference:agy.totals.tokens-total(agyReference.result.buckets),estimatedTokens:agy.totals.estimatedTokens}
  report.results.push(agyRow);console.log(JSON.stringify(agyRow))
  // Codex representative stable rollouts, including one large file if available.
  const candidates = []
  async function walk(path) { for (const entry of await readdir(path, { withFileTypes: true })) { const file = join(path, entry.name); if (entry.isDirectory()) await walk(file); else if (entry.isFile() && entry.name.endsWith('.jsonl')) { const meta = await stat(file); candidates.push({ file, size: meta.size, mtime: meta.mtimeMs }) } } }
  const original = process.env.CODEX_HOME || join(homedir(), '.codex')
  if (existsSync(join(original, 'sessions'))) {
    await walk(join(original, 'sessions')); candidates.sort((a,b)=>b.size-a.size)
    const target = join(tmp, 'codex'), selected = [...candidates.filter(f=>f.size>64*1024*1024).slice(0,1),...candidates.filter(f=>f.size<32*1024*1024).slice(0,3)]
    await mkdir(join(target,'sessions'),{recursive:true})
    for (const [i,f] of selected.entries()) await cp(f.file,join(target,'sessions',`${i}.jsonl`))
    const repeatedChanges=[]
    for(let i=0;i<selected.length;i++){let previous=null,model='',prevModel='';for await(const line of createInterface({input:createReadStream(join(target,'sessions',`${i}.jsonl`))})){let v;try{v=JSON.parse(line)}catch{continue}if(v.type==='turn_context')model=v.payload?.model??model;const info=v.payload?.type==='token_count'?v.payload.info:null;if(!info?.total_token_usage)continue;const t=info.total_token_usage,l=info.last_token_usage;if(previous && t.input_tokens===previous.input_tokens&&t.output_tokens===previous.output_tokens&&t.cached_input_tokens===previous.cached_input_tokens&&t.cache_write_input_tokens===previous.cache_write_input_tokens&&(t.reasoning_output_tokens!==previous.reasoning_output_tokens||model!==prevModel))repeatedChanges.push({file:i,modelChanged:model!==prevModel,reasoningChanged:t.reasoning_output_tokens!==previous.reasoning_output_tokens,last:l?.total_tokens});previous=t;prevModel=model}}

    process.env.CODEX_HOME=target;process.env.AI_USAGE_CODEX_HOME=target
    const roots=usageRoots(store.home,[],{CODEX_HOME:target}).filter(r=>r.agent==='codex')
    for(let i=0;i<30;i++){await collector.refresh(roots,true);if(store.usage.files(roots).every(f=>f.cursor?.complete))break}
    const files=store.usage.files(roots), result=aggregateDashboard({days:365,timeZone:'UTC'},files,[],[],[],now)
    const referenceResult=await codex.parseCodexIncremental({},`${result.from}T00:00:00Z`)
    const row={agent:'codex',files:files.length,sourceBytes:selected.reduce((n,f)=>n+f.size,0),complete:files.every(f=>f.cursor?.complete),konaTokens:result.totals.tokens,referenceTokens:total(referenceResult.result.buckets),difference:result.totals.tokens-total(referenceResult.result.buckets),notices:result.notices}
    const explained = repeatedChanges.find(x => x.modelChanged && !x.reasoningChanged && x.last === -row.difference)?.last ?? 0
    if(row.difference===-explained&&explained){row.expectedDifference=-explained;row.reason='reference counts a repeated cumulative snapshot again after a model-only change; Kona retains token-level deduplication'}
    report.results.push(row);console.log(JSON.stringify(row))
  }
  report.passed=report.results.every(r=>r.difference===(r.expectedDifference??0) && (r.complete??true))
} finally {
  if(previousGemini===undefined)delete process.env.GEMINI_HOME;else process.env.GEMINI_HOME=previousGemini
  if(previousZcode===undefined)delete process.env.ZCODE_HOME;else process.env.ZCODE_HOME=previousZcode
  if(previousCodex===undefined)delete process.env.CODEX_HOME;else process.env.CODEX_HOME=previousCodex
  if(previousUsageCodex===undefined)delete process.env.AI_USAGE_CODEX_HOME;else process.env.AI_USAGE_CODEX_HOME=previousUsageCodex
  await collector.close();store.close();await rm(tmp,{recursive:true,force:true});await writeFile('.verification/usage-parity-native.json',JSON.stringify(report,null,2));console.log(JSON.stringify({passed:report.passed}))
}
