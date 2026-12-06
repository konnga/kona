#!/usr/bin/env node
import { createInterface } from 'node:readline'
import { randomUUID, createHash } from 'node:crypto'
import { mkdirSync, appendFileSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
if(process.argv.includes('--version')){console.log('workbuddy-protocol-fixture');process.exit(0)}
const config=process.env.CODEBUDDY_CONFIG_DIR, root=dirname(process.argv[1])
if(!process.argv.includes('--acp')||!config||!process.env.CODEBUDDY_AUTH_TOKEN)process.exit(2)
const folder=join(config,'projects','test-project');mkdirSync(folder,{recursive:true})
const send=f=>process.stdout.write(JSON.stringify(f)+'\n')
let id='', promptId, turn=0
const append=(role,text)=>appendFileSync(join(folder,id+'.jsonl'),JSON.stringify({type:'message',id:randomUUID(),sessionId:id,cwd:process.cwd(),role,timestamp:new Date().toISOString(),content:[{type:role==='user'?'input_text':'output_text',text}]})+'\n')
for await(const line of createInterface({input:process.stdin})){
 const f=JSON.parse(line),p=f.params??{}
 appendFileSync(join(root,'calls.jsonl'),JSON.stringify({method:f.method,result:f.result,args:process.argv.slice(2),site:process.env.CODEBUDDY_INTERNET_ENVIRONMENT,hasApiKey:!!process.env.CODEBUDDY_API_KEY,tokenHash:createHash('sha256').update(process.env.CODEBUDDY_AUTH_TOKEN).digest('hex'),config})+'\n')
 const reply=result=>send({jsonrpc:'2.0',id:f.id,result})
 if(!f.method&&f.id==='permission'){
  const text=f.result?.outcome?.optionId==='allow'?'WORKBUDDY_APPROVED':'WORKBUDDY_DENIED';append('assistant',text)
  send({jsonrpc:'2.0',method:'session/update',params:{sessionId:id,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text}}}})
  send({jsonrpc:'2.0',id:promptId,result:{stopReason:'end_turn'}});continue
 }
 if(f.method==='initialize')reply({protocolVersion:1,agentCapabilities:{loadSession:true}})
 else if(['session/new','session/load'].includes(f.method)){
  id=p.sessionId??randomUUID();reply({sessionId:id,modes:{currentModeId:'default',availableModes:[{id:'default',name:'Always ask'}]},models:{currentModelId:'test',availableModels:[{modelId:'test',name:'Fixture model'}]}})
 }else if(f.method==='session/set_mode'||f.method==='session/set_model')reply({})
 else if(f.method==='session/prompt'){
  promptId=f.id;turn++;append('user',p.prompt[0].text)
  send({jsonrpc:'2.0',id:'permission',method:'session/request_permission',params:{sessionId:id,toolCall:{toolCallId:'tool-'+turn,title:'Synthetic approval',rawInput:{path:'test.txt'}},options:[{optionId:'allow',kind:'allow_once',name:'Allow once'},{optionId:'deny',kind:'reject_once',name:'Deny'}]}})
 }else if(f.method==='session/cancel')send({jsonrpc:'2.0',id:promptId,result:{stopReason:'cancelled'}})
}
