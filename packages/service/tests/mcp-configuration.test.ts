import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { Store } from '@kona/service/store'
import { Manager } from '@kona/service/manager'
import { prepareMcpToggleText } from '@kona/service/mcp-toggle'
const original = '# keep comment\nmodel = "unchanged"\n[mcp_servers.demo]\ncommand = "never-run"\nargs = ["SECRET_ARG"]\nenabled = false # keep this\n[mcp_servers.demo.env]\nTOKEN = "SECRET_TOKEN"\n[mcp_servers.other]\nurl = "https://example.invalid/?key=SECRET_URL"\n'
async function fixture() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-mcp-config-'))), cwd = join(home, 'repo'), data = join(home, 'data'), config = join(cwd, '.codex/config.toml'); mkdirSync(join(cwd, '.codex'), { recursive: true }); writeFileSync(config, original, { mode: 0o640 })
  const git = (args: string[]) => execFileSync('git', ['-c','core.hooksPath=/dev/null','-c','user.name=Kona','-c','user.email=test@example.invalid','-c','commit.gpgsign=false',...args],{cwd,encoding:'utf8',stdio:'pipe'}).trim()
  git(['init','-qb','main']); git(['add','.']); git(['commit','-qm','base'])
  let store = new Store(data), manager = new Manager(store, () => {}); const project = store.addProject(cwd), session = store.createSession(project.id, 'codex', '', undefined, 'native')
  const prepare = async (enabled = true, sessionId = session.id) => { const report = await manager.inspectAgentCapabilities(sessionId), entry = report.mcp.find(item => item.path === config && item.name === 'demo')!; return manager.prepareMcpToggle(sessionId, randomUUID(), report.revision, entry.id, enabled) }
  return { home, cwd, data, config, project, session, git, prepare, get manager(){return manager}, get store(){return store}, restart: async()=>{await manager.close();store=new Store(data);manager=new Manager(store,()=>{})}, clean:async()=>{await manager.close();rmSync(home,{recursive:true,force:true})} }
}
const digest = (value: string) => createHash('sha256').update(value).digest('hex')
test('shared TOML patch changes only enabled, preserves comments/secrets/unknown settings and rejects ambiguous or unexpected changes', () => {
  for (const raw of [original, original.replaceAll('\n','\r\n'), 'mcp_servers = { demo = { command="never", enabled=false } }\n']) {
    const result = prepareMcpToggleText(raw, '/config', digest('/config\0mcp_servers\0demo'), true)
    assert.equal(result.before, false); assert.equal(result.after, true); assert.match(result.afterText, /enabled\s*=\s*true/)
    if(raw.includes('# keep comment')) {assert(result.afterText.includes('# keep comment')); assert(result.afterText.includes('# keep this')); assert(result.afterText.includes('SECRET_TOKEN'))}
  }
  for(const raw of [original.replace('enabled = false','enabled = "false"'), original.replace('enabled = false','disabled = true'), '[mcp_servers.demo]\ncommand = [invalid']) assert.throws(()=>prepareMcpToggleText(raw,'/config',digest('/config\0mcp_servers\0demo'),true))
})
test('preview is read-only and redacted; explicit apply and persistent restore preserve exact bytes, modes, index and native metadata', async () => {
  const f=await fixture()
  try {
    const index=readFileSync(join(f.cwd,'.git/index')), head=f.git(['rev-parse','HEAD']); f.store.nativeId(f.session.id,'native-retained')
    const plan=await f.prepare(); for(const secret of ['SECRET_TOKEN','SECRET_ARG','SECRET_URL','never-run']) assert(!JSON.stringify(plan).includes(secret))
    assert.equal(readFileSync(f.config,'utf8'),original); assert(!existsSync(join(f.data,'mcp-recovery')))
    const result=await f.manager.applyMcpConfiguration(f.session.id,plan.id); assert.equal(result.status,'applied'); assert(readFileSync(f.config,'utf8').includes('enabled = true')); assert.equal(readFileSync(result.recoveryPath,'utf8'),original); assert.equal(statSync(result.recoveryPath).mode&0o777,0o600); assert.equal(statSync(f.config).mode&0o777,0o640)
    assert.deepEqual(readFileSync(join(f.cwd,'.git/index')),index); assert.equal(f.git(['rev-parse','HEAD']),head); assert.equal(f.store.session(f.session.id).nativeId,'native-retained'); assert.equal(f.manager.detail(f.session.id).items.length,0)
    await assert.rejects(async()=>f.manager.applyMcpConfiguration(f.session.id,plan.id)); await f.restart()
    const history=await f.manager.mcpConfigurationRecoveries(f.session.id); assert.equal(history[0]?.id,result.recoveryId); assert.equal(history[0]?.status,'applied')
    const restore=await f.manager.prepareMcpRestore(f.session.id,randomUUID(),result.recoveryId); assert.equal(restore.action,'restore'); const restored=await f.manager.applyMcpConfiguration(f.session.id,restore.id); assert.equal(restored.status,'restored'); assert.equal(readFileSync(f.config,'utf8'),original); assert.deepEqual(readFileSync(join(f.cwd,'.git/index')),index)
  }finally{await f.clean()}
})
test('cancel, foreign sessions, stale scans, byte-identical replacement and changed restore target never overwrite edits',async()=>{
 const f=await fixture();try{
  const plan=await f.prepare(); f.manager.discardMcpConfiguration(f.session.id,plan.id);await assert.rejects(async()=>f.manager.applyMcpConfiguration(f.session.id,plan.id));assert.equal(readFileSync(f.config,'utf8'),original)
  const next=await f.prepare(), other=f.store.createSession(f.project.id,'codex');await assert.rejects(async()=>f.manager.applyMcpConfiguration(other.id,next.id));renameSync(f.config,f.config+'.old');writeFileSync(f.config,original,{mode:0o640});await assert.rejects(async()=>f.manager.applyMcpConfiguration(f.session.id,next.id));assert.equal(readFileSync(f.config,'utf8'),original)
  const report=await f.manager.inspectAgentCapabilities(f.session.id), item=report.mcp.find(x=>x.path===f.config&&x.name==='demo')!;writeFileSync(f.config,original+'# external');await assert.rejects(()=>f.manager.prepareMcpToggle(f.session.id,randomUUID(),report.revision,item.id,true));assert(!existsSync(join(f.data,'mcp-recovery')))
  writeFileSync(f.config,original);const applied=await f.manager.applyMcpConfiguration(f.session.id,(await f.prepare()).id);writeFileSync(f.config,readFileSync(f.config,'utf8')+'# retain me');await assert.rejects(()=>f.manager.prepareMcpRestore(f.session.id,randomUUID(),applied.recoveryId));assert(readFileSync(f.config,'utf8').endsWith('# retain me'))
 }finally{await f.clean()}
})
test('symlink ancestors, linked/read-only files, invalid config and unsafe recovery paths are never written',async()=>{
 const f=await fixture();try{
  const outside=join(f.home,'outside.toml');writeFileSync(outside,original);unlinkSync(f.config);symlinkSync(outside,f.config);await assert.rejects(f.prepare);assert.equal(readFileSync(outside,'utf8'),original)
  unlinkSync(f.config);linkSync(outside,f.config);await assert.rejects(f.prepare);unlinkSync(f.config);writeFileSync(f.config,original);chmodSync(f.config,0o400);await assert.rejects(f.prepare);chmodSync(f.config,0o640)
  const plan=await f.prepare();mkdirSync(join(f.home,'backups'));symlinkSync(join(f.home,'backups'),join(f.data,'mcp-recovery'));await assert.rejects(async()=>f.manager.applyMcpConfiguration(f.session.id,plan.id));assert.equal(readFileSync(f.config,'utf8'),original)
 }finally{await f.clean()}
})
test('configuration writes respect Agent/terminal/accepted task barriers and invalidate reviewed task only after applying',async()=>{
 const f=await fixture();try{
  const cli=join(f.home,'claude');copyFileSync(new URL('../../../tests/fixtures/claude-agent.mjs', import.meta.url),cli);chmodSync(cli,0o755);await f.manager.configureAgent('claude',cli)
  const task=await f.manager.createTask({projectId:f.project.id,title:'review',goal:'verify',plan:'',agentId:'claude',model:'',historyMode:'local'})
  const run=f.store.startRun(task.currentSessionId,'fixture');f.store.endRun(run,'completed');f.store.state(task.currentSessionId,'idle');let current=await f.manager.transitionTask(task.id,f.store.tasks.get(task.id).revision,'review')
  const plan=await f.prepare();await f.manager.transitionTask(task.id,current.revision,'accept');await assert.rejects(async()=>f.manager.applyMcpConfiguration(f.session.id,plan.id),/已接受/);assert.equal(readFileSync(f.config,'utf8'),original)
  await f.manager.transitionTask(task.id,f.store.tasks.get(task.id).revision,'reopen');f.manager.send(task.currentSessionId,'wait for permission');const end=Date.now()+10000;while(f.store.session(task.currentSessionId).state!=='awaiting'){if(Date.now()>end)throw new Error('fixture timeout');await new Promise(r=>setTimeout(r,25))}
  const pending=await f.prepare();await assert.rejects(async()=>f.manager.applyMcpConfiguration(f.session.id,pending.id),/运行/);await f.manager.stop(task.currentSessionId)
  while(!['idle','error'].includes(f.store.session(task.currentSessionId).state))await new Promise(r=>setTimeout(r,25))
  const terminal=await f.manager.openTerminal(f.session.id,randomUUID(),80,24), blocked=await f.prepare();await assert.rejects(async()=>f.manager.applyMcpConfiguration(f.session.id,blocked.id),/终端/);await f.manager.closeTerminal(f.session.id,terminal.id)
  const completed=f.store.startRun(task.currentSessionId,'completed fixture');f.store.endRun(completed,'completed');f.store.state(task.currentSessionId,'idle');await f.manager.transitionTask(task.id,f.store.tasks.get(task.id).revision,'review');const changed=await f.prepare();assert.equal((await f.manager.applyMcpConfiguration(f.session.id,changed.id)).status,'applied');assert.equal(f.store.tasks.get(task.id).status,'in_progress')
 }finally{await f.clean()}
})

