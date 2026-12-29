import { t } from '@kona/shared/i18n'
import { isDeepStrictEqual } from 'node:util'
import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import { lstat, mkdir, open, readdir, realpath, rename, unlink } from 'node:fs/promises'
import { constants } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { CapabilityContext as Session } from '@kona/shared/agent-capabilities'
import type { CapabilityChangePlan, CapabilityChangeResult, CapabilityEdit, CapabilityMutation, CapabilityRecovery, CapabilityTarget } from '@kona/shared/capability-management'
import type { AgentCapabilities } from './agent-capabilities'
import { JsonProcess } from './agents/json-process'
import { nodeExecPath } from './node-exec'
import { BatchConflict, buildCapabilityBatch, type ReadDependency } from './capability-batch'
import type { CapabilityBatchInput } from '@kona/shared/capability-management'
import { SKILL_IMPORT_LIMITS } from '@kona/shared/capability-management'
import { capabilityBatchSchema, capabilityMutationSchema, skillImportSchema } from './capability-mutation-schema'
import { capabilityHash as hash, entryText, resourceText, snapshotResource, replaceResource, textResource, type ResourceSnapshot, type ResourceEntry } from './capability-files'
interface Change { before: ResourceSnapshot; after: ResourceEntry[] | null; applied?: Pick<ResourceSnapshot, 'signature'> }
interface Plan { dependencies?: ReadDependency[]; view: CapabilityChangePlan; agentId: string; cwd: string; target: CapabilityTarget; changes: Change[]; restore?: Receipt }
interface Receipt { version: 1; view: CapabilityRecovery; agentId: string; cwd: string; sessionId: string; target: CapabilityTarget; changes: Change[] }
interface Pending { sessionId: string; cancelled: boolean; expires: number; worker?: JsonProcess; plan?: Plan }
const same = isDeepStrictEqual
const safeName = /^[a-z0-9][a-z0-9_-]{0,79}$/
export class CapabilityManagement {
 private plans = new Map<string,Pending>(); private jobs = new Set<Promise<unknown>>(); private closed = false
 constructor(private home: string, private capabilities: AgentCapabilities) {}
 activeCount(){return this.jobs.size}
 private async worker(pending: Pending, cwd: string, params: Record<string,unknown>) {
  if(pending.cancelled||this.closed)throw new Error('cancelled')
  const source=import.meta.url.endsWith('.ts'),file=fileURLToPath(new URL(source?'./capability-worker.ts':'./capability-worker.js',import.meta.url))
  pending.worker=new JsonProcess(nodeExecPath(),['--max-old-space-size=256',...(source?['--import',import.meta.resolve('tsx')]:[]),file],cwd,process.versions.electron?{ELECTRON_RUN_AS_NODE:'1'}:{})
  try{return await pending.worker.request('manage',params,'rpc',20000)}finally{pending.worker.kill();await pending.worker.closed;delete pending.worker}
 }
 private begin<T>(session:Session,id:string, action:(pending:Pending)=>Promise<T>):Promise<T>{
  if(this.closed||this.jobs.size>=2||!/^[a-f0-9-]{36}$/.test(id))return Promise.reject(new Error(t('请等待当前能力操作完成。')))
  for(const [key,p]of this.plans)if(p.expires<Date.now())this.discard(p.sessionId,key)
  if(this.plans.has(id)||this.plans.size>=16)return Promise.reject(new Error(t('请先关闭已有预览。')))
  for(const [key,p]of this.plans)if(p.sessionId===session.id)this.discard(session.id,key)
  const pending:Pending={sessionId:session.id,cancelled:false,expires:Date.now()+120000};this.plans.set(id,pending)
  const job=(async()=>{try{const result=await action(pending);if(pending.cancelled||this.closed||pending.expires<Date.now())throw new Error('expired');return result}catch(cause){this.plans.delete(id);if(cause instanceof BatchConflict)throw cause;throw new Error(t('能力操作已取消、来源已变化或输入不兼容；请刷新后重试。'))}finally{pending.worker?.kill();await pending.worker?.closed}})().finally(()=>this.jobs.delete(job));this.jobs.add(job);return job
 }
 discard(sessionId:string,id:string){const p=this.plans.get(id);if(p?.sessionId===sessionId){p.cancelled=true;p.worker?.kill();this.plans.delete(id)}}
 private async context(session:Session,revision:string,targetId:string){
  if(session.archived)throw new Error(t('请恢复归档会话。'))
  const report=await this.capabilities.report(session,revision),target=report.targets.find(t=>t.id===targetId)
  if(!target)throw new Error(t('来源不在可写清单内。'))
  return{report,target,cwd:await realpath(session.cwd)}
 }
 async edit(session:Session,revision:string,kind:'skill'|'mcp',itemId:string):Promise<CapabilityEdit>{
  const report=await this.capabilities.report(session,revision),item=(kind==='skill'?report.skills:report.mcp).find(i=>i.id===itemId),target=report.targets.find(t=>t.id===item?.targetId)
  if(!item||!target)throw new Error(t('此来源只读。'))
  const id=randomUUID()
  return this.begin(session,id,async p=>{
   if(kind==='mcp'){
    const before=await snapshotResource(target.path),text=resourceText(before)
    if(hash(text)!==(item as import('@kona/shared/agent-capabilities').CapabilityMcp).sourceHash)throw new Error('stale')
    const edit=await this.worker(p,session.cwd,{action:'mcp-edit',target,text,itemId});this.plans.delete(id)
    return{target,itemId,name:edit.name,revision,protectedFields:edit.protectedFields,mcp:edit.mcp,editable:true,detail:edit.detail}
   }
   const before=await snapshotResource(dirname(item.path))
   if(before.entries?.[0]?.kind==='link'){this.plans.delete(id);return{target,itemId,name:basename(dirname(item.path)),revision,protectedFields:[],editable:false,detail:t('链接正文由原来源维护；这里可启停或移除引用，不修改目标。')}}
   const entry=before.entries?.find(e=>e.path===basename(item.path)&&e.kind==='file')
   if(!entry||hash(Buffer.from(entry.data,'base64'))!==(item as import('@kona/shared/agent-capabilities').CapabilitySkill).hash)throw new Error('stale')
   this.plans.delete(id);return{target,itemId,name:basename(dirname(item.path)),revision,skillText:entryText(entry),protectedFields:[],editable:true,detail:t('保存只修改 SKILL.md，附属资源保持。')}
  })
 }
 prepare(session:Session,id:string,revision:string,raw:CapabilityMutation){
  const mutation=capabilityMutationSchema.parse(raw)
  return this.begin(session,id,async p=>{
    const plan = await this.describe(session,id,revision,mutation,p)
    if (plan.changes.every(change => same(change.before.entries, change.after))) throw new Error('unchanged')
    p.plan = plan
    return plan.view
  })
 }
 private async describe(session:Session,id:string,revision:string,mutation:CapabilityMutation,p:Pending, priorText?:string):Promise<Plan> {
   const {report,target,cwd}=await this.context(session,revision,mutation.targetId);if(target.kind!==mutation.kind)throw new Error('kind')
   const changes:Change[]=[];let name='',summary:string[]=[]
   if(mutation.kind==='mcp'){
    const item=report.mcp.find(i=>i.id===mutation.itemId&&i.targetId===target.id),before=await snapshotResource(target.path),text=resourceText(before)
    if(mutation.action!=='create'&&(!item||item.sourceHash!==hash(text)))throw new Error('stale')
    const result=await this.worker(p,cwd,{action:'mcp-patch',target,text:priorText ?? text,mutation});name=result.name;summary=result.summary
    changes.push({before,after:textResource(result.text,before.entries?.[0]?.mode??0o600)})
   }else{
    const item=report.skills.find(i=>i.id===mutation.itemId&&i.targetId===target.id)
    name=mutation.action==='create'?mutation.name:item?basename(dirname(item.path)):''
    if(mutation.action==='create'?!safeName.test(name):!item)throw new Error('name')
    const parked=!!item?.path.includes('/.skillbuddy/disabled/'),path=mutation.action==='create'?join(target.path,name):dirname(item!.path)
    if (item && (!['SKILL.md','SKILL.md.disabled'].includes(basename(item.path)) || dirname(path) !== (parked ? join(target.path,'.skillbuddy/disabled') : target.path))) throw new Error('invalid skill root')
    const before=await snapshotResource(path)
    if(mutation.action==='create'&&before.entries||mutation.action!=='create'&&!before.entries)throw new Error('changed')
    if(item?.hash&&before.entries?.[0]?.kind!=='link'){
      const entry=before.entries?.find(e=>e.path===basename(item.path));if(!entry||hash(Buffer.from(entry.data,'base64'))!==item.hash)throw new Error('stale')
    }
    let after=structuredClone(before.entries)
    if(mutation.action==='remove')after=null
    else if(mutation.action==='toggle'){
      if(!target.toggle||typeof mutation.enabled!=='boolean')throw new Error('unsupported')
      if(before.entries?.[0]?.kind==='link'){
        if(mutation.enabled===!parked)throw new Error('unchanged')
        const destination=mutation.enabled?join(target.path,name):join(target.path,'.skillbuddy/disabled',name),dest=await snapshotResource(destination)
        if(dest.entries)throw new Error('occupied')
        const link=structuredClone(before.entries);link[0]!.data=relative(dirname(destination),resolve(dirname(path),link[0]!.data))
        changes.push({before:dest,after:link});after=null
      }else{
        const active=after?.find(e=>e.path==='SKILL.md'),inactive=after?.find(e=>e.path==='SKILL.md.disabled')
        if(active&&inactive||!active&&!inactive)throw new Error('ambiguous')
        const entry=active??inactive!;entry.path=mutation.enabled?'SKILL.md':'SKILL.md.disabled'
      }
    }else{
      if(before.entries?.[0]?.kind==='link')throw new Error('linked content is upstream owned')
      if(typeof mutation.text!=='string'||Buffer.byteLength(mutation.text)>512*1024)throw new Error('text')
      await this.worker(p,cwd,{action:'skill-validate',text:mutation.text})
      if(mutation.action==='create'){
        after=[{path:'',kind:'directory',data:'',mode:0o755}]
        const directories=new Set<string>();let total=Buffer.byteLength(mutation.text)
        for(const file of mutation.files??[]){
          if(!file.path||file.path==='SKILL.md'||file.path==='SKILL.md.disabled'||file.path.startsWith('/')||file.path.includes('\\')||file.path.split('/').some(p=>!p||p==='.'||p==='..'||p==='.git')||/[\x00-\x1f]/.test(file.path))throw new Error('import path')
          const bytes=Buffer.from(file.data,'base64');if(bytes.toString('base64')!==file.data)throw new Error('encoding');total+=bytes.length;if(total>SKILL_IMPORT_LIMITS.bytes)throw new Error('size')
          const parts=file.path.split('/');parts.pop();let parent='';for(const part of parts){parent=parent?`${parent}/${part}`:part;if(!directories.has(parent)){directories.add(parent);after.push({path:parent,kind:'directory',data:'',mode:0o755})}}
          if(after.some(e=>e.path===file.path))throw new Error('duplicate');after.push({path:file.path,kind:'file',data:file.data,mode:0o644})
        }
      }
      const key=before.entries?.some(e=>e.path==='SKILL.md.disabled')?'SKILL.md.disabled':'SKILL.md'
      after=after!.filter(e=>e.path!==key);after.push({path:key,kind:'file',data:Buffer.from(mutation.text).toString('base64'),mode:before.entries?.find(e=>e.path===key)?.mode??0o644})
    }
    after?.sort((a,b)=>a.path.localeCompare(b.path,'en'))
    changes.push({before,after});summary=[mutation.action==='remove'?t('移除整个 Skill 目录或链接；完整内容保存到恢复副本。'):mutation.action==='toggle'?t('Skill {0}，链接操作只移动引用。', { 0: mutation.enabled?t('启用'):t('停用') }):t('{0} Skill，附属文件不会执行。', { 0: mutation.action==='create'?t('新增／导入'):t('编辑') })]
   }
   const view:CapabilityChangePlan={id,sessionId:session.id,kind:mutation.kind,action:mutation.action,name,paths:changes.map(c=>c.before.path),scope:target.scope,summary,expiresAt:p.expires}
   return {view,agentId:session.agentId,cwd,target,changes}
 }
 prepareSkillImport(session:Session,id:string,revision:string,targetId:string,input:import('@kona/shared/capability-market').SkillMarketBundle[]) {
   const drafts = skillImportSchema.parse(input)
   return this.begin(session,id,async pending => {
     if (new Set(drafts.map(d => d.name)).size !== drafts.length) throw new Error('duplicate')
     const {target,cwd} = await this.context(session,revision,targetId)
     const changes:Change[] = []
     const entries = []
     for (const draft of drafts) {
       const plan = await this.describe(session,id,revision,{kind:'skill',action:'create',targetId,itemId:null,...draft},pending)
       changes.push(...plan.changes)
       entries.push({name:draft.name,path:plan.view.paths[0]!,summary:t('导入 SKILL.md 与 ')+draft.files.length+t(' 个附属文件'),changed:true})
     }
     const view:CapabilityChangePlan = {id,sessionId:session.id,kind:'skill',action:'import',scope:target.scope,expiresAt:pending.expires,
       name:drafts.map(d=>d.name).join('、').slice(0,200),paths:entries.map(e=>e.path),entries,summary:[]}
     pending.plan={view,agentId:session.agentId,cwd,target,changes}
     return view
   })
 }
 prepareBatch(session:Session,id:string,revision:string,raw:CapabilityBatchInput,resolveContext:(id:string)=>Session) {
   const input = capabilityBatchSchema.parse(raw)
   return this.begin(session, id, async pending => {
     if (session.archived) throw new Error('archived')
     const report = await this.capabilities.report(session, revision)
     const cwd = await realpath(session.cwd)
     const batch = await buildCapabilityBatch(input, report, {
       read: source => this.capabilities.report(resolveContext(source.contextId), source.revision),
       describe: (mutation, priorText) => this.describe(session, id, revision, mutation, pending, priorText),
       project: async args => this.worker(pending, cwd, {action:'mcp-transfer', ...args}),
       cancelled: () => pending.cancelled || this.closed || pending.expires <= Date.now(),
     })
     const target = batch.target
     const view: CapabilityChangePlan = {
       id, sessionId: session.id, kind: input.kind, action: input.action,
       name: batch.entries.slice(0, 3).map(row => row.name).join('、') + (batch.entries.length > 3 ? '…' : ''),
       paths: batch.changes.map(change => change.before.path), scope: target.scope,
       summary: [], entries: batch.entries, expiresAt: pending.expires,
     }
     pending.plan = {view, agentId: session.agentId, cwd, target, changes: batch.changes, dependencies: batch.dependencies}
     return view
   })
 }
 take(session:Session,id:string){const p=this.plans.get(id);if(!p||p.sessionId!==session.id)throw new Error(t('预览已失效。'));this.plans.delete(id);if(!p.plan||p.cancelled||p.expires<Date.now()||this.closed)throw new Error(t('预览已过期，请重新检查。'));return p.plan}
 private async vault(create=false){
  const directory=join(await realpath(this.home),'capability-recovery')
  if(create)await mkdir(directory,{mode:0o700}).catch(e=>{if(e.code!=='EEXIST')throw e})
  const meta=await lstat(directory);if(!meta.isDirectory()||meta.isSymbolicLink()||meta.mode&0o077||typeof process.getuid==='function'&&meta.uid!==process.getuid())throw new Error(t('恢复目录权限不安全。'))
  return directory
 }
 private async readPrivate(path:string,max=24*1024*1024){
  const file=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0))
  try{const m=await file.stat();if(!m.isFile()||m.nlink!==1||m.mode&0o077||m.size>max||typeof process.getuid==='function'&&m.uid!==process.getuid())throw new Error('invalid vault');const b=Buffer.alloc(m.size+1);let n=0;while(n<b.length){const r=await file.read(b,n,b.length-n,n);if(!r.bytesRead)break;n+=r.bytesRead}if(n!==m.size||n>max)throw new Error('limit');return b.subarray(0,n).toString('utf8')}finally{await file.close()}
 }
 private async key(create=false){const directory=await this.vault(create),path=join(directory,'.key');if(create){const file=await open(path,'wx',0o600).catch(e=>{if(e.code==='EEXIST')return null;throw e});if(file){try{await file.writeFile(randomBytes(32).toString('hex'));await file.sync()}finally{await file.close()}}}const key=await this.readPrivate(path,128);if(!/^[a-f0-9]{64}$/.test(key))throw new Error('key');return key}
 private async saveReceipt(receipt:Receipt,create=false){
  const directory=await this.vault(create),key=await this.key(create),body=JSON.stringify(receipt);if(Buffer.byteLength(body)>24*1024*1024)throw new Error('backup size')
  if(create){const files=(await readdir(directory)).filter(f=>f.endsWith('.json'));if(files.length>=100)throw new Error(t('备份达到 100 份上限。'));let total=0;for(const file of files)total+=(await lstat(join(directory,file))).size;if(total+Buffer.byteLength(body)>512*1024*1024)throw new Error(t('备份总量达到上限。'))}
  const temp=join(directory,`.${randomUUID()}.tmp`),file=await open(temp,'wx',0o600)
  try{await file.writeFile(JSON.stringify({body,mac:createHmac('sha256',key).update(body).digest('hex')}));await file.sync()}finally{await file.close()}
  try{await this.vault();await rename(temp,join(directory,`${receipt.view.id}.json`));const folder=await open(directory,constants.O_RDONLY|(constants.O_NOFOLLOW??0));try{await folder.sync()}finally{await folder.close()}}finally{await unlink(temp).catch(()=>{})}
 }
 private async receipt(session:Session,id:string):Promise<Receipt>{
  if(!/^[a-f0-9-]{36}$/.test(id))throw new Error('invalid receipt')
  const directory=await this.vault(),key=await this.key(),envelope=JSON.parse(await this.readPrivate(join(directory,`${id}.json`)))
  if(typeof envelope.body!=='string'||envelope.mac!==createHmac('sha256',key).update(envelope.body).digest('hex'))throw new Error(t('备份校验失败。'))
  const value=JSON.parse(envelope.body)as Receipt
  if(value.version!==1||value.sessionId!==session.id||value.agentId!==session.agentId||value.cwd!==await realpath(session.cwd)||value.view.id!==id)throw new Error('receipt owner')
  return value
 }
 async recoveries(session:Session):Promise<CapabilityRecovery[]>{
  let directory:string;try{directory=await this.vault()}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return[];throw new Error(t('恢复目录无法读取。'))}
  const views:CapabilityRecovery[]=[];for(const file of(await readdir(directory)).filter(f=>f.endsWith('.json')).slice(0,100)){try{views.push((await this.receipt(session,file.slice(0,-5))).view)}catch{}}
  return views.sort((a,b)=>b.createdAt-a.createdAt)
 }
 prepareRecovery(session:Session,id:string,recoveryId:string){return this.begin(session,id,async p=>{
  const receipt=await this.receipt(session,recoveryId);if(receipt.view.status==='restored')throw new Error('already restored')
  const changes:Change[]=[]
  for(const change of receipt.changes){const current=await snapshotResource(change.before.path)
   if(change.applied?current.signature!==change.applied.signature:!same(current.entries,change.after)&&current.signature!==change.before.signature)throw new Error(t('资源已被后续修改。'))
   changes.push({before:current,after:change.before.entries})
  }
  const view:CapabilityChangePlan={id,sessionId:session.id,kind:receipt.view.kind,action:'restore',name:receipt.view.name,paths:changes.map(c=>c.before.path),scope:receipt.target.scope,summary:[t('恢复原始资源；后续编辑或来源替换会阻止覆盖。')],expiresAt:p.expires}
  p.plan={view,agentId:session.agentId,cwd:receipt.cwd,target:receipt.target,changes,restore:receipt};return view
 })}
 async apply(session:Session,plan:Plan):Promise<CapabilityChangeResult>{
  let receipt=plan.restore;let attempted=false
  try{
   if(session.archived||session.agentId!==plan.agentId||await realpath(session.cwd)!==plan.cwd||plan.view.expiresAt<Date.now()||this.closed)throw new Error('stale')
   if (!plan.changes.length) throw new Error('unchanged')
   for (const dep of plan.dependencies ?? []) {
     if (await realpath(dep.path) !== dep.realPath || (await snapshotResource(dep.realPath, true)).signature !== dep.signature) throw new Error('source changed')
   }
   for(const change of plan.changes)if((await snapshotResource(change.before.path)).signature!==change.before.signature)throw new Error('changed')
   if(!receipt){receipt={version:1,view:{id:randomUUID(),kind:plan.view.kind,action:plan.view.action,name:plan.view.name,paths:plan.view.paths,createdAt:Date.now(),status:'prepared'},agentId:session.agentId,cwd:plan.cwd,sessionId:session.id,target:plan.target,changes:plan.changes};await this.saveReceipt(receipt,true)}
   else{const disk=await this.receipt(session,receipt.view.id);if(!same(disk,receipt))throw new Error('changed recovery')}
   attempted=true
   const created = new Map<string,string>()
   for(const change of plan.changes){if(!same(change.before.entries,change.after))change.applied={signature:(await replaceResource(change.before,change.after,created)).signature}}
   receipt.view.status=plan.restore?'restored':'applied';await this.saveReceipt(receipt);this.capabilities.invalidateAll()
   return{status:plan.restore?'restored':'applied',recoveryId:receipt.view.id,message:plan.restore?t('已恢复原始配置／Skill。'):t('已保存，恢复副本已保留。已有进程将在下次发送时更新；实际加载仍需核验。')}
  }catch{
   if(attempted&&receipt){receipt.view.status='uncertain';await this.saveReceipt(receipt).catch(()=>{});this.capabilities.invalidateAll();return{status:'uncertain',recoveryId:receipt.view.id,message:t('写入或核对未完成，可能部分应用；请先刷新并检查恢复副本，勿重复应用。')}}
   throw new Error(t('来源或文件已变化、恢复目录不可用或达到上限，本次未写入。'))
  }
 }
 async close(){this.closed=true;for(const [id,p]of this.plans)this.discard(p.sessionId,id);await Promise.allSettled(this.jobs)}
}
