<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { BAlertDialog, BButton, BCheckbox, BSelectButton, BSheet, BSpinner, BTextArea, BTextField } from '@buddy-ui/vue'
import type { Session } from '../../../shared/protocol'
import type { CapabilityMcp, CapabilityReport, CapabilitySkill } from '../../../shared/agent-capabilities'
import type { CapabilityChangePlan, CapabilityChangeResult, CapabilityMutation, CapabilityRecovery, McpDefinitionInput, SkillFileInput } from '../../../shared/capability-management'
import { invalidateWorkspaceFiles, workspaceDirtyFiles } from '../file-drafts'
const props=defineProps<{open:boolean;session:Session;sessions:Session[];report:CapabilityReport;kind:'skill'|'mcp'|'recovery';item:CapabilitySkill|CapabilityMcp|null}>()
const emit=defineEmits<{'update:open':[boolean];changed:[]}>()
const editable=ref(true),discardOpen=ref(false),baseline=ref('')
const fields=()=>JSON.stringify([targetId.value,name.value,skillText.value,argumentsText.value,referencesText.value,files.value,mcp])
const dirty=computed(()=>baseline.value!==fields())
const loading=ref(false),writing=ref(false),error=ref(''),plan=ref<CapabilityChangePlan|null>(null),result=ref<CapabilityChangeResult|null>(null),recoveries=ref<CapabilityRecovery[]>([]),targetId=ref(''),name=ref(''),skillText=ref(''),argumentsText=ref(''),referencesText=ref(''),files=ref<SkillFileInput[]>([]),detail=ref('')
const mcp=reactive<McpDefinitionInput>({name:'',transport:'stdio',command:'',args:[],url:'',references:{},enabled:true,preserveCredentials:true})
const targets=computed(()=>props.report.targets.filter(t=>t.kind===props.kind)),target=computed(()=>targets.value.find(t=>t.id===targetId.value)),unsaved=computed(()=>!!workspaceDirtyFiles(props.session.cwd,props.sessions).length),title=computed(()=>props.kind==='recovery'?'能力恢复记录':props.kind==='skill'?(props.item?'管理 Skill':'新建／导入 Skill'):(props.item?'管理 MCP':'新增 MCP'))
let generation=0,request='',owner='',opener:HTMLElement|null=null
const fail=(e:unknown)=>e instanceof Error?e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/,''):'操作失败。'
async function discard(){const id=request,sid=owner;request='';plan.value=null;if(id)await window.desktop!.discardCapabilityChange(sid,id).catch(()=>{})}
async function prepare(action:'create'|'edit'|'remove'|'toggle',enabled?:boolean){
 if(writing.value||!target.value)return
 const seq=++generation;await discard();if(seq!==generation)return
 error.value='';result.value=null;loading.value=true;owner=props.session.id;request=crypto.randomUUID();const id=request
 try{
  let mutation:CapabilityMutation
  if(props.kind==='mcp'){
   const references:Record<string,string>={};for(const line of referencesText.value.split('\n').map(x=>x.trim()).filter(Boolean)){const [key,value,...rest]=line.split('=');if(!key||!value||rest.length)throw new Error('环境引用按 KEY=ENV_NAME，每行一个。');references[key.trim()]=value.trim()}
   mutation={kind:'mcp',action,targetId:targetId.value,itemId:props.item?.id??null,enabled,definition:{...mcp,name:name.value,args:argumentsText.value.split('\n').filter(Boolean),references}}
  }else mutation={kind:'skill',action,targetId:targetId.value,itemId:props.item?.id??null,name:name.value,text:skillText.value,files:files.value.map(file=>({path:file.path,data:file.data})),enabled}
  const value=await window.desktop!.prepareCapabilityChange(owner,id,props.report.revision,mutation)
  if(seq!==generation){await window.desktop!.discardCapabilityChange(owner,id);return}plan.value=value
 }catch(e){if(seq===generation)error.value=fail(e)}finally{if(seq===generation)loading.value=false}
}
async function restore(item:CapabilityRecovery){const seq=++generation;await discard();loading.value=true;error.value='';result.value=null;owner=props.session.id;request=crypto.randomUUID();const id=request;try{const value=await window.desktop!.prepareCapabilityRecovery(owner,id,item.id);if(seq===generation)plan.value=value;else await window.desktop!.discardCapabilityChange(owner,id)}catch(e){if(seq===generation)error.value=fail(e)}finally{if(seq===generation)loading.value=false}}
async function apply(){if(!plan.value||writing.value||unsaved.value)return;const seq=generation,id=props.session.id,value=plan.value;writing.value=true;plan.value=null;request='';try{const outcome=await window.desktop!.applyCapabilityChange(id,value.id);if(seq===generation){result.value=outcome;invalidateWorkspaceFiles(props.session.cwd,props.sessions);emit('changed')}}catch(e){if(seq===generation)error.value=fail(e)}finally{writing.value=false}}
async function importFiles(event:Event){
 const input=event.target as HTMLInputElement,selected=Array.from(input.files??[]),seq=generation;if(!selected.length)return
 loading.value=true
 try{
  if(selected.length>128||selected.reduce((n,f)=>n+f.size,0)>8*1024*1024)throw new Error('最多 128 个文件、8 MiB。')
  const entry=selected.find(f=>f.name==='SKILL.md');if(!entry)throw new Error('请选择含 SKILL.md 的目录。')
  const prefix=entry.webkitRelativePath?entry.webkitRelativePath.slice(0,-'SKILL.md'.length):'',text=await entry.text(),resources:SkillFileInput[]=[]
  for(const file of selected){
   if(file===entry)continue
   const path=file.webkitRelativePath?file.webkitRelativePath.slice(prefix.length):file.name
   if(file.webkitRelativePath&&!file.webkitRelativePath.startsWith(prefix))throw new Error('一次导入一个 Skill 目录。')
   const bytes=new Uint8Array(await file.arrayBuffer());if(seq!==generation)return
   let binary='';for(let at=0;at<bytes.length;at+=32768)binary+=String.fromCharCode(...bytes.subarray(at,at+32768))
   resources.push({path,data:btoa(binary)})
  }
  if(seq!==generation)return
  name.value=(prefix.split('/').filter(Boolean).at(-1)??'imported-skill').toLowerCase().replace(/[^a-z0-9_-]/g,'-');skillText.value=text;files.value=resources
 }catch(e){if(seq===generation){files.value=[];error.value=fail(e)}}finally{if(seq===generation)loading.value=false;input.value=''}
}

