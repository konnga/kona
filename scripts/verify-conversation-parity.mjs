// Real Electron/service/files; native records are explicit protocol fixtures, never claimed as vendor model output.
import { _electron, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, chmodSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { Store } from '../src/service/store.ts'
import { changeScope } from './workspace-ui.mjs'
const root=process.cwd(), require=createRequire(import.meta.url), home=mkdtempSync(join(tmpdir(),'kona-native-parity-'))
const project=join(home,'project'), data=join(home,'data'), command=join(home,'codex'), image=join(home,'photo.png')
mkdirSync(join(project,'src'),{recursive:true});mkdirSync('.verification',{recursive:true})
const git = args => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: project, stdio: 'pipe' })
writeFileSync(join(project,'src/a.ts'),'const value = 1\n')
git(['init', '-qb', 'main']); git(['add', 'src/a.ts']); git(['commit', '-qm', 'baseline'])
writeFileSync(join(project,'src/a.ts'),'const value = 99\n')
const addedFiles = ['b','c','d','e'].map(name => {
  const path = `src/${name}.ts`, text = `const ${name} = true`
  writeFileSync(join(project,path), text + '\n')
  return { path, kind: { type: 'add' }, diff: '@@ -0,0 +1 @@\n+' + text }
})
copyFileSync(join(root,'tests/fixtures/codex-history-agent.mjs'),command);chmodSync(command,0o755)
writeFileSync(image,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAUAAAAC0CAIAAABqhmJGAAACp0lEQVR4nO3boU0FARRFwe2GYGgGSQv0SgkIEgwawncI7Bpefng5MMkUcM2R97i5vQOijvUFwJiAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ9jx8vr2T7x/fMIfI2AIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBPwuafnC/wOAQuYMAELmDABC5gwAQuYMAELmDABC5gwAQuYMAELmDABC5gwAQuYMAELmDABC5gwAQuYMAELmDABC5gwAQuYMAELmDABC5gwAQuYMAELmDABC5gwAQuYMAELmDABC5gwAQuYMAELmDABC5gwAQuYMAELmDABC5gwAQuYMAELmDABC5gwAQuYMAELmDABC5gwAV8/YEgQMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECfjc/cMjfFuvVMACZm69UgELmLn1SgUsYObWKxWwgJlbr1TAPw4YEgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwOfWHzBcxXpgAhYwc+uBCVjAzK0HJmABM7cemIAFzNx6YALeCRgSBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzA59ZvNKQJWMCECVjAhAlYwIQJWMCECXg5YEgQMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQ9gXTHhckyuekBAAAAABJRU5ErkJggg==','base64'))
const entry=(item)=>({turnId:'done',startedAtMs:1000,completedAtMs:3000,item})
const fullCommand={type:'commandExecution',id:'read',command:'cat src/a.ts',cwd:project,status:'completed',exitCode:0,durationMs:120,commandActions:[{type:'read',name:'a.ts',path:join(project,'src/a.ts')}],aggregatedOutput:'FULL_NATIVE_OUTPUT value = 1'}
const entries=[
 entry({type:'userMessage',id:'user',content:[{type:'text',text:'检查源码并修改'},{type:'localImage',path:image}]}),
 entry({type:'agentMessage',id:'progress',phase:'commentary',text:'先读取当前实现。'}),
 entry({type:'reasoning',id:'thinking',summary:['**核对来源与修改范围**'],content:[]}),
 {...entry({...fullCommand,aggregatedOutput:null}),outputDeferred:true,fullItem:fullCommand},
 entry({type:'fileChange',id:'patch',status:'completed',changes:[{path:join(project,'src/a.ts'),kind:{type:'update'},diff:'@@ -1 +1 @@\n-const value = 1\n+const value = 2'}]}),
 entry({type:'fileChange',id:'patch-more',status:'completed',changes:addedFiles}),
 entry({type:'webSearch',id:'web',query:'Vue documentation',action:{type:'search',query:'Vue documentation'},results:[{title:'Vue documentation',url:'https://vuejs.org/'}]}),
 entry({type:'plan',id:'plan',text:'1. 读取文件\n2. 核对修改'}),
 entry({type:'collabAgentToolCall',id:'collab',tool:'wait',status:'completed',agentsStates:{child:{status:'completed',message:'已核对边界'}}}),
 entry({type:'imageView',id:'image',path:image}),
 entry({type:'agentMessage',id:'final',phase:'final_answer',text:'修改完成，结果已核对。'}),
 {turnId:'live',startedAtMs:5000,completedAtMs:null,item:{type:'userMessage',id:'next-user',content:[{type:'text',text:'继续检查'}]}},
 {turnId:'live',startedAtMs:5000,completedAtMs:null,item:{type:'agentMessage',id:'live-progress',phase:'commentary',text:'正在检查下一部分。'}},
 {turnId:'live',startedAtMs:5000,completedAtMs:null,item:{type:'commandExecution',id:'live-read',command:'rg TODO src',status:'inProgress',aggregatedOutput:null,commandActions:[{type:'search',query:'TODO',path:'src'}]}},
]
const fixture={threads:[{id:'native',cwd:project,name:'原生内容对照',preview:'',createdAt:1,updatedAt:5,status:{type:'notLoaded'}}],items:{native:entries},turns:{native:[{id:'live',status:'interrupted',completedAt:null,items:[]},{id:'done',status:'completed',startedAt:1,completedAt:4,durationMs:240791,items:[{type:'agentMessage',id:'final',phase:'final_answer'}]}]}}
const save=()=>writeFileSync(join(project,'.native-history-fixture.json'),JSON.stringify(fixture));save()
const store=new Store(data), p=store.addProject(project), session=store.linkNative(p.id,'codex','native','原生内容对照')
store.setSetting('agent.codex.command',command);for(const id of ['claude','pi','dsh','antigravity','zcode','workbuddy','workbuddy-ai'])store.setSetting(`agent.${id}.command`,join(home,'missing'))
store.close()
const env={...process.env,KONA_HOME:data,KONA_TEST_MODE:'1'};delete env.ELECTRON_RUN_AS_NODE
let app,page,pid;const errors=[],report={passed:false,checks:[]}
try{
 app=await _electron.launch({executablePath:require('electron'),args:[root],env});page=await app.firstWindow();page.setDefaultTimeout(15000)
 page.on('pageerror',error=>errors.push(error.message));await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].show())
 await page.setViewportSize({width:1440,height:960});await page.emulateMedia({colorScheme:'light',reducedMotion:'reduce'})
 await expect.poll(()=>page.evaluate(async()=>(await window.desktop.snapshot()).sessions.length).catch(()=>0),{timeout:30000}).toBe(1)
 pid=JSON.parse(readFileSync(join(data,'service.json'),'utf8')).pid
 await page.getByRole('treeitem',{name:'原生内容对照',exact:true}).click()
 if(await page.getByRole('button',{name:'关闭工作区',exact:true}).count())await page.getByRole('button',{name:'关闭工作区',exact:true}).click()
 const transcript=page.locator('.transcript:not(.transcript-current-work)'), process=page.getByRole('button',{name:'用时 4 分 1 秒',exact:true})
 await expect(process).toBeVisible();await expect(page.getByText('修改完成，结果已核对。',{exact:true})).toBeVisible()
 const card = transcript.getByRole('region', { name: '本轮文件修改概要', exact: true })
 await expect(card).toContainText('已编辑 5 个文件')
 await expect(card.locator('.turn-change-header .git-additions')).toHaveText('+5')
 await expect(card.locator('.turn-change-header .git-deletions')).toHaveText('−1')
 await expect(card.locator('.turn-change-row')).toHaveCount(3)
 await expect(card.locator('xpath=following-sibling::*[1]')).toHaveClass('message-actions')
 await card.getByRole('button', { name: '再显示 2 个文件', exact: true }).click()
 await expect(card.locator('.turn-change-row')).toHaveCount(5)
 await card.getByRole('button', { name: '收起文件', exact: true }).click()
 await expect(card.locator('.turn-change-row')).toHaveCount(3)
 for (const [name, width, colorScheme] of [['light',1440,'light'],['dark',1440,'dark'],['narrow',390,'light']]) {
  await page.setViewportSize({ width, height: 960 })
  await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
  await expect(card.getByRole('button', { name: '查看变更', exact: true })).toBeVisible()
  assert(await card.evaluate(element => element.scrollWidth <= element.clientWidth))
  await card.screenshot({ path: `.verification/conversation-parity-changes-${name}.png`, animations: 'disabled' })
 }
 await page.setViewportSize({ width: 1440, height: 960 })
 await card.getByRole('button', { name: '查看变更', exact: true }).click()
 const review = page.getByRole('tabpanel', { name: '变更', exact: true })
 await review.getByRole('treeitem', { name: 'src/a.ts', exact: true }).click()
 await expect(review.getByRole('region', { name: '文件差异', exact: true })).toContainText('+const value = 99')
 await changeScope(review, '最近一轮')
 await review.getByRole('treeitem', { name: 'src/a.ts', exact: true }).click()
 const turnTotals = review.getByRole('group', { name: 'Git 变更统计', exact: true })
 await expect(turnTotals).toHaveText('+5−1')
 const refreshTurn = review.getByRole('button', { name: '刷新变更', exact: true })
 await refreshTurn.click()
 await expect(refreshTurn).toBeEnabled()
 await expect(review.getByRole('region', { name: '文件差异', exact: true })).toContainText('+const value = 2')
 await expect(review.getByRole('region', { name: '文件差异', exact: true })).not.toContainText('value = 99')
 await page.getByRole('button', { name: '关闭工作区', exact: true }).click()
 await transcript.getByRole('figure', { name: 'photo.png', exact: true }).first().scrollIntoViewIfNeeded()
 await expect(transcript.locator('.conversation-images img').first()).toBeVisible()
 await expect.poll(() => transcript.locator('.conversation-images img').first().evaluate(image => image.complete && image.naturalWidth > 1)).toBe(true)
 await expect(page.getByText('先读取当前实现。',{exact:true})).toHaveCount(0)
 await expect(page.getByText('正在检查下一部分。',{exact:true})).toBeVisible()
 await expect(page.getByRole('button',{name:'搜索 TODO',exact:true})).toBeVisible()
 assert(!(await transcript.innerText()).includes('null'))
 await page.screenshot({path:'.verification/conversation-parity-collapsed.png'})
 await process.click();await expect(page.getByText('先读取当前实现。',{exact:true})).toBeVisible()
 const commandTool=transcript.locator('.tool-step').filter({has:page.getByRole('button',{name:'读取 a.ts',exact:true})})
 await commandTool.getByRole('button',{name:'读取 a.ts',exact:true}).click()
 await expect(commandTool).toContainText('FULL_NATIVE_OUTPUT value = 1')
 await expect(commandTool).toContainText('退出码 0')
 await expect(commandTool).toContainText('cat src/a.ts')
 await page.getByRole('button',{name:'修改 a.ts',exact:true}).click()
 const diff=page.getByRole('region',{name:`执行时差异 ${join(project,'src/a.ts')}`,exact:true})
 await expect(diff).toContainText('+const value = 2');
 await diff.scrollIntoViewIfNeeded(); await expect(diff.locator('[data-change=add]')).toBeInViewport(); await expect(diff.locator('[data-change=delete]')).toBeInViewport();await expect(diff).not.toContainText('value = 99')
 await page.getByRole('button',{name:'搜索网页 · Vue documentation',exact:true}).click()
 await expect(transcript.getByRole('button',{name:'Vue documentation',exact:true})).toBeVisible()
 await page.getByRole('button',{name:'计划',exact:true}).click();await expect(page.getByText('核对修改',{exact:false})).toBeVisible()
 await page.getByRole('button',{name:'等待子 Agent',exact:true}).click();await expect(page.getByText('已核对边界',{exact:true})).toBeVisible()
 entries.at(-2).item.text='正在检查下一部分，内容已更新。';save()
 await expect(page.getByText('正在检查下一部分，内容已更新。',{exact:true})).toBeVisible()
 for(const [name,width,scheme]of [['desktop',1440,'light'],['dark',1180,'dark'],['narrow',390,'dark']]){
  await page.setViewportSize({width,height:960});await page.emulateMedia({colorScheme:scheme})
  await commandTool.scrollIntoViewIfNeeded()
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
  await page.screenshot({path:`.verification/conversation-parity-${name}.png`})
  await diff.scrollIntoViewIfNeeded(); await expect(diff.locator('[data-change=add]')).toBeInViewport();
  await page.screenshot({path:`.verification/conversation-parity-diff-${name}.png`})
 }
 const calls=readFileSync(join(project,'.native-history-calls.jsonl'),'utf8').trim().split('\n').map(line=>JSON.parse(line))
 assert(calls.some(call=>call.method==='thread/turns/list'));assert(calls.some(call=>call.method==='thread/items/read'&&call.params.itemIds.includes('read')))
 assert(!calls.some(call=>['thread/start','thread/resume','turn/start'].includes(call.method)))
 assert.deepEqual(errors,[])
 report.passed=true;report.checks=['completed turn duration and final-answer separation','file card totals, disclosure and workspace review','live interrupted-without-end turn stays visible','structured command labels with full command/exit/duration','deferred native output fetched on expand','recorded diff differs from current file','web sources, plan, collaboration messages and images','incremental progress preserves expanded details','desktop/dark/narrow and read-only native calls']
 console.log('PASS: full native presentation, turn folding and expandable evidence in real Electron.')
}catch(error){report.error=String(error);if(page)await page.screenshot({path:'.verification/conversation-parity-failure.png'}).catch(()=>{});throw error}
finally{writeFileSync('.verification/conversation-parity.json',JSON.stringify(report,null,2));if(app)await app.close();if(pid){try{process.kill(pid,'SIGTERM')}catch{}};rmSync(home,{recursive:true,force:true})}
