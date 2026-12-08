// Installed native CLIs; isolated native homes, sign-in started then cancelled. No account credentials or model requests.
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, chmodSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { findExecutable } from '../src/service/agents/catalog.ts'
import { readNativeAccount, NativeAccountLogin } from '../src/service/agents/native-account.ts'
const home = mkdtempSync(join(tmpdir(), 'kona-native-setup-'))
const report = { date: new Date().toISOString(), evidence: 'installed native CLIs with isolated native homes; login initiation/cancellation only, no completed vendor account authorization or model call', results: [] }
try {
 const opener=join(home,'browser');writeFileSync(opener,'#!/bin/sh\nexit 0\n');chmodSync(opener,0o755)
 for(const id of ['codex','claude']) {
  const command = await findExecutable(id); if(!command) { report.results.push({id,status:'not-found'}); continue }
  const nativeHome=join(home,id);mkdirSync(nativeHome)
  const env={CODEX_HOME:nativeHome,CLAUDE_CONFIG_DIR:nativeHome,BROWSER:opener,CLAUDE_CODE_OAUTH_TOKEN:'',ANTHROPIC_AUTH_TOKEN:'',ANTHROPIC_API_KEY:'',OPENAI_API_KEY:'',OPENAI_BASE_URL:'',ANTHROPIC_BASE_URL:''}
  const existing=await readNativeAccount(id,command,home)
  const before=await readNativeAccount(id,command,home,env)
  let urlSeen=false
  const login=new NativeAccountLogin(id,command,home,status=>{urlSeen=!!status.url},env)
  await new Promise(r=>setTimeout(r,5000)); await login.cancel()
  const after=await login.done
  assert.equal(after.state,'unknown')
  assert(!existsSync(join(nativeHome,'auth.json')))
  report.results.push({id,status:'passed',existing:existing.state,initial:before.state,loginUrlReceived:urlSeen,cancelled:after.state==='unknown'})
 }
} finally { mkdirSync('.verification',{recursive:true});writeFileSync('.verification/agent-setup-native.json',JSON.stringify(report,null,2));rmSync(home,{recursive:true,force:true}) }
console.log(JSON.stringify(report,null,2))
