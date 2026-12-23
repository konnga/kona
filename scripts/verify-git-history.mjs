import { openWorkspace } from './workspace-ui.mjs'
// Real Electron/backend and local Git history. No model or network requests.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('..',import.meta.url)),require=createRequire(import.meta.url)
const home=realpathSync(mkdtempSync(join(tmpdir(),'kona-history-ui-'))),project=join(home,'project'),command=join(home,'claude')
mkdirSync(project);copyFileSync(join(root,'tests/fixtures/claude-agent.mjs'),command);chmodSync(command,0o755)
const git=(args,input)=>execFileSync('git',['--literal-pathspecs','-c','core.hooksPath=/dev/null','-c','user.name=Kona History Test','-c','user.email=history@example.invalid','-c','commit.gpgsign=false',...args],{cwd:project,stdio:'pipe',encoding:'utf8',env:{...process.env,GIT_OPTIONAL_LOCKS:'0',GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_SYSTEM:'/dev/null'},...(input===undefined?{}:{input})})
const file=join(project,'main.ts'),source=value=>`export const count = ${value}\n`
git(['init','-qb','main']);writeFileSync(file,source(1));git(['add','.']);git(['commit','-qm','Initial project']);const initial=git(['rev-parse','HEAD']).trim()
writeFileSync(file,source(2));git(['commit','-qam','Update count to two']);const a=git(['rev-parse','HEAD']).trim()
git(['checkout','-qb','feature/review']);writeFileSync(join(project,'feature.txt'),'feature result\n');git(['add','.']);git(['commit','-qm','Feature work']);const feature=git(['rev-parse','HEAD']).trim()
git(['checkout','-q','main']);writeFileSync(file,source(3));git(['commit','-qam','Update count to three','-m','Historical body <script>window.HISTORY_XSS=true</script>']);const b=git(['rev-parse','HEAD']).trim()
const tree=git(['rev-parse','HEAD^{tree}']).trim();let tip=b
for(let i=0;i<53;i++)tip=git(['commit-tree',tree,'-p',tip],`Pagination record ${i}\n`).trim()
git(['update-ref','refs/heads/main',tip]);git(['merge','--no-ff','feature/review','-m','Merge feature review']);const merged=git(['rev-parse','HEAD']).trim()
git(['update-ref','refs/remotes/origin/main',a]);git(['config','remote.origin.fetch','+refs/heads/*:refs/remotes/origin/*']);git(['config','branch.main.remote','origin']);git(['config','branch.main.merge','refs/heads/main'])
const worktree=join(home,'other-worktree');git(['worktree','add',worktree,'feature/review'])
writeFileSync(file,source(4));git(['add','main.ts']);writeFileSync(file,source(5))
const index=readFileSync(join(project,'.git/index')),status=git(['status','--porcelain=v1','-z'])
const env={...process.env,KONA_HOME:join(home,'data'),KONA_TEST_MODE:'1'};delete env.ELECTRON_RUN_AS_NODE
const prefix=process.env.KONA_EXECUTABLE?'packaged-git-history':'git-history',errors=[]
const report={date:new Date().toISOString(),packaged:!!process.env.KONA_EXECUTABLE,evidence:'real Electron/preload/service and isolated Git repository; no model or remote requests',passed:false,checks:[]}
let app,page,pid
try{
 app=await _electron.launch({executablePath:process.env.KONA_EXECUTABLE||require('electron'),args:process.env.KONA_EXECUTABLE?[]:[root],env});page=await app.firstWindow({timeout:20000});page.setDefaultTimeout(15000);page.on('pageerror',error=>errors.push(error.message))
 await expect.poll(()=>page.evaluate(async()=>{try{return(await window.desktop.snapshot()).agents.length}catch{return 0}}),{timeout:30000}).toBeGreaterThan(0);pid=JSON.parse(readFileSync(join(env.KONA_HOME,'service.json'),'utf8')).pid
 const session=await page.evaluate(async({command,project})=>{await window.desktop.configureAgent('claude',command);const p=await window.desktop.addProject(project);const s=await window.desktop.createSession({projectId:p.id,agentId:'claude',historyMode:'local'});await window.desktop.rename(s.id,'Git 历史验证');return s},{command,project})
 await page.getByRole('button',{name:'Git 历史验证',exact:true}).click();await openWorkspace(page, '历史')
 const panel=page.getByRole('tabpanel', { name: '历史', exact: true }),list=panel.getByRole('region',{name:'提交历史',exact:true}),detail=panel.getByRole('region',{name:'提交详情',exact:true})
 await expect(list.getByRole('button')).toHaveCount(50);await expect(panel.getByRole('button',{name:'查看分支 feature/review',exact:true})).toContainText('worktree')
 await expect(panel.locator('.history-branch-detail')).toContainText('领先 56 / 落后 0')
 await panel.getByRole('button',{name:'加载更早提交',exact:true}).click();await expect(list.getByRole('button')).toHaveCount(58)
 await list.getByRole('button',{name:`查看提交 ${merged.slice(0,12)} Merge feature review`,exact:true}).click()
 await detail.getByRole('button',{name:'查看历史文件 feature.txt',exact:true}).waitFor()
 await detail.getByRole('combobox',{name:'比较父提交',exact:true}).click();await page.getByRole('option',{name:`父提交 2 · ${feature.slice(0,12)}`,exact:true}).click()
 await detail.getByRole('button',{name:'查看历史文件 main.ts',exact:true}).click();await expect(detail.getByRole('region',{name:'历史文件差异',exact:true})).toContainText('+export const count = 3')
 const search=panel.getByRole('searchbox',{name:'搜索提交说明',exact:true})
 await search.fill('Update count');await search.press('Enter');await expect(list.getByRole('button')).toHaveCount(2)
 await list.getByRole('button',{name:`查看提交 ${b.slice(0,12)} Update count to three`,exact:true}).click();await detail.getByRole('button',{name:'完整提交说明',exact:true}).click();await expect(detail).toContainText('<script>window.HISTORY_XSS=true</script>');assert.equal(await page.evaluate(()=>window.HISTORY_XSS),undefined)
 await detail.getByRole('button',{name:'查看历史文件 main.ts',exact:true}).click();await expect(detail.getByRole('region',{name:'历史文件差异',exact:true})).toContainText('+export const count = 3');await expect(detail.getByRole('region',{name:'历史文件差异',exact:true})).not.toContainText('count = 5')
 await page.setViewportSize({width:1380,height:1000});await page.emulateMedia({colorScheme:'light'});await page.screenshot({path:join(root,`.verification/${prefix}-light.png`),animations:'disabled',scale:'css'})
 await page.emulateMedia({colorScheme:'dark'});await page.screenshot({path:join(root,`.verification/${prefix}-dark.png`),animations:'disabled',scale:'css'})
 await page.setViewportSize({width:390,height:844});await detail.getByRole('button',{name:'查看历史文件 main.ts',exact:true}).scrollIntoViewIfNeeded();await page.screenshot({path:join(root,`.verification/${prefix}-narrow.png`),animations:'disabled',scale:'css'});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
 await page.setViewportSize({width:1380,height:1000});await page.emulateMedia({colorScheme:'light'})
 await panel.locator('.git-toolbar').scrollIntoViewIfNeeded();await page.screenshot({path:join(root,`.verification/${prefix}-overview.png`),animations:'disabled',scale:'css'})
 await list.getByRole('button',{name:`查看提交 ${a.slice(0,12)} Update count to two`,exact:true}).click();await detail.getByRole('button',{name:'设为比较起点',exact:true}).click()
 await list.getByRole('button',{name:`查看提交 ${b.slice(0,12)} Update count to three`,exact:true}).click();await detail.getByRole('button',{name:'查看历史文件 main.ts',exact:true}).click();await expect(detail.locator('.history-comparison-basis')).toContainText(a.slice(0,12))
 await detail.getByRole('button',{name:'此文件历史',exact:true}).click();await expect(panel.getByRole('textbox',{name:'历史文件路径',exact:true})).toHaveValue('main.ts');await expect(list.getByRole('button')).toHaveCount(2)
 await panel.getByRole('button',{name:'取消比较',exact:true}).click();await search.fill('');await panel.getByRole('button',{name:'查询历史',exact:true}).click();await expect(list.getByRole('button')).toHaveCount(3)
 await list.getByRole('button',{name:`查看提交 ${initial.slice(0,12)} Initial project`,exact:true}).click();await expect(detail.locator('.history-comparison-basis')).toContainText('空版本');await detail.getByRole('button',{name:'查看历史文件 main.ts',exact:true}).click();await expect(detail.getByRole('region',{name:'历史文件差异',exact:true})).toContainText('+export const count = 1')
 await panel.getByRole('button',{name:'清除路径',exact:true}).click();await expect(list.getByRole('button')).toHaveCount(50)
 await panel.getByRole('button',{name:'查看分支 origin/main',exact:true}).click();await expect(list.getByRole('button')).toHaveCount(2)
 await panel.getByRole('button',{name:'查看分支 feature/review',exact:true}).click();await expect(panel.locator('.history-branch-detail')).toContainText(worktree);await expect(list.getByRole('button')).toHaveCount(3)
 await panel.getByRole('textbox',{name:'历史文件路径',exact:true}).fill('../outside');await panel.getByRole('button',{name:'查询历史',exact:true}).click();await expect(panel.getByRole('alert')).toContainText('路径无效')
 await panel.getByRole('textbox',{name:'历史文件路径',exact:true}).fill('');await panel.getByRole('button',{name:'查询历史',exact:true}).click();await expect(list.getByRole('button')).toHaveCount(3)
 git(['update-ref','refs/remotes/origin/main',b]);await page.evaluate(()=>window.dispatchEvent(new Event('focus')))
 await expect(panel.getByRole('status')).toContainText('分支或历史已变化');await expect(panel.getByRole('button',{name:'查询历史',exact:true})).toBeDisabled()
 await panel.getByRole('button',{name:'刷新历史',exact:true}).click();await expect(panel.getByRole('button',{name:'查询历史',exact:true})).toBeEnabled()
 assert.equal(git(['symbolic-ref','HEAD']).trim(),'refs/heads/main');assert.equal(git(['rev-parse','HEAD']).trim(),merged);assert.equal(git(['status','--porcelain=v1','-z']),status);assert(index.equals(readFileSync(join(project,'.git/index'))));assert.equal(readFileSync(file,'utf8'),source(5));assert.equal((await page.evaluate(id=>window.desktop.session(id),session.id)).session.baseCommit,merged)
 assert.deepEqual(errors,[]);report.passed=true;report.checks=['local/remote branch browser and tracking','worktree occupancy','pagination and commit message search','full commit message displayed as text','explicit merge parent selection','two immutable commit comparison','file history and root commit diff','remote/feature browsing without checkout','external ref move flagged stale','HEAD/index/worktree/task baseline unchanged','desktop/dark/narrow']
}catch(cause){console.error(errors);if(page)await page.screenshot({path:join(root,'.verification/git-history-failure.png'),scale:'css'}).catch(()=>{});throw cause}
finally{if(app)await app.close();if(pid){try{process.kill(pid,'SIGTERM')}catch{}}for(let i=0;pid&&i<200;i++){try{process.kill(pid,0)}catch{pid=undefined;break};await new Promise(resolve=>setTimeout(resolve,50))}if(pid)throw new Error(`Backend running; retained ${home}`);writeFileSync(join(root,`.verification/${prefix}.json`),JSON.stringify(report,null,2));rmSync(home,{recursive:true,force:true})}
console.log('PASS: real Git branches, tracking, worktrees, paginated history, merge parents, immutable comparison and read-only desktop/dark/narrow.')
