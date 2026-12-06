import { openWorkspace } from './workspace-ui.mjs'
// Real Electron/preload/backend and isolated Git worktrees; no model requests.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('..',import.meta.url)),require=createRequire(import.meta.url)
const home=realpathSync(mkdtempSync(join(tmpdir(),'kona-branches-ui-'))),project=join(home,'project'),command=join(home,'claude')
mkdirSync(project);copyFileSync(join(root,'tests/fixtures/claude-agent.mjs'),command);chmodSync(command,0o755)
const git=args=>execFileSync('git',['--literal-pathspecs','-c','core.hooksPath=/dev/null','-c','user.name=Kona Branch Test','-c','user.email=test@example.invalid','-c','commit.gpgsign=false',...args],{cwd:project,stdio:'pipe',encoding:'utf8',env:{...process.env,GIT_OPTIONAL_LOCKS:'0',GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_SYSTEM:'/dev/null'}})
const file=join(project,'main.ts'),source=n=>`export const count = ${n}\n`
git(['init','-qb','main']);writeFileSync(file,source(1));git(['add','.']);git(['commit','-qm','main baseline']);const base=git(['rev-parse','HEAD']).trim()
git(['checkout','-qb','feature']);writeFileSync(file,source(2));writeFileSync(join(project,'new.txt'),'new file\n');git(['add','.']);git(['commit','-qm','feature changes']);const target=git(['rev-parse','HEAD']).trim();git(['checkout','-q','main'])
const env={...process.env,KONA_HOME:join(home,'data'),KONA_TEST_MODE:'1'};delete env.ELECTRON_RUN_AS_NODE
const prefix=process.env.KONA_EXECUTABLE?'packaged-git-branches':'git-branches',errors=[]
const report={date:new Date().toISOString(),packaged:!!process.env.KONA_EXECUTABLE,evidence:'real Electron/backend/Git; no model or remote requests',passed:false,checks:[]}
let app,page,pid
const head=()=>git(['symbolic-ref','HEAD']).trim()
try{
 app=await _electron.launch({executablePath:process.env.KONA_EXECUTABLE||require('electron'),args:process.env.KONA_EXECUTABLE?[]:[root],env});page=await app.firstWindow({timeout:20000});page.setDefaultTimeout(15000);page.on('pageerror',error=>errors.push(error.message))
 await expect.poll(()=>page.evaluate(async()=>{try{return(await window.desktop.snapshot()).agents.length}catch{return 0}}),{timeout:30000}).toBeGreaterThan(0);pid=JSON.parse(readFileSync(join(env.KONA_HOME,'service.json'),'utf8')).pid
 const sessions=await page.evaluate(async({command,project})=>{await window.desktop.configureAgent('claude',command);const p=await window.desktop.addProject(project);const one=await window.desktop.createSession({projectId:p.id,agentId:'claude',historyMode:'local'}),two=await window.desktop.createSession({projectId:p.id,agentId:'claude',historyMode:'local'});await window.desktop.rename(one.id,'分支操作验证');await window.desktop.rename(two.id,'草稿会话');return{one,two}},{command,project})
 await page.getByRole('button',{name:'分支操作验证',exact:true}).click();await openWorkspace(page, '文件')
 let files=page.getByRole('tabpanel', { name: '文件', exact: true });await files.getByRole('treeitem',{name:'main.ts',exact:true}).click();await expect(files.getByRole('region',{name:'文件预览',exact:true})).toContainText('count = 1');await page.keyboard.press('Escape')
 await openWorkspace(page, '历史');const history=page.getByRole('tabpanel', { name: '历史', exact: true })
 await history.getByRole('button',{name:'新建分支',exact:true}).click();let dialog=page.getByRole('dialog',{name:'新建分支',exact:true})
 await dialog.getByRole('textbox',{name:'分支名称',exact:true}).fill('topic/from-main');await dialog.getByRole('button',{name:'检查分支',exact:true}).click()
 await expect(dialog.getByRole('button',{name:'创建分支',exact:true})).toBeEnabled();assert.equal(head(),'refs/heads/main');assert.throws(()=>git(['rev-parse','--verify','refs/heads/topic/from-main']))
 await dialog.getByRole('button',{name:'创建分支',exact:true}).click();await dialog.waitFor({state:'hidden'});assert.equal(git(['rev-parse','topic/from-main']).trim(),base);assert.equal(head(),'refs/heads/main')
 await expect(history.getByRole('button',{name:'查看分支 feature',exact:true})).toBeEnabled();await history.getByRole('button',{name:'查看分支 feature',exact:true}).click();await history.getByRole('button',{name:'切换到此分支',exact:true}).click();dialog=page.getByRole('dialog',{name:'切换分支',exact:true})
 await expect(dialog.getByRole('button',{name:'确认切换',exact:true})).toBeEnabled();await expect(dialog.getByRole('region',{name:'分支切换文件',exact:true})).toContainText('new.txt')
 await page.setViewportSize({width:1180,height:800});await page.emulateMedia({colorScheme:'light'});await page.screenshot({path:join(root,`.verification/${prefix}-light.png`),scale:'css',animations:'disabled'})
 await page.emulateMedia({colorScheme:'dark'});await page.screenshot({path:join(root,`.verification/${prefix}-dark.png`),scale:'css',animations:'disabled'})
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:join(root,`.verification/${prefix}-narrow.png`),scale:'css',animations:'disabled'});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
 await page.setViewportSize({width:1180,height:800});await page.emulateMedia({colorScheme:'light'})
 writeFileSync(file,source(7));await dialog.getByRole('button',{name:'确认切换',exact:true}).click();await expect(dialog.getByRole('alert')).toContainText('已变化');assert.equal(head(),'refs/heads/main');assert.equal(readFileSync(file,'utf8'),source(7))
 await dialog.getByRole('button',{name:'重新检查',exact:true}).click();await expect(dialog.getByRole('alert')).toContainText('未提交改动');assert.equal(head(),'refs/heads/main')
 git(['restore','main.ts']);await dialog.getByRole('button',{name:'取消',exact:true}).click();await page.keyboard.press('Escape')
 // An unsaved file in another session sharing this worktree must also block switching.
 await page.getByRole('button',{name:'草稿会话',exact:true}).click();await openWorkspace(page, '文件');files=page.getByRole('tabpanel', { name: '文件', exact: true });await files.getByRole('treeitem',{name:'main.ts',exact:true}).click();await files.getByRole('button',{name:'编辑',exact:true}).click();await files.getByRole('textbox',{name:'代码编辑器',exact:true}).fill(source(99));await page.keyboard.press('Escape')
 await page.getByRole('button',{name:'分支操作验证',exact:true}).click();await openWorkspace(page, '历史');await history.getByRole('button',{name:'查看分支 feature',exact:true}).click();await history.getByRole('button',{name:'切换到此分支',exact:true}).click();dialog=page.getByRole('dialog',{name:'切换分支',exact:true});await expect(dialog.getByRole('alert')).toContainText('未保存');assert.equal(await dialog.getByRole('button',{name:'确认切换',exact:true}).count(),0);assert.equal(head(),'refs/heads/main')
 await dialog.getByRole('button',{name:'取消',exact:true}).click();await page.keyboard.press('Escape');await page.getByRole('button',{name:'草稿会话',exact:true}).click();await openWorkspace(page, '文件');files=page.getByRole('tabpanel', { name: '文件', exact: true });await expect(files.getByRole('textbox',{name:'代码编辑器',exact:true})).toContainText('count = 99');await files.getByRole('button',{name:'放弃修改',exact:true}).click();await page.getByRole('alertdialog').getByRole('button',{name:'放弃修改',exact:true}).click();await page.keyboard.press('Escape')
 await page.getByRole('button',{name:'分支操作验证',exact:true}).click();await openWorkspace(page, '历史');await history.getByRole('button',{name:'查看分支 feature',exact:true}).click();await history.getByRole('button',{name:'切换到此分支',exact:true}).click();dialog=page.getByRole('dialog',{name:'切换分支',exact:true});await expect(dialog.getByRole('button',{name:'确认切换',exact:true})).toBeEnabled();await dialog.getByRole('button',{name:'确认切换',exact:true}).click();await dialog.waitFor({state:'hidden'});await expect(history.getByRole('status').filter({hasText:'已切换'})).toBeVisible();await expect(history.getByRole('button',{name:'刷新历史',exact:true})).toBeEnabled()
 assert.equal(head(),'refs/heads/feature');assert.equal(readFileSync(file,'utf8'),source(2));assert.equal(git(['status','--porcelain=v1']),'');assert.equal((await page.evaluate(id=>window.desktop.session(id),sessions.one.id)).session.baseCommit,base)
 await page.keyboard.press('Escape');await openWorkspace(page, '文件');files=page.getByRole('tabpanel', { name: '文件', exact: true });await expect(files.getByRole('region',{name:'文件预览',exact:true})).toContainText('count = 2');await expect(files.getByRole('treeitem',{name:'new.txt',exact:true})).toBeVisible()
 await page.keyboard.press('Escape');await openWorkspace(page, '改动');await page.getByRole('tabpanel', { name: '改动', exact: true }).getByRole('button',{name:/^main.ts/}).click();await expect(page.getByRole('region',{name:'文件差异',exact:true})).toContainText('+export const count = 2')
 assert.deepEqual(errors,[]);report.passed=true;report.checks=['branch creation review then explicit apply without checkout','pinned source commit','switch previews changed files before apply','external edit invalidates review without overwriting','dirty worktree rejected without stash','unsaved other-session draft blocks switch and is preserved','clean switch succeeds','file cache refreshed and task baseline preserved','desktop/dark/narrow']
}catch(cause){console.error(errors);if(page)await page.screenshot({path:join(root,'.verification/git-branches-failure.png'),scale:'css'}).catch(()=>{});throw cause}
finally{if(app){await app.evaluate(({dialog})=>{dialog.showMessageBoxSync=()=>1}).catch(()=>{});await app.close()}if(pid){try{process.kill(pid,'SIGTERM')}catch{}}for(let i=0;pid&&i<200;i++){try{process.kill(pid,0)}catch{pid=undefined;break};await new Promise(resolve=>setTimeout(resolve,50))}if(pid)throw new Error(`Backend running; retained ${home}`);writeFileSync(join(root,`.verification/${prefix}.json`),JSON.stringify(report,null,2));rmSync(home,{recursive:true,force:true})}
console.log('PASS: actual branch creation/switch, preflight review, stale/dirty/draft protection, file refresh and desktop/dark/narrow.')
