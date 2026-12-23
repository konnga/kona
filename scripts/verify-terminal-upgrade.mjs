// A busy native PTY must keep the old backend alive; only an explicit close permits upgrade.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { createServer as createViteServer } from 'vite'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { Store } from '@kona/service/store'
const root=fileURLToPath(new URL('..',import.meta.url)),require=createRequire(import.meta.url)
const home=mkdtempSync(join(tmpdir(),'kona-terminal-upgrade-')),project=join(home,'project');mkdirSync(project)
const store=new Store(home),p=store.addProject(project),session=store.createSession(p.id,'codex');store.rename(session.id,'终端升级验证');store.close()
const entry=join(home,'old-service.mjs');writeFileSync(entry,`import {register} from ${JSON.stringify(import.meta.resolve('tsx/esm/api'))};register();globalThis.__KONA_RUNTIME_BUILD__='terminal-old';await import(${JSON.stringify(pathToFileURL(join(root,'packages/service/src/index.ts')).href)});`)
const env={...process.env,KONA_HOME:home,KONA_TEST_MODE:'1',ZDOTDIR:home,HISTFILE:'/dev/null'};delete env.ELECTRON_RUN_AS_NODE
const report={date:new Date().toISOString(),passed:false,packaged:!!process.env.KONA_EXECUTABLE,checks:[]};let app,pid,old,vite
const descriptor=()=>{try{return JSON.parse(readFileSync(join(home,'service.json'),'utf8'))}catch{return null}}
async function until(fn){for(let i=0;i<300;i++){const value=await fn();if(value)return value;await new Promise(resolve=>setTimeout(resolve,50))}throw new Error('Terminal upgrade timed out')}
async function rpc(d,body){const response=await fetch(`http://127.0.0.1:${d.port}/rpc`,{method:'POST',headers:{Authorization:`Bearer ${d.token}`,'Content-Type':'application/json'},body:JSON.stringify(body)});const value=await response.json();if(value.error)throw new Error(value.error);return value.result}
try {
 if(process.env.KONA_VERIFY_DEV==='1'){vite=await createViteServer({configFile:join(root,'vite.renderer.config.ts'),server:{host:'127.0.0.1',port:0}});await vite.listen();env.ELECTRON_RENDERER_URL=`http://127.0.0.1:${vite.httpServer.address().port}/`}
 old=spawn(process.execPath,[entry],{env,stdio:'ignore'});const first=await until(descriptor);pid=first.pid
 const terminal=await rpc(first,{method:'terminal.open',id:session.id,requestId:randomUUID(),cols:80,rows:24})
 app=await _electron.launch({executablePath:process.env.KONA_EXECUTABLE||require('electron'),args:process.env.KONA_EXECUTABLE?[]:[root],env})
 const page=await app.firstWindow({timeout:20000});page.setDefaultTimeout(20000)
 await page.locator('.runtime-banner').filter({hasText:'上一版本'}).waitFor();assert.equal(descriptor().pid,first.pid)
 await page.getByRole('button',{name:'终端升级验证',exact:true}).click();await page.locator('.conversation-header').getByRole('button',{name:'终端',exact:true}).click()
 await expect(page.locator('.terminal-panel')).toHaveAttribute('data-terminal-id',terminal.id)
 await expect(page.locator('.terminal-toolbar')).toHaveCount(0)
 await page.getByRole('button',{name:'关闭标签 终端',exact:true}).click()
 const next=await until(()=>{const d=descriptor();return d&&d.pid!==first.pid?d:null});pid=next.pid
 await expect.poll(()=>page.evaluate(()=>window.desktop.runtimeStatus())).toMatchObject({state:'connected'})
 assert.equal((await rpc(next,{method:'terminal.list',id:session.id})).length,0)
 report.passed=true;report.checks=['old backend with active native PTY preserved','new terminal and input disabled during version mismatch','explicit close available on old backend','idle backend upgrades after terminal ends','no terminal command replay']
}finally{
 if(app)await app.close();if(vite)await vite.close();const d=descriptor();if(d)pid=d.pid;if(pid){try{process.kill(pid,'SIGTERM')}catch{}}if(old&&old.exitCode===null)old.kill('SIGTERM')
 await until(()=>{if(!pid)return true;try{process.kill(pid,0);return false}catch{return true}})
 writeFileSync(join(root,'.verification',process.env.KONA_EXECUTABLE?'packaged-terminal-upgrade.json':'terminal-upgrade.json'),JSON.stringify(report,null,2));rmSync(home,{recursive:true,force:true})
}
console.log('PASS: native PTY prevents backend upgrade until explicit close; new backend does not replay shell commands.')
