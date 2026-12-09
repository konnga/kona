// Actual packaged Electron/service and official npm download. Isolated data; no account or model call.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('..',import.meta.url)),home=mkdtempSync(join(tmpdir(),'kona-install-desktop-')),require=createRequire(import.meta.url)
const env={...process.env,KONA_HOME:home,KONA_TEST_MODE:'1'};delete env.ELECTRON_RUN_AS_NODE
let app,page,pid;const report={date:new Date().toISOString(),packaged:!!process.env.KONA_EXECUTABLE,evidence:'real Electron/service and official npm Pi install; no account or model call',passed:false}
try{
 app=await _electron.launch({executablePath:process.env.KONA_EXECUTABLE||require('electron'),args:process.env.KONA_EXECUTABLE?[]:[root],env});page=await app.firstWindow()
 await expect.poll(()=>page.evaluate(async()=>{try{return(await window.desktop.snapshot()).agents.length}catch{return 0}}),{timeout:30000}).toBeGreaterThan(0);pid=JSON.parse(readFileSync(join(home,'service.json'),'utf8')).pid
 await page.evaluate(path=>window.desktop.configureAgent('pi',path),join(home,'missing'))
 await page.getByRole('button',{name:'设置',exact:true}).click()
 await page.getByRole('navigation',{name:'设置分类'}).getByRole('button',{name:'Agent',exact:true}).click()
 await page.locator('.agent-setting').filter({has:page.getByText('Pi',{exact:true})}).getByRole('button',{name:'安装或选择程序',exact:true}).click()
 const setup=page.getByRole('region',{name:'Pi 设置',exact:true})
 await setup.getByRole('button',{name:'安装 Agent',exact:true}).click()
 await expect(setup).toContainText('@earendil-works/pi-coding-agent')
 await setup.getByRole('button',{name:'安装此版本',exact:true}).click()
 await expect(setup.getByRole('button',{name:'取消安装',exact:true})).toBeVisible()
 await expect.poll(()=>page.evaluate(async()=>(await window.desktop.snapshot()).agents.find(a=>a.id==='pi').installation?.state),{timeout:300000}).toBe('completed')
 const agent=await page.evaluate(async()=>(await window.desktop.snapshot()).agents.find(a=>a.id==='pi'))
 assert(agent.installed);assert(agent.command.includes('agent-installs'));assert.equal(agent.version,'1.8.0')
 await expect(setup.getByRole('button',{name:'检查连接',exact:true})).toBeEnabled()
 report.passed=true;report.version=agent.version
}finally{if(app)await app.close();if(pid){try{process.kill(pid,'SIGTERM')}catch{};await expect.poll(()=>{try{process.kill(pid,0);return true}catch{return false}},{timeout:20000}).toBe(false)};writeFileSync(join(root,'.verification/agent-install-desktop.json'),JSON.stringify(report,null,2));rmSync(home,{recursive:true,force:true})}
console.log('PASS: packaged Pi installation through the actual settings UI, registry and managed runtime.')
