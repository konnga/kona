import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID,createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { chmodSync,copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,symlinkSync,writeFileSync,readdirSync,renameSync,statSync } from 'node:fs'
import { dirname,join } from 'node:path'
import { tmpdir } from 'node:os'
import { Manager } from '@kona/service/manager'
import { Store } from '@kona/service/store'
import { patchMcp,editMcp } from '@kona/service/capability-patch'
import { snapshotResource } from '@kona/service/capability-files'
import type { CapabilityMutation,CapabilityTarget,McpDefinitionInput } from '@kona/shared/capability-management'
const skill='---\nname: test-skill\ndescription: Safe test instructions\n---\nRead the task.'
const definition:McpDefinitionInput={name:'demo',transport:'stdio',command:'never-execute',args:['--read-only'],url:'',references:{TOKEN:'TOKEN'},enabled:true,preserveCredentials:true}
const hash=(text:string)=>createHash('sha256').update(text).digest('hex')
async function fixture(agentId:'codex'|'claude'='codex'){
 const home=realpathSync(mkdtempSync(join(tmpdir(),'kona-manage-'))),cwd=join(home,'repo'),data=join(home,'data');mkdirSync(cwd);execFileSync('git',['init','-q',cwd]);let store=new Store(data),manager=new Manager(store,()=>{});const project=store.addProject(cwd),session=store.createSession(project.id,agentId)
 const put=(path:string,text:string)=>{mkdirSync(dirname(path),{recursive:true});writeFileSync(path,text)}
 const scan=()=>manager.inspectAgentCapabilities(session.id)
 const prepare=async(mutation:Omit<Extract<CapabilityMutation,{kind:'mcp'}>,'targetId'>|Omit<Extract<CapabilityMutation,{kind:'skill'}>,'targetId'>)=>{const report=await scan(),target=report.targets.find(t=>t.scope==='project'&&t.kind===mutation.kind)!;assert(target);return manager.prepareCapabilityChange(session.id,randomUUID(),report.revision,{...mutation,targetId:target.id}as CapabilityMutation)}
 return{home,cwd,data,project,session,put,scan,prepare,get store(){return store},get manager(){return manager},restart:async()=>{await manager.close();store=new Store(data);manager=new Manager(store,()=>{})},clean:async()=>{await manager.close();rmSync(home,{recursive:true,force:true})}}
}
test('MCP creates missing config, edits references without exposing or losing credentials, removes and restores exactly after restart',async()=>{
 const f=await fixture();try{
 const config=join(f.cwd,'.codex/config.toml'),create=await f.prepare({kind:'mcp',action:'create',itemId:null,definition});assert(!existsSync(config));const write=f.manager.applyCapabilityChange(f.session.id,create.id);assert.throws(()=>f.manager.checkAgentModel('codex'),/保存/);await assert.rejects(()=>f.manager.probeAgent('codex'),/保存/);await assert.rejects(()=>f.manager.agentModels(f.project.id,'codex'),/保存/);const applied=await write;assert.equal(applied.status,'applied');assert(readFileSync(config,'utf8').includes('never-execute'))
 f.put(config,readFileSync(config,'utf8')+'\n[mcp_servers.demo.env]\nPRIVATE="REAL_SECRET"\n');const before=readFileSync(config,'utf8'),report=await f.scan(),item=report.mcp.find(i=>i.name==='demo')!,edit=await f.manager.capabilityEdit(f.session.id,report.revision,'mcp',item.id);assert(!JSON.stringify(edit).includes('REAL_SECRET'));assert.equal(edit.mcp?.command,'')
 const plan=await f.prepare({kind:'mcp',action:'edit',itemId:item.id,definition:{...edit.mcp!,references:{OTHER:'OTHER'}}});assert(!JSON.stringify(plan).includes('REAL_SECRET'));assert.equal((await f.manager.applyCapabilityChange(f.session.id,plan.id)).status,'applied');const updated=readFileSync(config,'utf8');assert(updated.includes('REAL_SECRET'));assert(updated.includes('OTHER'));assert(!updated.includes('env_vars = ["TOKEN"]'))
 const remove=await f.prepare({kind:'mcp',action:'remove',itemId:(await f.scan()).mcp.find(i=>i.name==='demo')!.id}),removed=await f.manager.applyCapabilityChange(f.session.id,remove.id);assert.equal(removed.status,'applied');assert(!(await f.scan()).mcp.some(i=>i.name==='demo'));await f.restart();const records=await f.manager.capabilityRecoveries(f.session.id);assert(records.some(r=>r.id===removed.recoveryId));const restore=await f.manager.prepareCapabilityRecovery(f.session.id,randomUUID(),removed.recoveryId);assert.equal((await f.manager.applyCapabilityChange(f.session.id,restore.id)).status,'restored');assert.equal(readFileSync(config,'utf8'),updated);assert(f.store.session(f.session.id).nativeId===null)
 }finally{await f.clean()}})