test('expiry and cancellation before prepare completes invalidate plans; altered backup and recovery metadata cannot replace config',async()=>{
 const f=await fixture();try{
  const report=await f.manager.inspectAgentCapabilities(f.session.id),entry=report.mcp.find(x=>x.path===f.config&&x.name==='demo')!,request=randomUUID()
  const pending=f.manager.prepareMcpToggle(f.session.id,request,report.revision,entry.id,true);f.manager.discardMcpConfiguration(f.session.id,request);await assert.rejects(pending);assert.equal(readFileSync(f.config,'utf8'),original)
  const plan=await f.prepare(),now=Date.now;try{Date.now=()=>now()+180000;await assert.rejects(async()=>f.manager.applyMcpConfiguration(f.session.id,plan.id))}finally{Date.now=now}
  const result=await f.manager.applyMcpConfiguration(f.session.id,(await f.prepare()).id),after=readFileSync(f.config,'utf8');writeFileSync(result.recoveryPath,original+'# altered backup');await assert.rejects(()=>f.manager.prepareMcpRestore(f.session.id,randomUUID(),result.recoveryId));assert.equal(readFileSync(f.config,'utf8'),after)
  writeFileSync(result.recoveryPath,original);const receiptPath=join(f.data,'mcp-recovery',result.recoveryId+'.json'),receipt=JSON.parse(readFileSync(receiptPath,'utf8'));receipt.beforeHash=digest(original+'\nmodel_provider="untrusted"\n');writeFileSync(result.recoveryPath,original+'\nmodel_provider="untrusted"\n');writeFileSync(receiptPath,JSON.stringify(receipt));await assert.rejects(()=>f.manager.prepareMcpRestore(f.session.id,randomUUID(),result.recoveryId));assert.equal(readFileSync(f.config,'utf8'),after)
 }finally{await f.clean()}
})
test('restoring an originally implicit enabled value removes the inserted field and only current project scope can be changed',async()=>{
 const f=await fixture();try{
  const implicit=original.replace('enabled = false # keep this\n','');writeFileSync(f.config,implicit)
  const plan=await f.prepare(false);assert.equal(plan.before,null);const result=await f.manager.applyMcpConfiguration(f.session.id,plan.id);assert.equal(result.status,'applied')
  const restored=await f.manager.prepareMcpRestore(f.session.id,randomUUID(),result.recoveryId);await f.manager.applyMcpConfiguration(f.session.id,restored.id);assert.equal(readFileSync(f.config,'utf8'),implicit)
  const nested=join(f.cwd,'nested');mkdirSync(nested);const session=f.store.createSession(f.project.id,'codex','',{cwd:nested,baseCommit:null,worktree:false});const scan=await f.manager.inspectAgentCapabilities(session.id),parent=scan.mcp.find(x=>x.path===f.config&&x.name==='demo')!;assert.equal(parent.toggleSupported,false);await assert.rejects(()=>f.manager.prepareMcpToggle(session.id,randomUUID(),scan.revision,parent.id,false))
  const other=f.store.createSession(f.project.id,'claude');await assert.rejects(()=>f.manager.prepareMcpRestore(other.id,randomUUID(),result.recoveryId));assert.equal(readFileSync(f.config,'utf8'),implicit)
 }finally{await f.clean()}
})


