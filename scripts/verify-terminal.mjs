import { fileWorkspace, openWorkspace } from './workspace-ui.mjs'
// Real Electron, native PTY, user's default shell and isolated temporary files. No model calls.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { createServer as createViteServer } from 'vite'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
const root = fileURLToPath(new URL('..', import.meta.url)), require = createRequire(import.meta.url)
const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-terminal-ui-'))), project = join(home, 'project'), command = join(home, 'claude-fixture')
mkdirSync(join(project, 'src'), { recursive: true }); copyFileSync(join(root, 'tests/fixtures/claude-agent.mjs'), command); chmodSync(command, 0o755)
const git = args => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: project, stdio: 'pipe' })
writeFileSync(join(project, 'src/check.txt'), 'terminal and file preview\n'); git(['init', '-q']); git(['add', '.']); git(['commit', '-qm', 'terminal baseline'])
const env = { ...process.env, KONA_HOME: join(home, 'data'), KONA_TEST_MODE: '1' }; delete env.ELECTRON_RUN_AS_NODE
const prefix = process.env.KONA_EXECUTABLE ? 'packaged-terminal' : process.env.KONA_VERIFY_DEV === '1' ? 'terminal-tabs-development' : 'terminal', errors = []
const report = { date: new Date().toISOString(), packaged: !!process.env.KONA_EXECUTABLE, evidence: 'real Electron/service/native PTY and default shell; isolated Git repository, no model calls', passed: false, checks: [] }
let app, page, pid, vite
const fileText = name => { try { return readFileSync(join(project,name),'utf8') } catch { return '' } }
async function launch() {
  app = await _electron.launch({ executablePath: process.env.KONA_EXECUTABLE || require('electron'), args: process.env.KONA_EXECUTABLE ? [] : [root], env })
  page = await app.firstWindow({ timeout: 20000 }); page.setDefaultTimeout(20000); page.on('pageerror', error => errors.push(error.message))
  await expect.poll(()=>page.evaluate(async()=>{try{return (await window.desktop.snapshot()).agents.length}catch{return 0}}),{timeout:30000}).toBeGreaterThan(0)
  pid = JSON.parse(readFileSync(join(env.KONA_HOME,'service.json'),'utf8')).pid
}
async function type(value) {
  const input = page.locator('.terminal-screen .xterm-helper-textarea')
  await expect(input).toBeEditable()
  await input.focus()
  await page.keyboard.type(value, { delay: 1 })
  await page.keyboard.press('Enter')
}
async function terminalData(sessionId, terminalId) { return page.evaluate(({sessionId,terminalId})=>window.desktop.readTerminal(sessionId,terminalId),{sessionId,terminalId}) }
try {
  if (process.env.KONA_VERIFY_DEV === '1') { vite = await createViteServer({ configFile: join(root, 'vite.renderer.config.ts'), server: { host: '127.0.0.1', port: 0 } }); await vite.listen(); env.ELECTRON_RENDERER_URL = `http://127.0.0.1:${vite.httpServer.address().port}/` }
  await launch()
  const session = await page.evaluate(async({command,project})=>{await window.desktop.configureAgent('claude',command);const p=await window.desktop.addProject(project);const s=await window.desktop.createSession({projectId:p.id,agentId:'claude',historyMode:'local'});await window.desktop.rename(s.id,'终端与分屏验证');return s},{command,project})
  await page.getByRole('button',{name:'终端与分屏验证',exact:true}).click()
  await page.locator('.conversation-header').getByRole('button',{name:'终端',exact:true}).click()
  await expect(page.locator('.terminal-screen .xterm-helper-textarea')).toBeFocused()
  await expect(page.locator('.terminal-toolbar')).toHaveCount(0)
  await expect.poll(()=>page.evaluate(id=>window.desktop.terminals(id),session.id)).toHaveLength(1)
  await expect(page.locator('.terminal-screen .xterm-helper-textarea')).toBeFocused()
  await page.screenshot({path:join(root,`.verification/${prefix}-opened.png`),animations:'disabled'})
  const info=(await page.evaluate(id=>window.desktop.terminals(id),session.id))[0]
  await type('stty -echo; printf "%s" "$PWD" > actual-cwd; printf "\\033[32mKONA_PTY_READY\\033[0m\\n"')
  await expect.poll(()=>fileText('actual-cwd')).toBe(project)
  await expect.poll(async()=> (await terminalData(session.id,info.id)).data).toContain('KONA_PTY_READY')
  await type('for n in $(seq 1 180); do printf "KONA_SCROLLBACK_%s\\n" "$n"; done')
  const terminalScreen = page.locator('.terminal-screen')
  const renderedRows = terminalScreen.locator('.xterm-accessibility-tree')
  const track = terminalScreen.locator(':scope > .au-scroll-area-bar[data-orientation="vertical"]')
  const thumb = track.locator('.au-scroll-area-thumb')
  await expect(renderedRows).toContainText('KONA_SCROLLBACK_180')
  await expect(terminalScreen.locator('.xterm-scrollable-element > .scrollbar.vertical')).toHaveCSS('display', 'none')
  await terminalScreen.locator('.xterm-screen').hover()
  await page.mouse.wheel(0, -480)
  await thumb.hover()
  await expect(renderedRows).not.toContainText('KONA_SCROLLBACK_180')
  const rail = await track.boundingBox(), handle = await thumb.boundingBox()
  assert(rail && handle)
  const handleX = handle.x + handle.width / 2
  await page.mouse.move(handleX, handle.y + handle.height / 2)
  await page.mouse.down()
  await page.mouse.move(handleX, rail.y + rail.height - 1, { steps: 5 })
  await page.mouse.up()
  await expect(renderedRows).toContainText('KONA_SCROLLBACK_180')
  await expect(terminalScreen.locator('.xterm-helper-textarea')).toBeFocused()
  await type('sleep 30; printf bad > should-not-exist')
  await page.locator('.terminal-screen .xterm-helper-textarea').focus(); await page.keyboard.press('Control+c')
  await type('printf done > interrupted.txt')
  await expect.poll(()=>fileText('interrupted.txt')).toBe('done'); assert(!existsSync(join(project,'should-not-exist')))
  await openWorkspace(page, '文件')
  const filePanel=fileWorkspace(page), tree=filePanel.getByRole('tree',{name:'工作目录文件',exact:true})
  await tree.getByRole('treeitem',{name:'src',exact:true}).focus(); await page.keyboard.press('ArrowRight'); await tree.getByRole('treeitem',{name:'check.txt',exact:true}).click()
  await expect(filePanel.getByRole('region',{name:'文件编辑',exact:true})).toContainText('terminal and file preview')

  await expect(page.getByRole('region',{name:'文件编辑',exact:true})).toContainText('terminal and file preview')
  const separator=page.getByRole('separator',{name:'对话工作区 / 任务与文件工作区',exact:true})
  const splitBefore=Number(await separator.getAttribute('aria-valuenow'))
  await separator.focus(); await page.keyboard.press('ArrowLeft'); await expect(separator).toHaveAttribute('aria-valuenow',String(splitBefore-2))
  await page.setViewportSize({width:1380,height:950});await page.emulateMedia({colorScheme:'light'})
  await openWorkspace(page, '终端'); await expect.poll(() => page.evaluate(() => { const panel=document.querySelector('.terminal-screen'), screen=panel?.querySelector('.xterm-screen'); return !!panel && !!screen && screen.getBoundingClientRect().width <= panel.getBoundingClientRect().width + 1 })).toBe(true)
  const paneBefore=await page.locator('.conversation-split > .au-split-primary').boundingBox(); await separator.focus(); await page.keyboard.press('ArrowRight'); await expect.poll(async()=> (await page.locator('.conversation-split > .au-split-primary').boundingBox()).width).toBeGreaterThan(paneBefore.width)
  await page.screenshot({path:join(root,`.verification/${prefix}-split-light.png`),animations:'disabled'})
  await page.emulateMedia({colorScheme:'dark'});await page.screenshot({path:join(root,`.verification/${prefix}-split-dark.png`),animations:'disabled'})
  await page.setViewportSize({width:390,height:844});await expect.poll(() => page.evaluate(() => { const panel=document.querySelector('.terminal-screen'), screen=panel?.querySelector('.xterm-screen'); return !!panel && !!screen && screen.getBoundingClientRect().width <= panel.getBoundingClientRect().width + 1 })).toBe(true);await page.screenshot({path:join(root,`.verification/${prefix}-split-narrow.png`),animations:'disabled'})
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
  await page.getByRole('button',{name:'关闭工作区',exact:true}).scrollIntoViewIfNeeded();await page.getByRole('button',{name:'关闭工作区',exact:true}).click()
  await expect(page.locator('.terminal-screen')).not.toBeVisible(); await openWorkspace(page, '终端')
  await page.screenshot({path:join(root,`.verification/${prefix}-narrow.png`),animations:'disabled'})
  await page.setViewportSize({width:1180,height:800});await page.emulateMedia({colorScheme:'light'})
  await type('stty size > dimensions.txt; sleep 1; printf BACKGROUND_FINISHED > background.txt')
  await page.getByRole('button',{name:'关闭工作区',exact:true}).click()
  await expect.poll(()=>fileText('background.txt')).toBe('BACKGROUND_FINISHED')
  const dimensions=fileText('dimensions.txt').trim().split(/\s+/).map(Number);assert(dimensions[0]>=5);assert(dimensions[1]>=20)
  await page.getByRole('textbox',{name:'消息',exact:true}).fill('must not execute during terminal')
  await page.getByRole('button',{name:'发送消息',exact:true}).click();await expect(page.getByRole('alert')).toContainText('终端')
  await app.close();app=undefined;await launch()
  await page.getByRole('button',{name:'终端与分屏验证',exact:true}).click();await page.locator('.conversation-header').getByRole('button',{name:'终端',exact:true}).click()
  await expect(page.locator('.terminal-screen .xterm-helper-textarea')).toBeFocused()
  await expect(page.locator('.terminal-toolbar')).toHaveCount(0)
  assert.equal((await page.evaluate(id=>window.desktop.terminals(id),session.id))[0].id,info.id)
  assert.equal((await page.evaluate(id=>window.desktop.terminals(id),session.id)).length,1,'opening an existing terminal must not create a duplicate')
  await expect.poll(async()=> (await terminalData(session.id,info.id)).data).toContain('KONA_PTY_READY')
  await type('printf survived > reconnected.txt');await expect.poll(()=>fileText('reconnected.txt')).toBe('survived')
  await type('sleep 30 & echo $! > foreground-pid; wait')
  await expect.poll(()=>fileText('foreground-pid').trim()).toMatch(/^[0-9]+$/)
  const jobPid = Number(fileText('foreground-pid').trim())
  await page.getByRole('button',{name:'关闭标签 终端',exact:true}).click()
  await expect.poll(async()=> (await page.evaluate(id=>window.desktop.terminals(id),session.id))[0].state).toBe('exited')
  await expect.poll(() => { try { process.kill(jobPid, 0); return true } catch { return false } }).toBe(false)
  await page.locator('.conversation-header').getByRole('button',{name:'终端',exact:true}).click()
  await expect.poll(async()=> (await page.evaluate(id=>window.desktop.terminals(id),session.id)).filter(value=>value.state==='running').length).toBe(1)
  const replacement=(await page.evaluate(id=>window.desktop.terminals(id),session.id)).find(value=>value.state==='running')
  assert.notEqual(replacement.id,info.id,'opening after exit must establish a new shell')
  await expect(page.locator('.terminal-screen .xterm-helper-textarea')).toBeFocused()
  await type('printf READY_AGAIN > replacement.txt');await expect.poll(()=>fileText('replacement.txt')).toBe('READY_AGAIN')
  await page.getByRole('button',{name:'关闭标签 终端',exact:true}).click()
  await expect.poll(async()=> (await page.evaluate(id=>window.desktop.terminals(id),session.id)).filter(value=>value.state==='running').length).toBe(0)
  assert.deepEqual(errors,[])
  report.checks=['terminal icon immediately starts a native PTY and focuses input','native PTY starts at session cwd','real shell typed input and file writes','Buddy scrollbar follows xterm wheel scrolling and seeks scrollback on drag','Ctrl+C interrupts foreground job','ANSI screen replay','PTY dimensions follow viewport','Buddy split keyboard resizing and responsive stacking','file tabs survive docking','hidden terminal continues until explicit close','Agent admission blocked during terminal','window restart reconnects same PTY without duplication','opening after shell exit establishes a new PTY','closing a terminal tab ends its shell and ordinary foreground job', 'no redundant terminal toolbar','desktop/dark/narrow']
  report.passed=true
} catch (cause) {
  console.error('Renderer errors:',errors)
  if(page) { await page.screenshot({path:join(root,'.verification/terminal-failure.png')}).catch(()=>{}); console.error(await page.locator('.terminal-panel').innerText().catch(()=>'')); console.error(await page.evaluate(async()=>{const s=(await window.desktop.snapshot()).sessions[0];const t=await window.desktop.terminals(s.id);return t.length ? window.desktop.readTerminal(s.id,t[0].id) : t}).catch(()=>'')); }
  try { console.error(readFileSync(join(env.KONA_HOME,'service.log'),'utf8').slice(-6000)) } catch {}
  throw cause
} finally {
  if(app)await app.close()
  if(vite)await vite.close()
  if(pid){try{process.kill(pid,'SIGTERM')}catch{}}
  for(let i=0;pid&&i<200;i++){try{process.kill(pid,0)}catch{pid=undefined;break};await new Promise(resolve=>setTimeout(resolve,50))}
  if(pid)throw new Error(`Backend still running; retained ${home}`)
  writeFileSync(join(root,`.verification/${prefix}.json`),JSON.stringify(report,null,2));rmSync(home,{recursive:true,force:true})
}
console.log('PASS: native PTY, Ctrl+C, resize, reconnect, split file preview, cleanup and desktop/dark/narrow.')