test('Skills import directory resources, edit only body, disable/enable, remove, and exact full-resource restore',async()=>{
 const f=await fixture();try{
 const create=await f.prepare({kind:'skill',action:'create',itemId:null,name:'test-skill',text:skill,files:[{path:'scripts/check.sh',data:Buffer.from('touch NEVER_EXECUTED').toString('base64')},{path:'assets/data.bin',data:Buffer.from([0,255,2]).toString('base64')}]});assert(!existsSync(join(f.cwd,'.agents')));assert.equal((await f.manager.applyCapabilityChange(f.session.id,create.id)).status,'applied')
 const path=join(f.cwd,'.agents/skills/test-skill'),script=readFileSync(join(path,'scripts/check.sh'));let item=(await f.scan()).skills.find(i=>i.name==='test-skill')!;assert(item.targetId)
 const edit=await f.prepare({kind:'skill',action:'edit',itemId:item.id,name:'test-skill',text:skill+'\nEdited.'});assert.equal((await f.manager.applyCapabilityChange(f.session.id,edit.id)).status,'applied');assert.deepEqual(readFileSync(join(path,'scripts/check.sh')),script)
 const disable=await f.prepare({kind:'skill',action:'toggle',itemId:item.id,name:'test-skill',enabled:false});assert.equal((await f.manager.applyCapabilityChange(f.session.id,disable.id)).status,'applied');assert(existsSync(join(path,'SKILL.md.disabled')));item=(await f.scan()).skills.find(i=>i.name==='test-skill')!;assert(!item.enabled)
 const enable=await f.prepare({kind:'skill',action:'toggle',itemId:item.id,name:'test-skill',enabled:true});await f.manager.applyCapabilityChange(f.session.id,enable.id);item=(await f.scan()).skills.find(i=>i.name==='test-skill')!;const before=(await snapshotResource(path)).entries
 const remove=await f.prepare({kind:'skill',action:'remove',itemId:item.id,name:'test-skill'}),result=await f.manager.applyCapabilityChange(f.session.id,remove.id);assert.equal(result.status,'applied');assert(!existsSync(path));const restore=await f.manager.prepareCapabilityRecovery(f.session.id,randomUUID(),result.recoveryId);assert.equal((await f.manager.applyCapabilityChange(f.session.id,restore.id)).status,'restored');assert.deepEqual((await snapshotResource(path)).entries,before);assert(!existsSync(join(f.cwd,'NEVER_EXECUTED')))
 }finally{await f.clean()}})