function finishClose(){generation++;discardOpen.value=false;void discard();emit('update:open',false)}
function close(){if(writing.value)return;if(!loading.value&&!result.value&&!plan.value&&props.kind!=='recovery'&&dirty.value){discardOpen.value=true;return}finishClose()}
function focus(e:Event){if(opener?.isConnected){e.preventDefault();opener.focus()}}
watch([()=>props.open,()=>props.session.id,()=>props.item?.id,()=>props.kind],async()=>{
 const seq=++generation;await discard();if(seq!==generation)return;discardOpen.value=false;error.value='';result.value=null;files.value=[];recoveries.value=[];loading.value=false;detail.value='';editable.value=true;name.value='';skillText.value='---\nname: my-skill\ndescription: 描述这个 Skill 的用途\n---\n\n';argumentsText.value='';referencesText.value='';Object.assign(mcp,{name:'',transport:'stdio',command:'',args:[],url:'',references:{},enabled:true,preserveCredentials:true});targetId.value=props.item?.targetId??targets.value.find(t=>t.scope==='project')?.id??targets.value[0]?.id??''
 if(!props.open)return;opener=document.activeElement as HTMLElement;loading.value=true
 try{if(props.kind==='recovery'){const items=await window.desktop!.capabilityRecoveries(props.session.id);if(seq===generation)recoveries.value=items}
 else if(props.item){const edit=await window.desktop!.capabilityEdit(props.session.id,props.report.revision,props.kind,props.item.id);if(seq!==generation)return;name.value=edit.name;detail.value=edit.detail;editable.value=edit.editable;if(edit.mcp){Object.assign(mcp,edit.mcp);referencesText.value=Object.entries(edit.mcp.references).map(([k,v])=>`${k}=${v}`).join('\n')}if(edit.skillText)skillText.value=edit.skillText}}
 catch(e){if(seq===generation){error.value=fail(e);if(props.item&&props.kind==='skill')name.value=props.item.path.split('/').at(-2)??''}}
 finally{if(seq===generation){loading.value=false;baseline.value=fields()}}
},{immediate:true})
onBeforeUnmount(()=>{generation++;void discard()})
</script>
<template>
 <BSheet :open="open" :title="title" description="" side="right" class="capability-manager" :close-on-outside="!writing" @update:open="!$event&&close()" @close-auto-focus="focus">
  <div class="capability-manager-content">
   <BSpinner v-if="loading||writing" :label="writing?'正在应用':'正在检查'"/><p v-if="error" role="alert" class="capability-error">{{error}}</p>
   <template v-if="plan"><strong>{{plan.name}}</strong><code v-for="path in plan.paths" :key="path">{{path}}</code><p v-for="line in plan.summary" :key="line">{{line}}</p><p>{{plan.scope==='user'?'用户配置影响该 Agent 的其他项目。':'配置保存在当前项目。'}} 实际加载仍取决于原生 Agent。</p><p v-if="unsaved" class="capability-error">请先处理此工作目录的未保存草稿。</p></template>
   <template v-else-if="result"><p role="status">{{result.message}}</p><p>恢复编号：{{result.recoveryId}}</p></template>
   <template v-else-if="kind==='recovery'"><p v-if="!loading&&!recoveries.length">暂无恢复记录。</p><article v-for="entry in recoveries" :key="entry.id"><div class="capability-row"><strong>{{entry.name}}</strong><BButton v-if="entry.status!=='restored'" size="sm" @click="restore(entry)">检查恢复</BButton><span v-else>已恢复</span></div><code v-for="path in entry.paths" :key="path">{{path}}</code><time>{{new Date(entry.createdAt).toLocaleString()}}</time></article></template>
   <template v-else-if="!loading">
    <BSelectButton v-if="!item" v-model="targetId" label="保存位置" :options="targets.map(t=>({value:t.id,label:t.label+' · '+t.path}))"/><code v-else>{{target?.path}}</code>
    <BTextField v-model="name" :label="kind==='skill'?'目录名称':'MCP 名称'" :disabled="!!item" :maxlength="kind==='skill'?80:128"/>
    <template v-if="kind==='skill'"><label v-if="!item" class="capability-import">导入 Skill 目录<input aria-label="导入 Skill 目录" type="file" webkitdirectory multiple @change="importFiles" /></label><BTextArea v-if="editable" v-model="skillText" label="SKILL.md" :rows="12" :max-rows="22" :maxlength="524288"/><p v-if="files.length">{{files.length}} 个附属文件，随 Skill 保存。</p></template>
    <template v-else><BSelectButton v-model="mcp.transport" label="连接方式" :options="[{value:'stdio',label:'本地命令'},{value:'streamable-http',label:'HTTP'},{value:'sse',label:'SSE'}].filter(option=>!target?.transports||target.transports.includes(option.value))"/><template v-if="mcp.transport==='stdio'"><BTextField v-model="mcp.command" label="命令" :placeholder="item?'留空保留原命令和参数':'例如 node 或 npx'"/><BTextArea v-model="argumentsText" label="参数（每行一个）" :rows="3"/></template><BTextField v-else v-model="mcp.url" label="服务地址" :placeholder="item?'留空保留原地址':'https://'"/><BTextArea v-model="referencesText" label="环境引用（KEY=ENV_NAME）" :rows="3"/><BCheckbox v-if="item" v-model="mcp.preserveCredentials" label="保留后台已有凭据"/><BCheckbox v-if="target?.toggle" v-model="mcp.enabled" label="启用配置"/><p>凭据使用环境变量引用，不填写明文密钥。<template v-if="target?.schema==='codex'&&mcp.transport==='stdio'">Codex 本地命令要求两侧名称相同，例如 TOKEN=TOKEN。</template></p></template>
    <p v-if="detail">{{detail}}</p>
   </template>
  </div>
  <template #footer><BButton v-if="plan" variant="primary" :disabled="writing||loading||unsaved" @click="apply">应用此变更</BButton><template v-else-if="!result&&kind!=='recovery'"><BButton variant="primary" :disabled="loading||writing||!targetId||!name||!editable" @click="prepare(item?'edit':'create')">预览保存</BButton><BButton v-if="item&&target?.toggle" :disabled="loading||writing" @click="prepare('toggle',!item.enabled)">{{item.enabled?'停用…':'启用…'}}</BButton><BButton v-if="item" :disabled="loading||writing" @click="prepare('remove')">移除…</BButton></template><BButton :disabled="writing" @click="close">{{plan?'取消':'关闭'}}</BButton></template>
 </BSheet>
 <BAlertDialog v-model:open="discardOpen" title="放弃能力配置草稿？" description="未保存的内容将丢弃。" confirm-label="放弃并关闭" cancel-label="继续编辑" @confirm="finishClose"/>
</template>
<style>
.au-sheet.capability-manager{--au-drawer-width:640px;width:min(640px,100vw)}
.capability-manager-content{display:grid;gap:16px;font-size:13px;line-height:1.6}.capability-manager-content p{margin:0}.capability-manager-content code{display:block;overflow-wrap:anywhere;font:12px/1.6 var(--au-font-mono);color:var(--au-text-secondary)}.capability-manager-content article{display:grid;gap:8px;border-bottom:1px solid var(--au-line);padding:12px 0}.capability-manager-content time{color:var(--au-text-secondary)}.capability-import{display:grid;gap:8px}.capability-manager .au-sheet-footer{flex-wrap:wrap}
</style>
