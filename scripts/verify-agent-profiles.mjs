// Real Electron, encrypted main-process vault, service, SQLite; synthetic native CLI protocol.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, copyFileSync, chmodSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('..',import.meta.url)),require=createRequire(import.meta.url),home=mkdtempSync(join(tmpdir(),'kona-profiles-ui-')),project=join(home,'project'),data=join(home,'data'),command=join(home,'codex')
mkdirSync(project);copyFileSync(join(root,'tests/fixtures/native-account-agent.mjs'),command);chmodSync(command,0o755)
const env={...process.env,KONA_HOME:data,KONA_TEST_MODE:'1',KONA_ACCOUNT_FIXTURE_HOME:home};delete env.ELECTRON_RUN_AS_NODE
let app,page,pid;const errors=[],report={date:new Date().toISOString(),passed:false,evidence:'real Electron/system encryption/preload/backend/SQLite; synthetic native CLI protocol; no cloud account'}
async function launch(){app=await _electron.launch({executablePath:process.env.KONA_EXECUTABLE||require('electron'),args:process.env.KONA_EXECUTABLE?[]:[root],env});page=await app.firstWindow();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));await expect.poll(()=>page.evaluate(async()=>{try{return(await window.desktop.snapshot()).agents.length}catch{return 0}}),{timeout:30000}).toBeGreaterThan(0);pid=JSON.parse(readFileSync(join(data,'service.json'),'utf8')).pid}
async function stop(){if(app){await app.close();app=undefined}if(pid){try{process.kill(pid,'SIGTERM')}catch{};await expect.poll(()=>{try{process.kill(pid,0);return true}catch{return false}},{timeout:20000}).toBe(false);pid=undefined}}
try{
 await launch();writeFileSync(join(home,'account'),'synthetic-login')
 await page.evaluate(async({project,command})=>{await window.desktop.configureAgent('codex',command);await window.desktop.addProject(project)},{project,command})
 await page.getByRole('button',{name:'设置',exact:true}).click()
 await page.getByRole('navigation',{name:'设置分类'}).getByRole('button',{name:'Agent',exact:true}).click()
 await page.locator('.agent-setting').filter({has:page.getByText('Codex',{exact:true})}).locator('button[aria-expanded]').first().click()
 let setup=page.getByRole('region',{name:'Codex 设置',exact:true})
 await setup.getByRole('button',{name:'添加账号或模型服务',exact:true}).click()
 await setup.getByRole('textbox',{name:'名称',exact:true}).fill('测试 Responses 服务')
 await setup.getByRole('textbox',{name:'服务地址',exact:true}).fill('https://example.invalid/v1')
 await setup.getByRole('textbox',{name:'默认模型',exact:true}).fill('test-model')
 await setup.getByLabel('API Key',{exact:true}).fill('SECRET_PROFILE_UI')
 await setup.getByRole('button',{name:'保存并使用',exact:true}).click()
 await expect(setup.getByRole('combobox',{name:'账号与模型服务',exact:true})).toContainText('测试 Responses 服务')
 await expect(setup.getByLabel('API Key',{exact:true})).toHaveCount(0)
 await expect(setup.getByRole('button',{name:'登录账号',exact:true})).toHaveCount(0)
 const profile=await page.evaluate(async()=>{const value=await window.desktop.agentProfiles('codex');return value.profiles.find(p=>p.id===value.selectedId)})
 assert(profile);assert(!JSON.stringify(profile).includes('SECRET_PROFILE_UI'))
 assert(!readFileSync(join(data,'agent-profiles.credentials')).includes(Buffer.from('SECRET_PROFILE_UI')))
 for(const[name,size,scheme]of[['desktop',{width:1180,height:800},'light'],['dark',{width:1180,height:800},'dark'],['narrow',{width:390,height:844},'dark']]){await app.evaluate(({BrowserWindow},size)=>BrowserWindow.getAllWindows()[0].setSize(size.width,size.height),size);await page.emulateMedia({colorScheme:scheme});const control=setup.getByRole('combobox',{name:'账号与模型服务',exact:true});await control.scrollIntoViewIfNeeded();await expect(control).toBeInViewport();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:join(root,`.verification/agent-profiles-${name}.png`),animations:'disabled'})}
 const session=await page.evaluate(async()=>{const s=await window.desktop.snapshot();return window.desktop.createSession({projectId:s.projects[0].id,agentId:'codex',historyMode:'local'})})
 assert.equal(session.profileId,profile.id);assert.equal(session.model,'test-model')
 await setup.getByRole('button',{name:'移除此配置',exact:true}).click();await expect(setup).toContainText('会话使用')
 await setup.getByRole('combobox',{name:'账号与模型服务',exact:true}).click();await page.getByRole('option',{name:'原生默认配置',exact:true}).click()
 assert.equal((await page.evaluate(id=>window.desktop.session(id),session.id)).session.profileId,profile.id)
 await stop();await launch()
 await page.evaluate(async id=>window.desktop.send(id,'continue bound profile'),session.id)
 await expect.poll(()=>page.evaluate(async id=>(await window.desktop.session(id)).session.state,session.id)).toBe('idle')
 const after=await page.evaluate(id=>window.desktop.session(id),session.id);assert.equal(after.session.profileId,profile.id)
 assert(!readFileSync(join(data,'kona.sqlite')).includes(Buffer.from('SECRET_PROFILE_UI')))
 assert.deepEqual(errors,[]);report.passed=true;report.checks=['API form and system-encrypted secret','metadata contains no secret','save does not run model','session remains bound after default changes','used profiles cannot be removed','secret reattaches after backend restart','desktop/dark/narrow']
}finally{await stop();writeFileSync(join(root,process.env.KONA_EXECUTABLE?'.verification/packaged-agent-profiles-ui.json':'.verification/agent-profiles-ui.json'),JSON.stringify(report,null,2));rmSync(home,{recursive:true,force:true})}
console.log('PASS: profile UI, encrypted vault, immutable session binding, restart and layouts; synthetic CLI.')
