import {selectCapabilitySession,capabilityTab,manageInstallation,managerMenu} from './capability-ui.mjs'
import { _electron,expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { mkdtempSync,mkdirSync,realpathSync,readFileSync,writeFileSync,rmSync,existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('..',import.meta.url)),require=createRequire(import.meta.url),home=realpathSync(mkdtempSync(join(tmpdir(),'kona-management-ui-'))),project=join(home,'project'),upload=join(home,'imported-skill'),config=join(project,'.codex/config.toml')
mkdirSync(project);execFileSync('git',['init','-q',project]);mkdirSync(join(home,'codex'));mkdirSync(join(upload,'scripts'),{recursive:true});writeFileSync(join(upload,'SKILL.md'),'---\nname: imported-skill\ndescription: Imported safely\n---\nDo not execute scripts.');writeFileSync(join(upload,'scripts/check.sh'),'touch NEVER_RUN')
function skillFile(name, description, body) {
  const folder = join(home, name)
  const path = join(folder, 'SKILL.md')
  mkdirSync(folder)
  writeFileSync(path, ['---', 'name: ' + name, 'description: ' + description, '---', body].join('\n'))
  return path
}
const reviewSkill = skillFile('review-skill', 'Review actual changes', '<script>window.SKILL_XSS=true</script>')
const userSkill = skillFile('user-skill', 'user-scope verification', 'User instructions')
const env={...process.env,KONA_HOME:join(home,'data'),HOME:home,CODEX_HOME:join(home,'codex'),KONA_TEST_MODE:'1'};delete env.ELECTRON_RUN_AS_NODE
let app,page,pid,session;const errors=[],prefix=process.env.KONA_EXECUTABLE?'packaged-capability-management':'capability-management',result={passed:false,evidence:'real Electron/preload/backend/files, no models or MCP execution',checks:[]}
async function launch(){app=await _electron.launch({executablePath:process.env.KONA_EXECUTABLE||require('electron'),args:process.env.KONA_EXECUTABLE?[]:[root],env});page=await app.firstWindow();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));await expect.poll(()=>page.evaluate(async()=>{try{return(await window.desktop.snapshot()).agents.length}catch{return 0}})).toBeGreaterThan(0);pid=JSON.parse(readFileSync(join(env.KONA_HOME,'service.json'),'utf8')).pid}
async function stop(){if(app){await app.close();app=undefined}if(pid){try{process.kill(pid,'SIGTERM')}catch{}}for(let i=0;pid&&i<100;i++){try{process.kill(pid,0)}catch{pid=undefined;break}await new Promise(r=>setTimeout(r,50))}}
async function open(){await selectCapabilitySession(page,session);return capabilityTab(page,'Skills')}
const manager=()=>page.locator('.capability-manager[role=dialog]')
async function previewApply(){await manager().getByRole('button',{name:'预览保存',exact:true}).click();await expect(manager().getByRole('button',{name:'应用此变更',exact:true})).toBeEnabled();await manager().getByRole('button',{name:'应用此变更',exact:true}).click();await expect(manager().locator('p[role=status]')).toContainText('已保存');await manager().getByRole('button',{name:'关闭',exact:true}).last().click()}
async function actionApply(label){await manager().getByRole('button',{name:label,exact:true}).click();await manager().getByRole('button',{name:'应用此变更',exact:true}).click();await expect(manager().locator('p[role=status]')).toContainText('已保存');await manager().getByRole('button',{name:'关闭',exact:true}).last().click()}
try{
 await launch();session=await page.evaluate(async project=>{const p=await window.desktop.addProject(project);return window.desktop.createSession({projectId:p.id,agentId:'codex',model:'',historyMode:'local'})},project);let inventory=await open()
 await expect(inventory.getByRole('button', { name: /^(新建|导入) Skill$/ })).toHaveCount(0)
 await managerMenu(page, inventory, '导入 Skill')
 await expect(manager().getByRole('textbox', { name: '目录名称', exact: true })).toHaveCount(0)
 await expect(manager().getByRole('button', { name: '预览保存', exact: true })).toBeDisabled()
 await manager().getByLabel('导入 SKILL.md', { exact: true }).setInputFiles(reviewSkill)
 await expect(manager().getByRole('textbox', { name: '目录名称', exact: true })).toHaveValue('review-skill')
 await manager().getByRole('button', { name: '关闭', exact: true }).last().click()
 await page.getByRole('alertdialog', { name: '放弃能力配置草稿？', exact: true }).getByRole('button', { name: '继续编辑', exact: true }).click()
 await expect(manager().getByRole('textbox', { name: '目录名称', exact: true })).toHaveValue('review-skill')
 await previewApply()
 assert(existsSync(join(project, '.agents/skills/review-skill/SKILL.md')))
 assert.equal(await page.evaluate(() => window.SKILL_XSS), undefined)
 await manageInstallation(page,inventory,'review-skill','管理 Skill…');await manager().getByRole('textbox',{name:'SKILL.md',exact:true}).fill('---\nname: review-skill\ndescription: Updated description\n---\nEdited.');await previewApply();await expect(inventory.getByRole('region',{name:'review-skill 详情',exact:true}).getByText('Updated description',{exact:true})).toBeVisible()
 await manageInstallation(page,inventory,'review-skill','管理 Skill…');await actionApply('停用…');assert(existsSync(join(project,'.agents/skills/review-skill/SKILL.md.disabled')));await inventory.getByRole('button',{name:'返回清单',exact:true}).click()
 await managerMenu(page, inventory, '导入 Skill')
 await manager().getByLabel('导入 Skill 目录', { exact: true }).setInputFiles(upload)
 await expect(manager().getByText('1 个附属文件，随 Skill 保存。', { exact: true })).toBeVisible()
 await previewApply()
 assert.equal(readFileSync(join(project, '.agents/skills/imported-skill/scripts/check.sh'), 'utf8'), 'touch NEVER_RUN')
 assert(!existsSync(join(project, 'NEVER_RUN')))

 await managerMenu(page, inventory, '导入 Skill')
 await manager().getByRole('combobox', { name: '保存位置', exact: true }).click()
 await page.getByRole('option', { name: /^用户 Skills/ }).click()
 await manager().getByLabel('导入 SKILL.md', { exact: true }).setInputFiles(userSkill)
 await expect(manager().getByRole('textbox', { name: '目录名称', exact: true })).toHaveValue('user-skill')
 await previewApply()
 assert(existsSync(join(home, '.agents/skills/user-skill/SKILL.md')))
 inventory=await capabilityTab(page,'MCP');await inventory.getByRole('button',{name:'新增 MCP',exact:true}).click();await manager().getByRole('textbox',{name:'MCP 名称',exact:true}).fill('demo');await manager().getByRole('textbox',{name:'命令',exact:true}).fill('never-execute');await manager().getByRole('textbox',{name:'参数（每行一个）',exact:true}).fill('--read-only');await manager().getByRole('textbox',{name:'环境引用（KEY=ENV_NAME）',exact:true}).fill('KONA_DEMO_TOKEN=KONA_DEMO_TOKEN')
 for(const[name,size,scheme]of[['light',{width:1180,height:820},'light'],['dark',{width:1180,height:820},'dark'],['narrow',{width:390,height:844},'dark']]){await page.setViewportSize(size);await page.emulateMedia({colorScheme:scheme});await page.screenshot({path:join(root,`.verification/${prefix}-${name}.png`),scale:'css',animations:'disabled'});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)}
 await previewApply();assert(readFileSync(config,'utf8').includes('KONA_DEMO_TOKEN'));await page.setViewportSize({width:1180,height:820});await manageInstallation(page,inventory,'demo','编辑／移除…');await expect(manager().getByRole('textbox',{name:'命令',exact:true})).toHaveValue('');await manager().getByRole('textbox',{name:'命令',exact:true}).fill('updated-command');await previewApply();assert(readFileSync(config,'utf8').includes('updated-command'))
 await manageInstallation(page,inventory,'demo','编辑／移除…');await actionApply('移除…');await expect(inventory.getByRole('button',{name:'查看 demo',exact:true})).toHaveCount(0)
 await stop();await launch();inventory=await open();await managerMenu(page,inventory,'恢复记录');const recovery=manager().locator('article').filter({has:page.getByText('demo',{exact:true})}).first();await recovery.getByRole('button',{name:'检查恢复',exact:true}).click();await manager().getByRole('button',{name:'应用此变更',exact:true}).click();await expect(manager().locator('p[role=status]')).toContainText('已恢复');assert(readFileSync(config,'utf8').includes('updated-command'));await manager().getByRole('button',{name:'关闭',exact:true}).last().click()
 await managerMenu(page,inventory,'运行时');await inventory.getByRole('button',{name:'核验当前进程',exact:true}).click();await expect(inventory.getByRole('alert')).toContainText('已有 Codex');assert.equal((await page.evaluate(id=>window.desktop.session(id),session.id)).session.nativeId,null)
 await page.getByRole('button',{name:'关闭标签 Skills',exact:true}).click();await page.locator('.navigation').getByRole('button',{name:/^任务/}).click();await page.getByRole('button',{name:'角色与模板',exact:true}).click();const library=page.getByRole('dialog',{name:'角色与模板',exact:true});await library.getByRole('textbox',{name:'角色名称',exact:true}).fill('能力审阅角色');await library.getByRole('textbox',{name:'职责与工作约定',exact:true}).fill('核对实际文件。');await library.getByRole('textbox',{name:'所需 Skills（每行一个名称）',exact:true}).fill('imported-skill');await library.getByRole('textbox',{name:'所需 MCP（每行一个名称）',exact:true}).fill('demo');await library.getByRole('button',{name:'保存角色',exact:true}).click();await expect(library.getByRole('combobox',{name:'已保存角色',exact:true})).toContainText('能力审阅角色');const role=(await page.evaluate(()=>window.desktop.taskPresets())).roles.find(r=>r.name==='能力审阅角色');assert.deepEqual(role.capabilities,{skills:['imported-skill'],mcp:['demo']});
 assert.deepEqual(errors,[]);result.passed=true;result.checks=['project/user Skill import via menu, edit/toggle and directory resource import','MCP create/edit/remove with environment references','blank existing command fields avoid credential echo','restart and full recovery','runtime unavailable accurately shown without process launch','light/dark/narrow inspected','no Skill scripts, model or MCP execution','role Skills/MCP references saved through UI']
}catch(e){result.error=e.stack;throw e}finally{await stop();rmSync(home,{recursive:true,force:true});writeFileSync(join(root,`.verification/${prefix}.json`),JSON.stringify(result,null,2)+'\n');console.log(result)}
