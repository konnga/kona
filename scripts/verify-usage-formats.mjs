// Reproduce the reference format contracts against Kona's maintained parser snapshot.
// Test-only reference modules (e.g. upload serialization) never enter Kona's runtime.
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
const rawReference=process.env.KONA_USAGE_REFERENCE_ROOT?.trim()
if(!rawReference)throw new Error('Set KONA_USAGE_REFERENCE_ROOT to the local reference package directory.')
const reference=resolve(rawReference),root=process.cwd()
const work=await mkdtemp(join(tmpdir(),'kona-format-contracts-'))
const suites=['p0-parsers','p1-parsers','p2-parsers','longtail-parsers','warp','qwenwork','teleagent','kinetaios','pi-desktop','deveco','wps-comate','codearts-agent','minimax-code','cursor','trae-account-usage','qoder-trae-collectors']
const report={date:new Date().toISOString(),referenceCommit:'6bf7eaf6b489c2dec4dfabc479f59ac40bb08ca9',evidence:'reference fixture contracts with Kona format modules overlaid; not live source verification',passed:false,suites,tests:0}
async function run(command,args){return await new Promise((accept,reject)=>{let output='';const child=spawn(command,args,{cwd:work,env:{...process.env,TMPDIR:join(work,'tmp'),TMP:join(work,'tmp'),TEMP:join(work,'tmp')},stdio:['ignore','pipe','pipe'],shell:false});child.stdout.on('data',data=>{output+=data;if(output.length>2e6)child.kill()});child.stderr.on('data',data=>{output+=data});child.on('error',reject);child.on('close',code=>code===0?accept(output):reject(new Error(output.slice(-12000))))})}
try{
 await mkdir(join(work,'tmp'))
 await cp(join(reference,'src'),join(work,'src'),{recursive:true});await cp(join(root,'packages/service/src/usage-adapters/formats'),join(work,'src'),{recursive:true});await cp(join(reference,'test'),join(work,'test'),{recursive:true});await writeFile(join(work,'package.json'),JSON.stringify({type:'module',private:true}))
 await run(process.platform==='win32'?'npm.cmd':'npm',['install','--ignore-scripts','--no-audit','--no-fund','tsx@4.23.15','fzstd@0.1.1','proper-lockfile@4.1.2','hono@4.7.5','jsonc-parser@3.3.1','toml-eslint-parser@1.0.3','yaml@2.9.1'])
 const output=await run(process.execPath,['--import','tsx','--test','--test-reporter=spec',...suites.map(name=>`test/${name}.test.ts`)])
 report.tests=Number(/tests (\d+)/.exec(output)?.[1]??0);report.passed=report.tests>=176
 if(!report.passed)throw new Error('Expected format tests did not all run')
}finally{await mkdir('.verification',{recursive:true});await writeFile('.verification/usage-format-contracts.json',JSON.stringify(report,null,2));await rm(work,{recursive:true,force:true});console.log(JSON.stringify(report,null,2))}
