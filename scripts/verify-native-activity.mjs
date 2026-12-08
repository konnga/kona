// Real Electron and native-log file boundaries; explicit protocol fixture, no model request.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync, readFileSync, copyFileSync, chmodSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { Store } from '../src/service/store.ts'
const root=process.cwd(),require=createRequire(import.meta.url),home=mkdtempSync(join(tmpdir(),'kona-native-activity-'))
const project=join(home,'project'),data=join(home,'data'),account=join(home,'codex-home'),command=join(home,'codex'),rollout=join(account,'sessions','rollout.jsonl')
mkdirSync(project);mkdirSync(join(account,'sessions'),{recursive:true});mkdirSync('.verification',{recursive:true})
copyFileSync(join(root,'tests/fixtures/codex-history-agent.mjs'),command);chmodSync(command,0o755)
const startedAt=Date.now()-10000
const event=(type,time,extra={})=>JSON.stringify({type:'event_msg',timestamp:new Date(time).toISOString(),payload:{type,turn_id:'turn',...extra}})+'\n'
const header=JSON.stringify({type:'session_meta',payload:{id:'native',cwd:project}})+'\n'
const started=event('task_started',startedAt,{started_at:Math.floor(startedAt/1000)})
writeFileSync(rollout,header+started)
writeFileSync(join(project,'.native-history-fixture.json'),JSON.stringify({threads:[{id:'native',cwd:project,path:rollout,name:'外部 Codex 运行状态',preview:'',createdAt:1,updatedAt:2,status:{type:'notLoaded'}}],items:{native:[{turnId:'turn',item:{type:'userMessage',id:'user',content:[{type:'text',text:'开始这项任务'}]}}]},turns:{native:[{id:'turn',status:'interrupted',startedAt:Math.floor(startedAt/1000),completedAt:null,items:[]}]}}))
const store=new Store(data),p=store.addProject(project)
store.linkNative(p.id,'codex','native','外部 Codex 运行状态');store.setSetting('agent.codex.command',command)
for(const id of ['claude','pi','dsh','antigravity','zcode','workbuddy','workbuddy-ai'])store.setSetting(`agent.${id}.command`,join(home,'missing'))
store.close()
const env={...process.env,KONA_HOME:data,CODEX_HOME:account,KONA_TEST_MODE:'1'};delete env.ELECTRON_RUN_AS_NODE
let app,page,pid;const errors=[],report={passed:false,checks:[]}
try{
 app=await _electron.launch({executablePath:require('electron'),args:[root],env});page=await app.firstWindow();page.setDefaultTimeout(15000)
 page.on('pageerror',error=>errors.push(error.message));await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].show())
 await page.setViewportSize({width:1440,height:960});await page.emulateMedia({colorScheme:'light',reducedMotion:'reduce'})
 await expect.poll(()=>page.evaluate(async()=>(await window.desktop.snapshot()).sessions.length).catch(()=>0),{timeout:30000}).toBe(1)
 pid=JSON.parse(readFileSync(join(data,'service.json'),'utf8')).pid
 await page.getByRole('treeitem',{name:'外部 Codex 运行状态',exact:true}).click()
 if(await page.getByRole('button',{name:'关闭工作区',exact:true}).count())await page.getByRole('button',{name:'关闭工作区',exact:true}).click()
 const status=page.locator('.native-turn-status'), timing=page.locator('.session-status-time')
 await expect(status).toHaveAttribute('data-state','running')
 await expect(status).toContainText('Codex 正在处理')
 await expect(timing).toContainText('Codex 处理中')
 await expect(page.getByRole('button',{name:'停止生成',exact:true})).toHaveCount(0)
 await expect(page.getByRole('button',{name:'发送消息',exact:true})).toBeDisabled()
 for(const [name,width,scheme]of [['desktop',1440,'light'],['dark',1180,'dark'],['narrow',390,'dark']]){
   await page.setViewportSize({width,height:900});await page.emulateMedia({colorScheme:scheme})
   await expect(status).toBeInViewport();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
   await page.screenshot({path:`.verification/native-activity-${name}.png`})
 }
 // An old unmatched start is not a permanent fake running state.
 writeFileSync(rollout,header+event('task_started',Date.now()-180000))
 await expect(status).toHaveAttribute('data-state','unconfirmed')
 await expect(timing).toContainText('Codex 待确认')
 writeFileSync(rollout,header+started+event('item_completed',Date.now()))
 await expect(status).toHaveAttribute('data-state','running')
 appendFileSync(rollout,event('task_complete',Date.now(),{started_at:Math.floor(startedAt/1000)}))
 await expect(status).toHaveCount(0);await expect(timing).toContainText('Codex 本轮')
 await expect(timing).not.toContainText('执行 0s')
 assert.deepEqual(errors,[])
 report.passed=true;report.checks=['explicit native start displays processing before model text despite notLoaded/interrupted API state','native turn duration replaces Kona execution 0s','external activity never exposes a fake Kona stop action','stale start becomes unconfirmed','fresh evidence restores processing and completion clears indicator','desktop/dark/narrow']
 console.log('PASS: external Codex turn state and timing from verified native lifecycle records.')
}catch(error){report.error=String(error);if(page)await page.screenshot({path:'.verification/native-activity-failure.png'}).catch(()=>{});throw error}
finally{writeFileSync('.verification/native-activity.json',JSON.stringify(report,null,2));if(app)await app.close();if(pid){try{process.kill(pid,'SIGTERM')}catch{}};rmSync(home,{recursive:true,force:true})}
