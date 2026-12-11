import { fileWorkspace, openWorkspace } from './workspace-ui.mjs'
// Actual Electron/preload/service/Git/files. No model requests.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('..',import.meta.url)),require=createRequire(import.meta.url)
const home=realpathSync(mkdtempSync(join(tmpdir(),'kona-editor-ui-'))),project=join(home,'project'),command=join(home,'claude')
mkdirSync(project);copyFileSync(join(root,'tests/fixtures/claude-agent.mjs'),command);chmodSync(command,0o755)
const git=args=>execFileSync('git',['-c','core.hooksPath=/dev/null','-c','user.name=Kona Test','-c','user.email=test@example.invalid','-c','commit.gpgsign=false',...args],{cwd:project,stdio:'pipe',encoding:'utf8'})
const source='export const count = 1\nexport function title() { return "hello" }\n',path=join(project,'main.ts')
const crlf='\ufeffconst answer = 1\r\nconst label = \"中文\"'
const many=Array.from({length:6001},(_,i)=>`line_${i+1}`).join('\n')
writeFileSync(join(project,'crlf.ts'),crlf);writeFileSync(join(project,'many.txt'),many)
writeFileSync(path,source);writeFileSync(join(project,'README.md'),'# Test\n');git(['init','-q']);git(['add','.']);git(['commit','-qm','baseline'])
writeFileSync(path,source.replace('= 1','= 2'));git(['add','main.ts']);writeFileSync(path,source.replace('= 1','= 3'))
const env={...process.env,KONA_HOME:join(home,'data'),KONA_TEST_MODE:'1'};delete env.ELECTRON_RUN_AS_NODE
const prefix=process.env.KONA_EXECUTABLE?'packaged-editor':'editor',errors=[]
const report={date:new Date().toISOString(),packaged:!!process.env.KONA_EXECUTABLE,evidence:'real Electron/CodeMirror/preload/service/Git; no model requests',passed:false,checks:[]}
let app,page,pid
async function launch(){app=await _electron.launch({executablePath:process.env.KONA_EXECUTABLE||require('electron'),args:process.env.KONA_EXECUTABLE?[]:[root],env});page=await app.firstWindow({timeout:20000});page.setDefaultTimeout(15000);page.on('pageerror',error=>errors.push(error.message));await expect.poll(()=>page.evaluate(async()=>{try{return(await window.desktop.snapshot()).agents.length}catch{return 0}}),{timeout:30000}).toBeGreaterThan(0);pid=JSON.parse(readFileSync(join(env.KONA_HOME,'service.json'),'utf8')).pid}
async function selectFile(){await openWorkspace(page, '文件');const panel=fileWorkspace(page);await panel.getByRole('treeitem',{name:'main.ts',exact:true}).click();return panel}
try{
 await launch()
 const sessions=await page.evaluate(async({command,project})=>{await window.desktop.configureAgent('claude',command);const p=await window.desktop.addProject(project);const one=await window.desktop.createSession({projectId:p.id,agentId:'claude',historyMode:'local'}),two=await window.desktop.createSession({projectId:p.id,agentId:'claude',historyMode:'local'});await window.desktop.rename(one.id,'编辑器验证');await window.desktop.rename(two.id,'另一个会话');return{one,two}},{command,project})
 await page.getByRole('button',{name:'编辑器验证',exact:true}).click()
 let panel=await selectFile()
 await expect(panel.getByRole('region',{name:'文件编辑',exact:true})).toContainText('count = 3')
 await expect.poll(()=>panel.locator('.cm-line span[style], .cm-line span[class]').count()).toBeGreaterThan(0)
 const editor=()=>page.getByRole('textbox',{name:'代码编辑器',exact:true})
 await expect(editor()).toBeFocused()
 await expect(editor()).toHaveAttribute('contenteditable','true')
 await expect(panel.getByRole('button',{name:'编辑',exact:true})).toHaveCount(0)
 await editor().fill(source.replace('= 1','= 4'))
 await expect(panel.getByRole('button',{name:'保存文件',exact:true})).toBeEnabled()
 assert.equal(readFileSync(path,'utf8'),source.replace('= 1','= 3'))
 await editor().press('Meta+s')
 await expect.poll(()=>readFileSync(path,'utf8')).toBe(source.replace('= 1','= 4'))
 await expect(panel.getByRole('button',{name:'保存文件',exact:true})).toBeHidden()
 assert.equal(git(['show',':main.ts']),source.replace('= 1','= 2'));assert.equal(git(['show','HEAD:main.ts']),source)
 await editor().click();await editor().press('Meta+ArrowDown');await page.keyboard.type('// unsaved')
 await editor().press('Meta+z');await expect(editor()).not.toContainText('// unsaved');await editor().press('Meta+Shift+z');await expect(editor()).toContainText('// unsaved')
 await panel.getByRole('treeitem',{name:'README.md',exact:true}).click()
 await expect(editor()).toBeFocused()
 await editor().fill('# Markdown 草稿')
 await panel.getByRole('button',{name:'预览 Markdown',exact:true}).click()
 await expect(panel.getByRole('heading',{name:'Markdown 草稿',exact:true})).toBeVisible()
 assert.equal(readFileSync(join(project,'README.md'),'utf8'),'# Test\n')
 await panel.getByRole('button',{name:'查看源码',exact:true}).click()
 await editor().press('Meta+z');await expect(editor()).toContainText('# Test')
 await panel.getByRole('tab',{name:'main.ts',exact:true}).click();await expect(editor()).toContainText('// unsaved')
 await panel.getByRole('button',{name:'关闭文件 main.ts',exact:true}).click()
 await page.getByRole('alertdialog',{name:'放弃未保存的修改？',exact:true}).getByRole('button',{name:'继续编辑',exact:true}).click();await expect(editor()).toContainText('// unsaved')
 await page.keyboard.press('Escape');await page.getByRole('button',{name:'另一个会话',exact:true}).click();await selectFile();await expect(page.getByRole('region',{name:'文件编辑',exact:true})).not.toContainText('// unsaved')
 await page.keyboard.press('Escape');await page.getByRole('button',{name:'编辑器验证',exact:true}).click();panel=await selectFile();await expect(editor()).toContainText('// unsaved')
 await expect(editor()).toContainText('// unsaved')
 await page.getByRole('button',{name:'关闭工作区',exact:true}).click();panel=await selectFile();await expect(editor()).toContainText('// unsaved')
 await panel.getByRole('button',{name:'查找',exact:true}).click();await expect(panel.locator('.cm-search')).toBeVisible();await panel.locator('.cm-search input[name="search"]').fill('count');await panel.locator('.cm-search input[name="search"]').press('Enter');await expect(panel.locator('.cm-searchMatch')).toHaveCount(1);await panel.locator('.cm-search button[name="close"]').click()
 await page.setViewportSize({width:1180,height:800});await page.emulateMedia({colorScheme:'light'});await page.screenshot({path:join(root,`.verification/${prefix}-light.png`),animations:'disabled',scale:'css'})
 await page.emulateMedia({colorScheme:'dark'});await page.screenshot({path:join(root,`.verification/${prefix}-dark.png`),animations:'disabled',scale:'css'})
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:join(root,`.verification/${prefix}-narrow.png`),animations:'disabled',scale:'css'});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
 await page.setViewportSize({width:1180,height:800});await page.emulateMedia({colorScheme:'light'})
 const external='export const count = 9\nexport const external = true\n';writeFileSync(path,external)
 await panel.getByRole('button',{name:'保存文件',exact:true}).click();await expect(panel.getByRole('alert')).toContainText('外部修改')
 assert.equal(readFileSync(path,'utf8'),external);await expect(editor()).toContainText('// unsaved');await expect(panel.getByRole('region',{name:'磁盘版本',exact:true})).toContainText('external = true')
 const merged=external+'// merged from my draft\n';await editor().fill(merged)
 await panel.getByRole('button',{name:'已合并，更新基准',exact:true}).click();assert.equal(readFileSync(path,'utf8'),external)
 await panel.getByRole('button',{name:'保存文件',exact:true}).click();await expect.poll(()=>readFileSync(path,'utf8')).toBe(merged)
 await editor().fill(merged+'// unsaved close test\n')
 // Stub only the native confirmation's answer, exercise Electron's actual close event.
 await app.evaluate(({dialog})=>{globalThis.editorOriginalDialog=dialog.showMessageBoxSync;dialog.showMessageBoxSync=()=>0})
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].close())
 await expect(editor()).toContainText('unsaved close test')
 assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().length),1)
 await panel.getByRole('button',{name:'放弃修改',exact:true}).click();await page.getByRole('alertdialog').getByRole('button',{name:'放弃修改',exact:true}).click()
 await expect(panel.getByRole('region',{name:'文件编辑',exact:true})).toContainText('merged from my draft');assert.equal(readFileSync(path,'utf8'),merged)
 await panel.getByRole('treeitem',{name:'crlf.ts',exact:true}).click()
 await editor().click();await editor().press('Meta+ArrowDown');await page.keyboard.type('0');await editor().press('Meta+s')
 await expect.poll(()=>readFileSync(join(project,'crlf.ts'),'utf8')).toBe(crlf+'0')
 await expect(panel.getByRole('button',{name:'保存文件',exact:true})).toBeHidden()
 await panel.getByRole('treeitem',{name:'many.txt',exact:true}).click();await editor().click();await editor().press('Meta+ArrowDown');await page.keyboard.type('_edited');await editor().press('Meta+s')
 await expect.poll(()=>readFileSync(join(project,'many.txt'),'utf8')).toBe(many+'_edited')
 await expect(panel.getByRole('button',{name:'保存文件',exact:true})).toBeHidden()
 await app.evaluate(({dialog})=>{dialog.showMessageBoxSync=globalThis.editorOriginalDialog})
 const saved=await page.evaluate(()=>localStorage.getItem('kona.files'));assert(!saved.includes('merged from my draft'));assert.equal((await page.evaluate(id=>window.desktop.session(id),sessions.one.id)).items.length,0)
 await page.keyboard.press('Escape');await openWorkspace(page, '改动');await page.getByRole('tabpanel', { name: '变更', exact: true }).getByRole('treeitem',{name:'main.ts',exact:true}).click();await expect(page.getByRole('region',{name:'文件差异',exact:true})).toContainText('merged from my draft')
 assert.deepEqual(errors,[])
 report.checks=['direct editing and syntax highlighting','Cmd+S writes actual file without touching Git index','CRLF BOM and no-final-newline survive actual editor save','6001-line file saves without truncation','undo redo and file search','draft survives tabs sessions and docking','dirty tab close cancel','external conflict retains disk and draft','explicit merge/rebase then save','native window close canceled with dirty draft','discard only affects draft','no body storage or model call','saved edit visible in task diff','desktop/dark/narrow'];report.passed=true
}catch(cause){console.error(errors);if(page)await page.screenshot({path:join(root,'.verification/editor-failure.png')}).catch(()=>{});throw cause}
finally{
 if(app){await app.evaluate(({dialog})=>{dialog.showMessageBoxSync=()=>1}).catch(()=>{});await app.close()}
 if(pid){try{process.kill(pid,'SIGTERM')}catch{}}
 for(let i=0;pid&&i<200;i++){try{process.kill(pid,0)}catch{pid=undefined;break};await new Promise(resolve=>setTimeout(resolve,50))}
 if(pid)throw new Error(`Backend still running; retained ${home}`)
 writeFileSync(join(root,`.verification/${prefix}.json`),JSON.stringify(report,null,2));rmSync(home,{recursive:true,force:true})
}
console.log('PASS: real editor/save/conflict, draft retention, close protection, unchanged Git index and desktop/dark/narrow.')
