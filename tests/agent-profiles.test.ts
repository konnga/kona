import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, readFileSync, copyFileSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { Manager } from '@kona/service/manager'
import { Store } from '@kona/service/store'
import { AgentProfiles, validateProfile } from '@kona/service/agent-profiles'
import { AgentProfileCredentials } from '@kona/desktop/main/agent-profile-credentials'

test('profiles bind new sessions, isolate native homes, keep API secrets out of config and metadata, and survive restart', async () => {
 const home=mkdtempSync(join(tmpdir(),'kona-profiles-')), project=join(home,'project');mkdirSync(project)
 let store=new Store(join(home,'data')), profiles=new AgentProfiles(store)
 try {
  const p=store.addProject(project), first=await profiles.add({id:randomUUID(),agentId:'codex',name:'First',kind:'api',endpoint:'https://example.invalid/v1',model:'model-one',createdAt:1})
  profiles.secret(first.id,'SECRET_ONE');profiles.select('codex',first.id)
  const a=store.createSession(p.id,'codex');assert.equal(a.profileId,first.id);assert.equal(a.model,'model-one')
  const second=await profiles.add({id:randomUUID(),agentId:'codex',name:'Second',kind:'native',endpoint:'',model:'',createdAt:2});profiles.select('codex',second.id)
  const b=store.createSession(p.id,'codex');assert.equal(b.profileId,second.id);assert.equal(store.session(a.id).profileId,first.id)
  const envA=await profiles.environment(first.id,true),envB=await profiles.environment(second.id)
  assert.notEqual(envA.CODEX_HOME,envB.CODEX_HOME);assert.equal(envA.KONA_MODEL_KEY,'SECRET_ONE');assert.equal(envB.OPENAI_API_KEY,'')
  assert(!readFileSync(join(envA.CODEX_HOME!,'config.toml'),'utf8').includes('SECRET_ONE'))
  assert.throws(()=>profiles.remove('codex',first.id),/会话使用/)
  profiles.select('codex','');assert.equal(store.createSession(p.id,'codex').profileId,'')
  store.close();store=new Store(join(home,'data'));profiles=new AgentProfiles(store)
  assert.equal(profiles.bound(a.id),first.id);assert.equal(profiles.bound(b.id),second.id)
  await assert.rejects(profiles.environment(first.id,true),/加密密钥/)
  assert(!readFileSync(join(home,'data/kona.sqlite')).includes(Buffer.from('SECRET_ONE')))
  assert.throws(()=>validateProfile({...first,endpoint:'https://user:password@example.invalid'}))
  assert.throws(()=>validateProfile({...first,endpoint:'http://remote.invalid'}))
  assert.throws(()=>validateProfile({...first,endpoint:'https://example.invalid?key=secret'}))
 }finally{store.close();rmSync(home,{recursive:true,force:true})}
})
test('profile vault serializes concurrent writes and never returns metadata mixed with secrets',async()=>{
 let value: unknown=null
 const vault=new AgentProfileCredentials({read:async()=>value,write:async v=>{await new Promise(r=>setTimeout(r,5));value=v},clear:async()=>{value=null}})
 const a=randomUUID(),b=randomUUID()
 await Promise.all([vault.update(a,'FIRST'),vault.update(b,'SECOND')]);assert.deepEqual(await vault.all(),{[a]:'FIRST',[b]:'SECOND'})
 await vault.update(a,null);assert.deepEqual(await vault.all(),{[b]:'SECOND'})
})

test('changing the default profile leaves an executing session and its approval on the original driver', async () => {
 const home=mkdtempSync(join(tmpdir(),'kona-profile-live-')),project=join(home,'project'),command=join(home,'codex')
 mkdirSync(project);copyFileSync(new URL('./fixtures/run-result-agent.mjs',import.meta.url),command);chmodSync(command,0o755)
 const previous=process.env.KONA_RUN_FIXTURE_HOME;process.env.KONA_RUN_FIXTURE_HOME=join(home,'history')
 const store=new Store(join(home,'data')),manager=new Manager(store,()=>{})
 try {
  await manager.configureAgent('codex',command);const p=await manager.addProject(project)
  const first=await manager.addAgentProfile({id:randomUUID(),agentId:'codex',name:'one',kind:'native',endpoint:'',model:'',createdAt:1})
  const second=await manager.addAgentProfile({id:randomUUID(),agentId:'codex',name:'two',kind:'native',endpoint:'',model:'',createdAt:2})
  await manager.selectAgentProfile('codex',first.id);const session=await manager.createSession({projectId:p.id,agentId:'codex',historyMode:'local'})
  manager.send(session.id,'hold')
  for(let i=0;i<150&&store.session(session.id).state!=='awaiting';i++)await new Promise(r=>setTimeout(r,30))
  assert.equal(store.session(session.id).state,'awaiting');const driver=manager['drivers'].get(session.id)
  const request=manager.detail(session.id).items.find(i=>i.state==='pending')
  await manager.selectAgentProfile('codex',second.id)
  assert.equal(manager['drivers'].get(session.id),driver);assert.equal(driver?.process.alive,true)
  assert.equal(store.session(session.id).profileId,first.id);assert.equal(manager.detail(session.id).items.find(i=>i.state==='pending')?.requestId,request?.requestId)
  await manager.stop(session.id)
 }finally{await manager.close();if(previous===undefined)delete process.env.KONA_RUN_FIXTURE_HOME;else process.env.KONA_RUN_FIXTURE_HOME=previous;rmSync(home,{recursive:true,force:true})}
})
