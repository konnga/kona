import { mkdtempSync,mkdirSync,writeFileSync,readFileSync,realpathSync,rmSync,existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join,resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Store } from '../src/service/store.ts'
import { Manager } from '../src/service/manager.ts'
import { CodexDriver } from '../src/service/agents/codex.ts'
const home=realpathSync(mkdtempSync(join(tmpdir(),'kona-capability-runtime-'))),cwd=join(home,'project'),native=join(home,'codex'),calls=join(home,'mcp-calls.jsonl'),cli=execFileSync('which',['codex'],{encoding:'utf8'}).trim()
mkdirSync(join(cwd,'.agents/skills/runtime-skill'),{recursive:true});mkdirSync(native);execFileSync('git',['init','-q',cwd]);writeFileSync(join(cwd,'.agents/skills/runtime-skill/SKILL.md'),'---\nname: runtime-skill\ndescription: Native capability verification\n---\nDo not execute anything.\n')
const server=join(home,'mcp-server.mjs');writeFileSync(server,`import {createInterface} from 'node:readline';import{appendFileSync}from'node:fs';for await(const line of createInterface({input:process.stdin})){const p=JSON.parse(line);appendFileSync(${JSON.stringify(calls)},p.method+'\\n');if(!('id'in p))continue;const result=p.method==='initialize'?{protocolVersion:'2025-03-26',capabilities:{tools:{}},serverInfo:{name:'kona-verification',version:'1'}}:p.method==='tools/list'?{tools:[{name:'read_status',description:'Status only',inputSchema:{type:'object',properties:{}}}]}:p.method==='resources/list'?{resources:[]}:p.method==='resources/templates/list'?{resourceTemplates:[]}:{};process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:p.id,result})+'\\n')}`)
writeFileSync(join(native,'config.toml'),`[projects.${JSON.stringify(cwd)}]\ntrust_level="trusted"\n`)
const store=new Store(join(home,'data')),manager=new Manager(store,()=>{}),project=store.addProject(cwd),session=store.createSession(project.id,'codex')
const driver=new CodexDriver({command:cli,cwd,nativeId:null,model:'',probe:true,env:{CODEX_HOME:native}},()=>{}),report={passed:false,date:new Date().toISOString(),version:execFileSync(cli,['--version'],{encoding:'utf8'}).trim(),evidence:'actual Codex app-server and local stdio MCP; no model request or tools/call',checks:[]}
try{
 const scan=await manager.inspectAgentCapabilities(session.id),target=scan.targets.find(t=>t.kind==='mcp'&&t.scope==='project')
 const plan=await manager.prepareCapabilityChange(session.id,randomUUID(),scan.revision,{kind:'mcp',action:'create',targetId:target.id,itemId:null,definition:{name:'kona_verify',transport:'stdio',command:process.execPath,args:[server],url:'',references:{},enabled:true,preserveCredentials:true}})
 assert.equal((await manager.applyCapabilityChange(session.id,plan.id)).status,'applied')
 await driver.ready();let inventory;const deadline=Date.now()+20000
 do{inventory=await driver.capabilityInventory();if(inventory.servers.some(s=>s.name==='kona_verify'&&s.tools.includes('read_status')))break;await new Promise(r=>setTimeout(r,300))}while(Date.now()<deadline)
 assert(inventory.skills.some(s=>s.name==='runtime-skill'&&s.enabled));assert(inventory.servers.some(s=>s.name==='kona_verify'&&s.tools.includes('read_status')))
 const methods=readFileSync(calls,'utf8').trim().split('\n');assert(methods.includes('initialize'));assert(methods.includes('tools/list'));assert(!methods.includes('tools/call'))
 const skills=await manager.inspectAgentCapabilities(session.id),item=skills.skills.find(s=>s.name==='runtime-skill'&&s.scope==='project');const disable=await manager.prepareCapabilityChange(session.id,randomUUID(),skills.revision,{kind:'skill',action:'toggle',targetId:item.targetId,itemId:item.id,name:'runtime-skill',enabled:false});const disabled=await manager.applyCapabilityChange(session.id,disable.id);assert.equal(disabled.status,'applied');assert(!(await driver.capabilityInventory()).skills.some(s=>s.name==='runtime-skill'&&s.enabled));const restore=await manager.prepareCapabilityRecovery(session.id,randomUUID(),disabled.recoveryId);await manager.applyCapabilityChange(session.id,restore.id);assert((await driver.capabilityInventory()).skills.some(s=>s.name==='runtime-skill'&&s.enabled))
 report.passed=true;report.checks=['native skills/list found project Skill','native mcpServerStatus/list found real service/tool','MCP initialize/tools-list actually performed','no tools/call or model request','Kona-created project MCP loaded by real Codex','Skill disable/restore reflected by native forceReload'];report.inventory=inventory;report.methods=[...new Set(methods)]
}catch(e){report.error=e.message;throw e}finally{driver.dispose();await driver.process.closed;await manager.close();rmSync(home,{recursive:true,force:true});writeFileSync('.verification/capability-runtime-native.json',JSON.stringify(report,null,2)+'\n');console.log(report)}
