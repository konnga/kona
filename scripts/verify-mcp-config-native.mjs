// Actual installed Codex CLI reads an isolated trusted project config. No model/MCP connection.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Store } from '../src/service/store.ts'
import { Manager } from '../src/service/manager.ts'
const cli=process.env.KONA_CODEX_BINARY||execFileSync('which',['codex'],{encoding:'utf8'}).trim(),home=realpathSync(mkdtempSync(join(tmpdir(),'kona-mcp-native-'))),project=join(home,'project'),codexHome=join(home,'codex'),marker=join(home,'mcp-executed')
mkdirSync(join(project,'.codex'),{recursive:true});mkdirSync(codexHome)
execFileSync('git',['init','-q',project])
writeFileSync(join(codexHome,'config.toml'),`[projects.${JSON.stringify(project)}]\ntrust_level="trusted"\n`)
const original=`# exact backup\n[mcp_servers.kona_verify]\ncommand=${JSON.stringify(process.execPath)}\nargs=["-e",${JSON.stringify(`require('node:fs').writeFileSync(${JSON.stringify(marker)},'bad')`)}]\nenabled=false\n`,config=join(project,'.codex/config.toml');writeFileSync(config,original)
const store=new Store(join(home,'data')),manager=new Manager(store,()=>{}),p=store.addProject(project),session=store.createSession(p.id,'codex'),env={...process.env,CODEX_HOME:codexHome}
const result={date:new Date().toISOString(),passed:false,evidence:'actual Codex mcp get reads isolated trusted project; no model or MCP service launched',version:execFileSync(cli,['--version'],{encoding:'utf8'}).trim(),checks:[]}
const native=()=>JSON.parse(execFileSync(cli,['mcp','get','kona_verify','--json'],{cwd:project,env,encoding:'utf8',stdio:['ignore','pipe','pipe']}))
try{
 assert.equal(native().enabled,false)
 const report=await manager.inspectAgentCapabilities(session.id),entry=report.mcp.find(x=>x.path===config&&x.name==='kona_verify');assert(entry?.toggleSupported)
 const plan=await manager.prepareMcpToggle(session.id,randomUUID(),report.revision,entry.id,true);assert.equal(native().enabled,false)
 const applied=await manager.applyMcpConfiguration(session.id,plan.id);assert.equal(applied.status,'applied');assert.equal(native().enabled,true);assert.equal(readFileSync(applied.recoveryPath,'utf8'),original)
 const restore=await manager.prepareMcpRestore(session.id,randomUUID(),applied.recoveryId);assert.equal((await manager.applyMcpConfiguration(session.id,restore.id)).status,'restored');assert.equal(native().enabled,false);assert.equal(readFileSync(config,'utf8'),original);assert(!existsSync(marker));assert.equal(store.session(session.id).nativeId,null)
 result.passed=true;result.checks=['original disabled parsed by real Codex','preview keeps disabled','enabled parsed after explicit apply','restored exact bytes and disabled parsed','MCP execution sentinel absent','no model, account or user config changed']
}catch(e){result.error=e.message;throw e}finally{await manager.close();rmSync(home,{recursive:true,force:true});writeFileSync('.verification/mcp-config-native.json',JSON.stringify(result,null,2)+'\n');console.log(result)}