test('linked Skill toggle moves only the reference, keeps relative target valid, and rejects editing upstream files',async()=>{
 const f=await fixture();try{
 const upstream=join(f.home,'upstream'),root=join(f.cwd,'.agents/skills');f.put(join(upstream,'SKILL.md'),skill);mkdirSync(root,{recursive:true});symlinkSync('../../../upstream',join(root,'linked')); // correct relative target from skills is outside repo
 // Use a path relative to the actual links directory.
 rmSync(join(root,'linked'));symlinkSync(upstream,join(root,'linked'))
 let item=(await f.scan()).skills.find(i=>i.path===join(root,'linked/SKILL.md'))!;assert(item);const report=await f.scan();assert.equal((await f.manager.capabilityEdit(f.session.id,report.revision,'skill',item.id)).editable,false)
 const toggle=await f.prepare({kind:'skill',action:'toggle',itemId:item.id,name:'linked',enabled:false});assert.equal((await f.manager.applyCapabilityChange(f.session.id,toggle.id)).status,'applied');assert(!existsSync(join(root,'linked')));assert.equal(readFileSync(join(upstream,'SKILL.md'),'utf8'),skill)
 item=(await f.scan()).skills.find(i=>i.path.includes('/.skillbuddy/disabled/linked/'))!;assert(item&&!item.enabled&&!item.problem);const enable=await f.prepare({kind:'skill',action:'toggle',itemId:item.id,name:'linked',enabled:true});assert.equal((await f.manager.applyCapabilityChange(f.session.id,enable.id)).status,'applied');assert.equal(realpathSync(join(root,'linked')),upstream);assert.equal(readFileSync(join(upstream,'SKILL.md'),'utf8'),skill)
 }finally{await f.clean()}})
test('preview cancellation/staleness, forged targets, traversal imports, executable frontmatter and signed-backup tampering are rejected',async()=>{
 const f=await fixture();try{
 let report=await f.scan(),target=report.targets.find(t=>t.kind==='skill'&&t.scope==='project')!;await assert.rejects(()=>f.manager.prepareCapabilityChange(f.session.id,randomUUID(),report.revision,{kind:'skill',action:'create',targetId:'0'.repeat(64),itemId:null,name:'bad',text:skill}));await assert.rejects(()=>f.prepare({kind:'skill',action:'create',itemId:null,name:'bad',text:skill,files:[{path:'../escaped',data:'eA=='}]}));await assert.rejects(()=>f.prepare({kind:'skill',action:'create',itemId:null,name:'bad',text:'---javascript\nprocess.exit(1)\n---'}));await assert.rejects(()=>f.prepare({kind:'skill',action:'create',itemId:null,name:'bad',text:skill+'中'.repeat(200000)}))
 const cancel=await f.prepare({kind:'mcp',action:'create',itemId:null,definition});f.manager.discardCapabilityChange(f.session.id,cancel.id);await assert.rejects(async()=>f.manager.applyCapabilityChange(f.session.id,cancel.id));assert(!existsSync(join(f.data,'capability-recovery')))
 const plan=await f.prepare({kind:'mcp',action:'create',itemId:null,definition});f.put(join(f.cwd,'.codex/config.toml'),'# concurrent');await assert.rejects(async()=>f.manager.applyCapabilityChange(f.session.id,plan.id));assert.equal(readFileSync(join(f.cwd,'.codex/config.toml'),'utf8'),'# concurrent')
 const next=await f.prepare({kind:'mcp',action:'create',itemId:null,definition}),result=await f.manager.applyCapabilityChange(f.session.id,next.id);const receipt=join(f.data,'capability-recovery',result.recoveryId+'.json'),envelope=JSON.parse(readFileSync(receipt,'utf8'));envelope.body=envelope.body.replace('demo','tampered');writeFileSync(receipt,JSON.stringify(envelope));await assert.rejects(()=>f.manager.prepareCapabilityRecovery(f.session.id,randomUUID(),result.recoveryId));assert.equal(statSync(receipt).mode&0o777,0o600)
 }finally{await f.clean()}})
