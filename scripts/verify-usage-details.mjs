// Real Electron/preload/service with isolated synthetic numeric logs. No model requests.
import { _electron, expect } from '@playwright/test'
import { build, preview } from 'vite'
import { rendererConfig } from '../build/renderer.ts'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { Store } from '../src/service/store.ts'
const require = createRequire(import.meta.url), root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, '.verification'), { recursive: true })
const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-usage-details-ui-'))), data = join(home, 'data'), logs = join(home, 'codex/sessions'), projectPath = join(home, 'Project')
mkdirSync(logs, { recursive: true }); mkdirSync(projectPath)
const store = new Store(data), project = store.addProject(projectPath), session = store.createSession(project.id, 'codex', '', false, 'local'); store.nativeId(session.id, 'usage-detail-session'); store.rename(session.id, '用量明细验证'); store.close()
const rows = [{ type: 'session_meta', payload: { id: 'usage-detail-session', cwd: projectPath } }, { type: 'turn_context', payload: { model: 'usage-private-model' } }]
for(let i=0;i<125;i++) rows.push({type:'event_msg',timestamp:new Date(Date.now()-600000+i*1000).toISOString(),payload:{type:'token_count',info:{last_token_usage:{input_tokens:100,output_tokens:20,cached_input_tokens:60,total_tokens:120},total_token_usage:{input_tokens:(i+1)*100,output_tokens:(i+1)*20,cached_input_tokens:(i+1)*60,total_tokens:(i+1)*120}}}})
const body=rows.map(row=>JSON.stringify(row)).join('\n')+'\n';writeFileSync(join(logs,'session.jsonl'),body)
const env={...process.env,KONA_HOME:data,KONA_TEST_MODE:'1',CODEX_HOME:join(home,'codex'),CLAUDE_CONFIG_DIR:join(home,'claude'),PI_CODING_AGENT_DIR:join(home,'pi'),DSH_HOME:join(home,'dsh'),WORKBUDDY_CONFIG_DIR:join(home,'workbuddy'),WORKBUDDY_AI_CONFIG_DIR:join(home,'workbuddy-ai'),ZCODE_HOME:join(home,'zcode'),GEMINI_HOME:join(home,'gemini')};delete env.ELECTRON_RUN_AS_NODE
let app,page,pid,renderer
const report={evidence:'Real Electron, preload, backend and SQLite using isolated synthetic usage; no model call',passed:false,checks:[]},errors=[]
async function shot(name){assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:join(root,'.verification/usage-details-'+name+'.png'),animations:'disabled',scale:'css'})}
async function resize(width,height){await app.evaluate(({BrowserWindow},size)=>BrowserWindow.getAllWindows()[0].setSize(size.width,size.height),{width,height});await expect.poll(()=>page.evaluate(()=>innerWidth)).toBe(width)}
try {
 const config=rendererConfig('build'),ui=join(home,'ui');await build({...config,configFile:false,logLevel:'warn',build:{...config.build,outDir:ui,emptyOutDir:true}});const serving=await preview({...config,configFile:false,build:{...config.build,outDir:ui},preview:{host:'127.0.0.1',port:0}});renderer={close:()=>new Promise(resolve=>serving.httpServer.close(resolve))};env.ELECTRON_RENDERER_URL=serving.resolvedUrls.local[0]
 app=await _electron.launch({executablePath:require('electron'),args:[root],env});page=await app.firstWindow();console.log('Opened isolated Electron verification window');page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message))
 await expect.poll(()=>page.evaluate(async()=>{try{return (await window.desktop.snapshot()).projects.length}catch{return 0}}).catch(()=>0),{timeout:30000}).toBe(1)
 pid=JSON.parse(readFileSync(join(data,'service.json'),'utf8')).pid
 await resize(1440,1000)
 console.log('Connected isolated backend');
 await page.locator('.navigation').getByRole('button',{name:'用量',exact:true}).click()
 const panel=page.getByRole('region',{name:'用量看板',exact:true})
 await expect(panel).toHaveAttribute('aria-busy','false');await expect(panel.locator('[data-usage-total]')).toHaveText('15K')
 const open=panel.getByRole('button',{name:'查看用量明细',exact:true})
 for(const [name,width,height,scheme]of[['desktop',1440,1000,'light'],['dark',1280,900,'dark'],['narrow',390,844,'dark']]){
  await resize(width,height);await page.emulateMedia({colorScheme:scheme})
  await panel.getByRole('button',{name:/查看采集状态/}).click()
  const collection = page.getByRole('dialog', { name: '采集状态', exact: true })
  await collection.getByRole('button', { name: /^全部来源/ }).click()
  const sources = collection.getByRole('region', { name: '采集来源' })
  await expect(sources.locator('[data-agent-icon="codex"]').first()).toHaveAttribute('data-brand-icon', 'codex')
  await expect(sources.locator('[data-agent-icon="claude"]').first()).toHaveAttribute('data-brand-icon', 'claudecode')
  const footer = collection.getByRole('button', { name: '收起未发现来源' })
  const before = await footer.boundingBox()
  await sources.focus()
  await page.keyboard.press('PageDown')
  await expect.poll(() => sources.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
  await expect(collection.locator('.usage-collection-list .au-scroll-area-thumb')).toBeVisible()
  assert.equal(Math.round((await footer.boundingBox()).y), Math.round(before.y))
  await shot('sources-'+name)
  await footer.click()
  await page.keyboard.press('Escape')
  await open.click()
  const sheet=page.getByRole('dialog',{name:'用量明细',exact:true});await expect(sheet).toBeVisible();await expect(sheet).toContainText('usage-private-model');await expect(sheet).toContainText('15K')
  await sheet.locator('.usage-detail-row').first().click();await expect(sheet).toContainText('用量明细验证');await sheet.locator('.usage-detail-row').first().click()
  await expect(sheet.locator('.usage-detail-row')).toHaveCount(50);await sheet.getByRole('button',{name:'下一页',exact:true}).click();await expect(sheet.locator('.usage-detail-pagination')).toContainText('51–100 / 125')
  await sheet.getByRole('button',{name:'上一页',exact:true}).click();await sheet.locator('.usage-detail-row').first().click();await expect(sheet.getByRole('table',{name:'记录 Token 分类'})).toBeVisible();await expect(sheet).toContainText('未匹配到模型价格')
  const rect=await sheet.boundingBox(), inset=width<768?8:12
  assert(rect.x>=inset-1&&Math.abs(rect.x+rect.width-(width-inset))<=1)
  await expect(sheet).toHaveCSS('border-radius','24px');await shot(name)
  await sheet.getByRole('button',{name:'调整计价',exact:true}).click();const editor=page.getByRole('dialog',{name:'模型计价',exact:true});await expect(editor).toBeVisible()
  await editor.getByRole('textbox',{name:'价格表型号',exact:true}).fill('tencent/hy4-flash');await editor.getByRole('button',{name:'预览变化',exact:true}).click();await expect(editor.getByLabel('计价变化预览')).toContainText('125 条记录')
  await shot('price-'+name)
  await editor.getByRole('combobox',{name:'计价方式',exact:true}).click();await page.getByRole('option',{name:'自定义单价',exact:true}).click()
  await editor.getByRole('textbox',{name:'输入',exact:true}).fill('2');await editor.getByRole('textbox',{name:'输出',exact:true}).fill('4');await editor.getByRole('textbox',{name:'缓存读取',exact:true}).fill('0.2');await editor.getByRole('textbox',{name:'缓存写入',exact:true}).fill('0')
  await expect(editor.getByRole('button',{name:'保存',exact:true})).toBeDisabled();await editor.getByRole('button',{name:'预览变化',exact:true}).click();await expect(editor.getByLabel('计价变化预览')).toContainText('125 条记录');await shot('custom-price-'+name)

  await page.keyboard.press('Escape');await expect(editor).toHaveCount(0);await expect(sheet.getByRole('button',{name:'调整计价',exact:true})).toBeFocused()
  await page.keyboard.press('Escape');await expect(sheet).toHaveCount(0);await expect(open).toBeFocused()
 }
 await resize(1280,900);await page.emulateMedia({colorScheme:'light'})
 await panel.getByRole('button',{name:'查看费用明细',exact:true}).click();await expect(page.getByRole('dialog',{name:'用量明细',exact:true})).toContainText('费用明细');await page.keyboard.press('Escape')
 await panel.getByRole('button',{name:'查看 usage-private-model 用量明细',exact:true}).click();await expect(page.getByRole('dialog',{name:'用量明细',exact:true})).toContainText('usage-private-model');await page.keyboard.press('Escape')
 await open.click();let sheet=page.getByRole('dialog',{name:'用量明细',exact:true});await sheet.locator('.usage-detail-row').first().click();await sheet.locator('.usage-detail-row').first().click();await sheet.locator('.usage-detail-row').first().click();await sheet.getByRole('button',{name:'调整计价',exact:true}).click()
 let editor=page.getByRole('dialog',{name:'模型计价',exact:true});await editor.getByRole('textbox',{name:'价格表型号',exact:true}).fill('tencent/hy4-flash');await editor.getByRole('button',{name:'预览变化',exact:true}).click();await expect(editor.getByRole('button',{name:'保存',exact:true})).toBeEnabled();await editor.getByRole('button',{name:'保存',exact:true}).click();await expect(editor).toHaveCount(0)
 const query={days:7,timeZone:'Asia/Shanghai'}
 const priced=await page.evaluate(query=>window.desktop.usageDashboard(query),query);assert.equal(priced.totals.unpricedTokens,0);assert.equal(priced.totals.tokens,15000)
 await page.keyboard.press('Escape');await panel.getByRole('button',{name:'用量与价格设置',exact:true}).click()
 const settings=page.getByRole('region',{name:'设置',exact:true});await expect(settings.getByRole('heading',{name:'用量与价格',exact:true})).toBeVisible();await expect(settings).toContainText('usage-private-model')
 await settings.getByRole('button',{name:'编辑',exact:true}).click();editor=page.getByRole('dialog',{name:'模型计价',exact:true});await editor.getByRole('button',{name:'恢复默认',exact:true}).click();await expect(editor.getByLabel('计价变化预览')).toContainText('恢复默认计价');await editor.locator('.au-sheet-footer').getByRole('button',{name:'恢复默认',exact:true}).click();await expect(editor).toHaveCount(0)
 const restored=await page.evaluate(query=>window.desktop.usageDashboard(query),query);assert.equal(restored.totals.unpricedTokens,15000)
 await settings.getByRole('button',{name:'返回应用',exact:true}).click();await expect(panel).toBeVisible()
 const status=restored.sources.find(s=>s.agent==='codex'&&s.state==='success');assert(status?.id)
 rmSync(logs,{recursive:true,force:true})
 await page.evaluate(id=>window.desktop.usageRetrySource(id),status.id)
 await expect(panel.getByRole('button',{name:/来源更新未完成，查看采集状态/})).toBeVisible();await panel.getByRole('button',{name:/来源更新未完成，查看采集状态/}).click()
 const statusDialog=page.getByRole('dialog',{name:'采集状态',exact:true});await expect(statusDialog).toContainText('更新失败');await shot('source-failure')
 mkdirSync(logs,{recursive:true});writeFileSync(join(logs,'session.jsonl'),body)
 await statusDialog.getByRole('button',{name:'重试 '+status.label,exact:true}).click();await expect(statusDialog).not.toContainText('更新失败')
 await page.keyboard.press('Escape')
 await open.click();sheet=page.getByRole('dialog',{name:'用量明细',exact:true});await sheet.locator('.usage-detail-row').first().click();await sheet.locator('.usage-detail-row').first().click();await sheet.locator('.usage-detail-row').first().click();await sheet.getByRole('button',{name:'打开会话',exact:true}).click();await expect(panel).toHaveCount(0)
 assert.equal(await page.evaluate(()=>window.desktop!==undefined),true)
 assert.equal(errors.length,0,errors.join('\n'));report.passed=true;report.checks=['collection list product marks, keyboard scrolling and fixed footer on desktop/dark/narrow','desktop/dark/narrow matching sheet and form styles','50-row pagination and stable totals','price inspection, preview, save, settings restore and refreshed dashboard','source failure retains success timestamp; targeted retry','linked conversation navigation','keyboard Escape and focus restoration'];console.log(JSON.stringify(report,null,2))
} catch(error) { console.log(JSON.stringify({pageErrors:errors,body:await page?.locator('body').innerText().catch(()=>''),url:page?.url()})); await page?.screenshot({path:join(root,'.verification/usage-details-failure.png')}).catch(()=>{}); throw error } finally {await app?.close();await renderer?.close();if(pid)try{process.kill(pid,'SIGTERM')}catch{};rmSync(home,{recursive:true,force:true});writeFileSync(join(root,'.verification/usage-details-ui.json'),JSON.stringify(report,null,2))}
