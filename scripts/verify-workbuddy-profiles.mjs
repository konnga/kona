import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { chmodSync, copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
const require=createRequire(import.meta.url),root=fileURLToPath(new URL('..',import.meta.url)),home=mkdtempSync(join(tmpdir(),'kona-wb-profiles-')),command=join(home,'fixture'),project=join(home,'project')
mkdirSync(project);copyFileSync(join(root,'tests/fixtures/workbuddy-agent.mjs'),command);chmodSync(command,0o755)
const env={...process.env,KONA_HOME:join(home,'data'),KONA_TEST_MODE:'1',WORKBUDDY_CONFIG_DIR:join(home,'cn'),WORKBUDDY_AI_CONFIG_DIR:join(home,'international')};delete env.ELECTRON_RUN_AS_NODE
let app,page,pid;const report={date:new Date().toISOString(),evidence:'real production main/preload/service, encrypted per-profile credentials and native histories; synthetic WorkBuddy HTTP/CLI',passed:false}
try{
 app=await _electron.launch({executablePath:require('electron'),args:[join(root,'tests/fixtures/workbuddy-account-desktop.mjs')],env});page=await app.firstWindow()
 await expect.poll(()=>page.evaluate(async()=>{try{return(await window.desktop.snapshot()).agents.length}catch{return 0}}),{timeout:30000}).toBeGreaterThan(0);pid=JSON.parse(readFileSync(join(env.KONA_HOME,'service.json'),'utf8')).pid
 await app.evaluate(()=>{globalThis.konaWorkbuddyAccountFixture.multiple=true})
 const p=await page.evaluate(async({command,project})=>{await window.desktop.configureAgent('workbuddy',command);return window.desktop.addProject(project)},{command,project})
 const profiles=[]
 for(const name of ['one','two']){
  const profile=await page.evaluate(name=>window.desktop.createAgentProfile({agentId:'workbuddy',name,kind:'native',endpoint:'',model:''}),name)
  await page.evaluate(id=>window.desktop.selectAgentProfile('workbuddy',id),profile.id)
  await page.evaluate(()=>window.desktop.signInWorkbuddyAccount('workbuddy'))
  await expect.poll(()=>page.evaluate(async()=>(await window.desktop.workbuddyAccountStatus('workbuddy')).signedIn)).toBe(true)
  profiles.push(profile)
 }
 await page.evaluate(id=>window.desktop.selectAgentProfile('workbuddy',id),profiles[0].id)
 const session=await page.evaluate(projectId=>window.desktop.createSession({projectId,agentId:'workbuddy',historyMode:'native'}),p.id)
 assert.equal(session.profileId,profiles[0].id)
 await page.evaluate(id=>window.desktop.selectAgentProfile('workbuddy',id),profiles[1].id)
 await page.evaluate(id=>window.desktop.send(id,'Use original account'),session.id)
 await expect.poll(()=>page.evaluate(async id=>(await window.desktop.session(id)).session.state,session.id)).toBe('awaiting')
 await page.evaluate(async id=>{const detail=await window.desktop.session(id),request=detail.items.find(i=>i.state==='pending');await window.desktop.answer({sessionId:id,requestId:request.requestId,allowed:true})},session.id)
 await expect.poll(()=>page.evaluate(async id=>(await window.desktop.session(id)).session.state,session.id)).toBe('idle')
 const detail=await page.evaluate(id=>window.desktop.session(id),session.id)
 const history=await page.evaluate(async s=>window.desktop.nativeHistory({projectId:s.projectId,agentId:s.agentId,nativeId:s.nativeId}),detail.session)
 assert(history.items.some(i=>i.text==='WORKBUDDY_APPROVED'))
 const calls=readFileSync(join(home,'calls.jsonl'),'utf8').trim().split('\n').map(JSON.parse),last=calls.filter(c=>c.method==='session/prompt').at(-1)
 assert.equal(last.tokenHash,createHash('sha256').update('SYNTHETIC_ACCOUNT_workbuddy-1').digest('hex'))
 assert(last.config.includes(profiles[0].id));assert(!last.config.includes(profiles[1].id))
 for(const profile of profiles) assert(!readFileSync(join(env.KONA_HOME,`workbuddy-${profile.id}-account.credentials`)).includes(Buffer.from('SYNTHETIC_ACCOUNT')))
 report.passed=true;report.checks=['two independent browser logins','per-profile OS encryption','new default does not change existing session auth','bound native history remains readable']
}finally{if(app)await app.close();if(pid){try{process.kill(pid,'SIGTERM')}catch{};await expect.poll(()=>{try{process.kill(pid,0);return true}catch{return false}},{timeout:20000}).toBe(false)};writeFileSync(join(root,'.verification/workbuddy-profiles.json'),JSON.stringify(report,null,2));rmSync(home,{recursive:true,force:true})}
console.log('PASS: two WorkBuddy profiles, encrypted credentials and bound execution/history; synthetic vendor protocol.')