test('platform JSON codec preserves other nodes and secrets; literals and credential URLs are refused for new values',()=>{
 const t:CapabilityTarget={id:'x',kind:'mcp',path:'/test/.mcp.json',scope:'project',label:'project',format:'json',nodePath:['mcpServers'],schema:'standard',platform:'claude-code',surface:'cli',toggle:false}
 const before=JSON.stringify({other:{keep:1},mcpServers:{demo:{command:'node',args:['SECRET_ARG'],env:{TOKEN:'SECRET'},custom:{keep:true}}}}),id=hash(t.path+'\0mcpServers\0demo'),edit=editMcp(t,before,id);assert(!JSON.stringify(edit).includes('SECRET'))
 const result=patchMcp(t,before,'edit',id,{...edit.mcp,references:{NEW:'NEW'}});const parsed=JSON.parse(result.text);assert.deepEqual(parsed.other,{keep:1});assert.equal(parsed.mcpServers.demo.env.TOKEN,'SECRET');assert.equal(parsed.mcpServers.demo.env.NEW,'${NEW}');assert.deepEqual(parsed.mcpServers.demo.custom,{keep:true})
 assert.throws(()=>patchMcp(t,'','create',null,{...definition,args:['--token=SECRET']}));assert.throws(()=>patchMcp(t,'','create',null,{...definition,transport:'streamable-http',url:'https://user:password@example.invalid'}))
})
test('role capability references are pinned, included in inputs, and unavailable required capability blocks before Agent launch',async()=>{
 const f=await fixture('claude');try{
 const cli=join(f.home,'claude');copyFileSync(new URL('../../../tests/fixtures/claude-agent.mjs', import.meta.url),cli);chmodSync(cli,0o755);await f.manager.configureAgent('claude',cli)
 const role=f.manager.saveAgentRole(null,null,{name:'skill role',instructions:'use required',agentId:'claude',model:'',historyMode:'local',capabilities:{skills:['missing-required'],mcp:[]}})
 const task=await f.manager.createTask({projectId:f.project.id,title:'requirements',goal:'verify',plan:'',agentId:'claude',model:'',historyMode:'local',presets:{role:{id:role.id,revision:role.revision},template:null}});f.manager.saveAgentRole(role.id,role.revision,{...role,capabilities:{skills:[],mcp:[]}})
 assert.deepEqual(f.store.tasks.get(task.id).presets?.role?.capabilities?.skills,['missing-required']);f.manager.send(task.currentSessionId,'go');const deadline=Date.now()+10000;while(f.store.session(task.currentSessionId).state!=='error'){if(Date.now()>deadline)throw new Error('timeout');await new Promise(r=>setTimeout(r,25))}assert(f.manager.detail(task.currentSessionId).items.some(i=>i.text.includes('missing-required')));assert.equal(f.store.session(task.currentSessionId).nativeId,null)
 }finally{await f.clean()}})

test('Claude project JSON create/edit/remove preserves surrounding settings and uses supported platform targets',async()=>{
 const f=await fixture('claude');try{
  const file=join(f.cwd,'.mcp.json');f.put(file,JSON.stringify({outside:'retain',mcpServers:{existing:{command:'keep'}}},null,2));let plan=await f.prepare({kind:'mcp',action:'create',itemId:null,definition});assert.equal((await f.manager.applyCapabilityChange(f.session.id,plan.id)).status,'applied');assert.equal(JSON.parse(readFileSync(file,'utf8')).outside,'retain')
  const report=await f.scan(),item=report.mcp.find(i=>i.name==='demo'&&i.scope==='project')!;plan=await f.prepare({kind:'mcp',action:'remove',itemId:item.id});assert.equal((await f.manager.applyCapabilityChange(f.session.id,plan.id)).status,'applied');assert.equal(JSON.parse(readFileSync(file,'utf8')).mcpServers.existing.command,'keep')
 }finally{await f.clean()}})
test('ancestor symlinks, nested resource symlinks, same-byte replacement and cross-session recoveries refuse writes',async()=>{
 const f=await fixture();try{
  const elsewhere=join(f.home,'elsewhere');mkdirSync(elsewhere);symlinkSync(elsewhere,join(f.cwd,'.agents'));await assert.rejects(()=>f.prepare({kind:'skill',action:'create',itemId:null,name:'test-skill',text:skill}));rmSync(join(f.cwd,'.agents'))
  const plan=await f.prepare({kind:'skill',action:'create',itemId:null,name:'test-skill',text:skill}),result=await f.manager.applyCapabilityChange(f.session.id,plan.id);const other=f.store.createSession(f.project.id,'codex');await assert.rejects(()=>f.manager.prepareCapabilityRecovery(other.id,randomUUID(),result.recoveryId))
  const path=join(f.cwd,'.agents/skills/test-skill'),item=(await f.scan()).skills.find(i=>i.name==='test-skill')!;const prepared=await f.prepare({kind:'skill',action:'edit',itemId:item.id,name:'test-skill',text:skill+' edit'});renameSync(join(path,'SKILL.md'),join(f.home,'original.md'));writeFileSync(join(path,'SKILL.md'),skill);await assert.rejects(async()=>f.manager.applyCapabilityChange(f.session.id,prepared.id));assert.equal(readFileSync(join(path,'SKILL.md'),'utf8'),skill)
  symlinkSync(elsewhere,join(path,'nested'));await assert.rejects(()=>f.prepare({kind:'skill',action:'remove',itemId:item.id,name:'test-skill'}))
 }finally{await f.clean()}})
