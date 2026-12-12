import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { chmodSync, copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, existsSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
const require=createRequire(import.meta.url),root=fileURLToPath(new URL('..',import.meta.url)),home=mkdtempSync(join(tmpdir(),'kona-wb-account-ui-')),command=join(home,'fixture'),project=join(home,'project')
mkdirSync(project);copyFileSync(join(root,'tests/fixtures/workbuddy-agent.mjs'),command);chmodSync(command,0o755)
const env={...process.env,KONA_HOME:join(home,'kona'),KONA_TEST_MODE:'1',WORKBUDDY_CONFIG_DIR:join(home,'cn'),WORKBUDDY_AI_CONFIG_DIR:join(home,'international')};delete env.ELECTRON_RUN_AS_NODE
let app,page,pid;const errors=[];const report={date:new Date().toISOString(),evidence:'actual production main/preload/service/renderer with synthetic login HTTP and CLI protocol fixture; not real account/model',passed:false}
const agentCard=id=>page.locator('.agent-setting').filter({has:page.getByText(id==='workbuddy'?'WorkBuddy':'WorkBuddy AI',{exact:true})})
async function settings(){const nav=page.getByRole('navigation',{name:'设置分类'});if(!await nav.isVisible().catch(()=>false))await page.getByRole('button',{name:'设置',exact:true}).click();await nav.getByRole('button',{name:'Agent',exact:true}).click()}
async function closeSettings(){const back=page.getByRole('button',{name:'返回应用',exact:true});if(await back.isVisible().catch(()=>false))await back.click()}
async function panel(id){await settings();const toggle=agentCard(id).locator('button[aria-expanded]').first();if((await toggle.getAttribute('aria-expanded'))!=='true')await toggle.click();await page.getByRole('region',{name:id==='workbuddy'?'WorkBuddy 设置':'WorkBuddy AI 设置',exact:true}).waitFor()}
try{
 app=await _electron.launch({executablePath:require('electron'),args:[join(root,'tests/fixtures/workbuddy-account-desktop.mjs')],env});page=await app.firstWindow();page.on('pageerror',e=>errors.push(e.message))
 await expect.poll(()=>page.evaluate(async()=>{try{return(await window.desktop.snapshot()).agents.length}catch{return 0}}),{timeout:30000}).toBeGreaterThan(0)
 pid=JSON.parse(readFileSync(join(env.KONA_HOME,'service.json'),'utf8')).pid
 await page.evaluate(async({command,project})=>{await window.desktop.configureAgent('workbuddy',command);await window.desktop.configureAgent('workbuddy-ai',command);await window.desktop.addProject(project)},{command,project})
 for(const id of ['workbuddy','workbuddy-ai']){
  assert.equal((await page.evaluate(id=>window.desktop.workbuddyAccountStatus(id),id)).signedIn,false)
  await panel(id);await page.getByRole('button',{name:'在浏览器登录',exact:true}).click()
  await page.getByRole('button',{name:'退出账号',exact:true}).waitFor()
  const status=await page.evaluate(id=>window.desktop.workbuddyAccountStatus(id),id);assert(status.signedIn);assert(!JSON.stringify(status).includes('SYNTHETIC'))
  const bytes=readFileSync(join(env.KONA_HOME,id+'-account.credentials'));assert(!bytes.includes(Buffer.from('SYNTHETIC')))
  if(id==='workbuddy'){
   await page.setViewportSize({width:1180,height:800});await page.emulateMedia({colorScheme:'light'});await page.screenshot({path:join(root,'.verification/workbuddy-account-light.png'),animations:'disabled'})
   await page.emulateMedia({colorScheme:'dark'});await page.screenshot({path:join(root,'.verification/workbuddy-account-dark.png'),animations:'disabled'})
   await page.setViewportSize({width:390,height:844});await page.screenshot({path:join(root,'.verification/workbuddy-account-narrow.png'),animations:'disabled'});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
   await page.setViewportSize({width:1180,height:800});await page.emulateMedia({colorScheme:'light'})
  }
  await closeSettings()
  const session=await page.evaluate(async id=>{const p=(await window.desktop.snapshot()).projects[0];const s=await window.desktop.createSession({agentId:id,projectId:p.id,historyMode:'native'});await window.desktop.rename(s.id,'Verify '+id);await window.desktop.send(s.id,'Ask for approval');return s},id)
  await page.getByRole('button',{name:new RegExp('^Verify '+id)}).click()
  await page.getByRole('button',{name:'允许此次操作',exact:true}).waitFor()
  const rejected=await page.evaluate(async id=>{try{await window.desktop.signOutWorkbuddyAccount(id);return false}catch{return true}},id);assert(rejected)
  await page.getByRole('button',{name:'允许此次操作',exact:true}).click()
  await expect.poll(()=>page.evaluate(async id=>(await window.desktop.session(id)).session.state,session.id),{timeout:15000}).toBe('idle')
  await page.getByText('WORKBUDDY_APPROVED',{exact:true}).waitFor()
  const detail=await page.evaluate(id=>window.desktop.session(id),session.id);assert(detail.session.nativeId)
  const calls=readFileSync(join(home,'calls.jsonl'),'utf8').trim().split('\n').map(JSON.parse)
  assert(calls.some(c=>c.tokenHash===createHash('sha256').update('SYNTHETIC_ACCOUNT_'+id).digest('hex')&&c.site===(id==='workbuddy'?'internal':'')&&!c.hasApiKey))
  const history=await page.evaluate(async s=>window.desktop.nativeHistory({projectId:s.projectId,agentId:s.agentId,nativeId:s.nativeId}),detail.session);assert(history.items.some(i=>i.text==='WORKBUDDY_APPROVED'))
  await panel(id);await page.getByRole('button',{name:'退出账号',exact:true}).click();await page.getByRole('button',{name:'在浏览器登录',exact:true}).waitFor();assert(!existsSync(join(env.KONA_HOME,id+'-account.credentials')));await closeSettings()
 }
 const urls=await app.evaluate(()=>globalThis.konaWorkbuddyAccountFixture.urls);assert(urls.some(u=>new URL(u).hostname==='www.workbuddy.cn'));assert(urls.some(u=>new URL(u).hostname==='www.workbuddy.ai'))
 const db=new DatabaseSync(join(env.KONA_HOME,'kona.sqlite'),{readOnly:true});assert.equal(db.prepare('SELECT count(*) AS n FROM items').get().n,0);db.close();assert.deepEqual(errors,[]);report.passed=true;console.log('PASS: WorkBuddy edition login/encryption, actual main-to-service credential bridge, native chat/approval/history and signout guard; synthetic HTTP/CLI only.')
}finally{
 if(app)await app.close();if(pid){try{process.kill(pid,'SIGTERM')}catch{}}
 for(let i=0;pid&&i<100;i++){try{process.kill(pid,0)}catch{pid=undefined;break}await new Promise(r=>setTimeout(r,50))}
 if(pid)throw Error('Backend not stopped; retained '+home)
 writeFileSync(join(root,'.verification/workbuddy-account-ui.json'),JSON.stringify(report,null,2));rmSync(home,{recursive:true,force:true})
}
