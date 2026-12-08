// Real Electron/main/preload/service plus live FX and read-only DeepSeek balance.
// Usage logs are synthetic; no model turn is sent and no credentials enter the report.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,realpathSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir,homedir } from 'node:os'
import assert from 'node:assert/strict'
import { Store } from '../src/service/store.ts'
import { regionalCurrency } from '../src/shared/currency.ts'
const require=createRequire(import.meta.url),root=process.cwd(),home=realpathSync(mkdtempSync(join(tmpdir(),'kona-currency-ui-'))),data=join(home,'data'),codexHome=join(home,'codex'),projectPath=join(home,'Project')
mkdirSync(projectPath);mkdirSync(join(codexHome,'sessions'),{recursive:true})
const store=new Store(data),project=store.addProject(projectPath),session=store.createSession(project.id,'codex');store.nativeId(session.id,'native');store.close()
const rows=[{type:'session_meta',payload:{id:'native',cwd:projectPath}},{type:'turn_context',payload:{model:'gpt-6.2-sol'}},{type:'event_msg',timestamp:new Date(Date.now()-1000).toISOString(),payload:{type:'token_count',info:{total_token_usage:{input_tokens:100000,output_tokens:1000,cached_input_tokens:50000,total_tokens:101000},last_token_usage:{input_tokens:100000,output_tokens:1000,cached_input_tokens:50000,total_tokens:101000}}}}]
writeFileSync(join(codexHome,'sessions/native.jsonl'),rows.map(row=>JSON.stringify(row)).join('\n')+'\n')
const env={...process.env,KONA_HOME:data,KONA_TEST_MODE:'1',CODEX_HOME:codexHome,CLAUDE_CONFIG_DIR:join(home,'claude'),PI_CODING_AGENT_DIR:join(home,'pi'),DSH_HOME:process.env.DSH_HOME||join(homedir(),'.dsh'),GEMINI_HOME:join(home,'gemini'),WORKBUDDY_CONFIG_DIR:join(home,'workbuddy'),WORKBUDDY_AI_CONFIG_DIR:join(home,'workbuddy-ai'),ZCODE_HOME:join(home,'zcode')};delete env.ELECTRON_RUN_AS_NODE
const report={date:new Date().toISOString(),evidence:'real Electron IPC, live FX and real native DeepSeek login; synthetic Codex history and read-only native DSH history; no model calls',passed:false,checks:[]};let app,pid
try{
 app=await _electron.launch({executablePath:require('electron'),args:[root],env});const page=await app.firstWindow();page.setDefaultTimeout(20000);const errors=[];page.on('pageerror',e=>errors.push(e.message))
 await expect.poll(()=>page.evaluate(async()=>{try{return(await window.desktop.snapshot()).agents.length}catch{return 0}}),{timeout:30000}).toBeGreaterThan(0)
 pid=JSON.parse(readFileSync(join(data,'service.json'))).pid
 const system=await app.evaluate(({app})=>({locale:app.getSystemLocale(),country:app.getLocaleCountryCode()}))
 const initial=await page.evaluate(()=>window.desktop.currencyState());assert.equal(initial.currency,regionalCurrency(system.locale,system.country).currency)
 await page.setViewportSize({width:1440,height:960})
 await page.locator('.navigation').getByRole('button',{name:'设置',exact:true}).click()
 const settings=page.getByRole('region',{name:'设置',exact:true})
 await settings.getByRole('combobox',{name:'费用换算货币'}).click();await page.getByRole('option',{name:/CNY$/}).click()
 await expect.poll(()=>page.evaluate(async()=>(await window.desktop.currencyState()).preference)).toBe('CNY')
 const cny=await page.evaluate(()=>window.desktop.currencyState());assert(cny.rate>0);assert(cny.rateDate)
 await page.screenshot({path:'.verification/currency-settings-desktop.png',animations:'disabled'})
 for(const[name,size,scheme]of[['dark',{width:1180,height:860},'dark'],['narrow',{width:390,height:844},'dark']]){
  await page.setViewportSize(size);await page.emulateMedia({colorScheme:scheme});await expect(settings.getByRole('combobox',{name:'费用换算货币'})).toBeVisible();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:`.verification/currency-settings-${name}.png`,animations:'disabled'})
 }
 await page.setViewportSize({width:1440,height:960});await page.emulateMedia({colorScheme:'light'})

 await settings.getByRole('button',{name:'返回工作台'}).click();await page.locator('.navigation').getByRole('button',{name:'用量',exact:true}).click()
 const dashboard=page.getByRole('region',{name:'用量看板',exact:true})
 await expect(dashboard.locator('[data-local-currency]')).toContainText('CNY',{timeout:30000})
 await expect(dashboard.getByRole('region',{name:'DeepSeek 账号余额',exact:true})).toHaveCount(0)
 const balance=await page.evaluate(()=>window.desktop.agentUsage('dsh',undefined,true));assert.equal(balance.state,'ready');assert(balance.balance?.amounts.length);assert(!JSON.stringify(balance).match(/PRIVATE|x-dsh-auth-token|Bearer|@/))
 await expect(page.locator('.agent-status-item[data-agent="dsh"]')).toContainText('余额')
 for(const[name,size,scheme]of[['desktop',{width:1440,height:960},'light'],['dark',{width:1180,height:860},'dark'],['narrow',{width:390,height:844},'dark']]){
  await page.setViewportSize(size);await page.emulateMedia({colorScheme:scheme});await expect(dashboard.locator('[data-local-currency]')).toContainText('CNY');await expect(dashboard.getByRole('region',{name:'DeepSeek 账号余额',exact:true})).toHaveCount(0);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
  await page.screenshot({path:`.verification/currency-balance-${name}.png`,animations:'disabled'})
 }
 await page.setViewportSize({width:1440,height:960})
 await page.locator('.navigation').getByRole('button',{name:'设置',exact:true}).click()
 await settings.getByRole('combobox',{name:'费用换算货币'}).click();await page.getByRole('option',{name:/EUR$/}).click()
 await expect.poll(()=>page.evaluate(async()=>(await window.desktop.currencyState()).preference)).toBe('EUR')
 await settings.getByRole('button',{name:'返回工作台'}).click();await expect(dashboard.locator('[data-local-currency]')).toContainText('EUR')
 await page.reload();await expect(dashboard).toBeVisible();await expect(dashboard.locator('[data-local-currency]')).toContainText('EUR')
 await page.locator('.agent-status-item[data-agent="dsh"]').click();const popover=page.getByRole('dialog',{name:'DeepSeek Harness',exact:true});await expect(popover).toContainText('充值余额');await expect(popover).toContainText('赠送余额')
 assert.deepEqual(errors,[])
 report.passed=true;report.checks=['system-region currency default','settings override','conversion updates','persisted override after reload','live dated exchange rate','no DeepSeek dashboard card','DeepSeek status bar details','desktop/dark/narrow'];report.fx={currency:'CNY',rate:cny.rate,date:cny.rateDate};report.balance={state:balance.state,source:balance.balance.source,amounts:balance.balance.amounts}
}finally{
 await app?.close();if(!pid)try{pid=JSON.parse(readFileSync(join(data,'service.json'))).pid}catch{}
 if(pid){try{process.kill(pid,'SIGTERM')}catch{}await expect.poll(()=>{try{process.kill(pid,0);return true}catch{return false}},{timeout:15000}).toBe(false)}
 writeFileSync('.verification/currency-deepseek-ui.json',JSON.stringify(report,null,2));rmSync(home,{recursive:true,force:true});console.log(JSON.stringify(report,null,2))
}