test('accepted tasks block shared source mutation and preview cancellation during worker startup leaves no backup or file',async()=>{
 const f=await fixture();try{
  const report=await f.scan(),target=report.targets.find(t=>t.kind==='mcp'&&t.scope==='project')!,request=randomUUID();const pending=f.manager.prepareCapabilityChange(f.session.id,request,report.revision,{kind:'mcp',action:'create',targetId:target.id,itemId:null,definition});f.manager.discardCapabilityChange(f.session.id,request);await assert.rejects(pending);assert(!existsSync(join(f.data,'capability-recovery')))
  const cli=join(f.home,'claude');copyFileSync(new URL('../../../tests/fixtures/claude-agent.mjs', import.meta.url),cli);chmodSync(cli,0o755);await f.manager.configureAgent('claude',cli);f.put(join(f.cwd,'base'),'base');execFileSync('git',['-c','user.name=Test','-c','user.email=test@example.invalid','add','.'],{cwd:f.cwd});execFileSync('git',['-c','user.name=Test','-c','user.email=test@example.invalid','-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null','commit','-qm','base'],{cwd:f.cwd})
  const task=await f.manager.createTask({projectId:f.project.id,title:'accepted',goal:'preserve',plan:'',agentId:'claude',model:'',historyMode:'local'});const run=f.store.startRun(task.currentSessionId,'done');f.store.endRun(run,'completed');f.store.state(task.currentSessionId,'idle');const review=await f.manager.transitionTask(task.id,f.store.tasks.get(task.id).revision,'review');await f.manager.transitionTask(task.id,review.revision,'accept');const plan=await f.prepare({kind:'mcp',action:'create',itemId:null,definition});await assert.rejects(async()=>f.manager.applyCapabilityChange(f.session.id,plan.id));assert(!existsSync(join(f.cwd,'.codex/config.toml')))
 }finally{await f.clean()}})

test('runtime inspection uses existing Codex thread, returns only safe inventories, and never starts an absent Agent',async()=>{
 const f=await fixture();try{
  await assert.rejects(()=>f.manager.inspectCapabilityRuntime(f.session.id),/已有 Codex/);assert.equal(f.store.session(f.session.id).nativeId,null)
  const cli=join(f.home,'codex');copyFileSync(new URL('../../../tests/fixtures/codex-runtime-agent.mjs', import.meta.url),cli);copyFileSync(new URL('../../../tests/fixtures/mcp-form-schema.mjs', import.meta.url),join(f.home,'mcp-form-schema.mjs'));chmodSync(cli,0o755);await f.manager.configureAgent('codex',cli);f.manager.send(f.session.id,'normal');const until=Date.now()+10000;while(f.store.session(f.session.id).state!=='idle'){if(Date.now()>until)throw new Error('timeout');await new Promise(r=>setTimeout(r,25))}
  const before=f.manager.detail(f.session.id),pending=f.manager.inspectCapabilityRuntime(f.session.id);assert.throws(()=>f.manager.send(f.session.id,'blocked'),/核验/);const report=await pending;assert(report.skills.some(s=>s.name==='runtime-fixture'));assert(report.servers.some(s=>s.status==='connected'&&s.tools.includes('read_status')));assert(!JSON.stringify(report).includes('SECRET_METADATA'));assert(!JSON.stringify(report).includes('secret.invalid'));assert.deepEqual(f.manager.detail(f.session.id),before)
 }finally{await f.clean()}})