test('successful config change restarts an idle Codex process on next send while keeping native session and approvals',async()=>{
 const f=await fixture();try{
  const cli=join(f.home,'codex');copyFileSync(new URL('../../../tests/fixtures/codex-runtime-agent.mjs', import.meta.url),cli);copyFileSync(new URL('../../../tests/fixtures/mcp-form-schema.mjs', import.meta.url),join(f.home,'mcp-form-schema.mjs'));chmodSync(cli,0o755);await f.manager.configureAgent('codex',cli)
  const until=async(check:()=>boolean)=>{const end=Date.now()+10000;while(!check()){if(Date.now()>end)throw new Error('fixture timeout');await new Promise(r=>setTimeout(r,25))}}
  f.manager.send(f.session.id,'first');await until(()=>f.store.session(f.session.id).state==='idle');const native=f.store.session(f.session.id).nativeId;assert(native)
  const calls=()=>readFileSync(join(f.cwd,'.codex-runtime-calls.jsonl'),'utf8').trim().split('\n').map(x=>JSON.parse(x)).filter(frame=>frame.method!=='initialize'||frame.params?.clientInfo?.name!=='kona-history')
  assert.equal(calls().filter(x=>x.method==='initialize').length,1)
  await f.manager.applyMcpConfiguration(f.session.id,(await f.prepare()).id);assert.equal(calls().filter(x=>x.method==='initialize').length,1)
  f.manager.send(f.session.id,'second');await until(()=>f.store.session(f.session.id).state==='idle');assert.equal(calls().filter(x=>x.method==='initialize').length,2);assert(calls().some(x=>x.method==='thread/resume'&&x.params.threadId===native));assert.equal(f.store.session(f.session.id).nativeId,native)
 }finally{await f.clean()}
})
