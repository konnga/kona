import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { readWorkspaceFile, saveWorkspaceFile } from '@kona/service/files'
import { Store } from '@kona/service/store'
import { Manager } from '@kona/service/manager'
async function revision(cwd: string, path: string) { const value = await readWorkspaceFile(cwd, path); assert.equal(value.kind, 'text'); if (value.kind !== 'text') throw new Error('text required'); assert(value.saveRevision); return value.saveRevision }
function fixture() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-editor-'))), cwd = join(home, 'repo'); mkdirSync(cwd)
  const git = (args: string[]) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: 'pipe' })
  git(['init','-q']); return { home, cwd, git, clean: () => rmSync(home, { recursive: true, force: true }) }
}
test('editor save preserves exact UTF-8/BOM/CRLF/no-final-newline, executable mode and existing staged contents', async () => {
  const f = fixture()
  try {
    const name = 'script "[1]\n.ts', path = join(f.cwd, name), base = '\ufeff// 中文\r\nexport const value = 1'
    writeFileSync(path, base); chmodSync(path, 0o755); f.git(['add','.']); f.git(['commit','-qm','baseline'])
    const staged = base.replace('1','2'), working = base.replace('1','3'), saved = base.replace('1','4')
    writeFileSync(path, staged); f.git(['add','--',name]); writeFileSync(path,working)
    const before = await revision(f.cwd,name), result = await saveWorkspaceFile(f.cwd,name,before,saved)
    assert.equal(result.kind,'text'); assert.equal(readFileSync(path,'utf8'),saved); assert.equal(statSync(path).mode & 0o777,0o755)
    assert.equal(f.git(['show',`:${name}`]),staged); assert.equal(f.git(['show',`HEAD:${name}`]),base)
    assert.notEqual(await revision(f.cwd,name),before); assert(!readdirSync(f.cwd).some(name=>name.startsWith('.kona-save-')))
    writeFileSync(join(f.cwd,'empty'),''); await saveWorkspaceFile(f.cwd,'empty',await revision(f.cwd,'empty'),''); assert.equal(readFileSync(join(f.cwd,'empty'),'utf8'),'')
  } finally { f.clean() }
})
test('editor detects external modifications, replacement with identical bytes, permissions and concurrent saves without losing the winner', async () => {
  const f=fixture(), path=join(f.cwd,'file.txt')
  try {
    writeFileSync(path,'base'); let old = await revision(f.cwd,'file.txt')
    writeFileSync(path,'external'); await assert.rejects(()=>saveWorkspaceFile(f.cwd,'file.txt',old,'mine'),/外部修改/); assert.equal(readFileSync(path,'utf8'),'external')
    old=await revision(f.cwd,'file.txt'); writeFileSync(join(f.cwd,'replacement'),'external'); renameSync(join(f.cwd,'replacement'),path)
    await assert.rejects(()=>saveWorkspaceFile(f.cwd,'file.txt',old,'mine'),/外部修改/)
    old=await revision(f.cwd,'file.txt'); chmodSync(path,0o755); await assert.rejects(()=>saveWorkspaceFile(f.cwd,'file.txt',old,'mine'),/外部修改/)
    old=await revision(f.cwd,'file.txt'); const results=await Promise.allSettled([saveWorkspaceFile(f.cwd,'file.txt',old,'first'),saveWorkspaceFile(f.cwd,'file.txt',old,'second')])
    assert.equal(results.filter(result=>result.status==='fulfilled').length,1); assert(['first','second'].includes(readFileSync(path,'utf8')))
    old=await revision(f.cwd,'file.txt'); rmSync(path); await assert.rejects(()=>saveWorkspaceFile(f.cwd,'file.txt',old,'new')); assert(!existsSync(path))
    assert(!readdirSync(f.cwd).some(name=>name.startsWith('.kona-save-')))
  } finally { f.clean() }
})
test('editor refuses links, non-text, mixed newlines, special or read-only permissions, traversal and invalid content', async () => {
  const f=fixture(), path=join(f.cwd,'file')
  try {
    writeFileSync(path,'base'); const old=await revision(f.cwd,'file')
    symlinkSync(path,join(f.cwd,'link')); await assert.rejects(()=>saveWorkspaceFile(f.cwd,'link',old,'new'),/软链接/)
    linkSync(path,join(f.cwd,'hard')); const hard=await readWorkspaceFile(f.cwd,'hard'); assert(hard.kind==='text' && hard.saveRevision===null)
    await assert.rejects(()=>saveWorkspaceFile(f.cwd,'hard',old,'new'),/不支持编辑/); rmSync(join(f.cwd,'hard'))
    chmodSync(path,0o444); await assert.rejects(()=>saveWorkspaceFile(f.cwd,'file',old,'new'),/不支持编辑/); chmodSync(path,0o644)
    writeFileSync(path,'one\r\ntwo\n'); const mixed=await readWorkspaceFile(f.cwd,'file'); assert(mixed.kind==='text' && mixed.saveRevision===null)
    writeFileSync(path,Buffer.from([0,1,2])); await assert.rejects(()=>saveWorkspaceFile(f.cwd,'file',old,'new'),/不支持编辑/)
    writeFileSync(path,'safe'); const current=await revision(f.cwd,'file')
    for(const text of ['bad\0text','bad\ud800','中'.repeat(400000)]) await assert.rejects(()=>saveWorkspaceFile(f.cwd,'file',current,text),/UTF-8/)
    for(const name of ['../outside','.git/config','/etc/passwd']) await assert.rejects(()=>saveWorkspaceFile(f.cwd,name,current,'new'),/路径无效/)
    assert.equal(readFileSync(path,'utf8'),'safe')
  } finally { f.clean() }
})
test('editor guards coordinate Agent/PTY/Git and invalidate pending acceptance even for a non-Git task', async () => {
  const f=fixture(), store=new Store(join(f.home,'data')),manager=new Manager(store,()=>{}),command=join(f.home,'claude')
  copyFileSync(new URL('../../../tests/fixtures/claude-agent.mjs', import.meta.url),command);chmodSync(command,0o755)
  try {
    await manager.configureAgent('claude',command); const project=await manager.addProject(f.cwd),task=await manager.createTask({projectId:project.id,agentId:'claude',title:'edit',goal:'check',plan:'',historyMode:'local'}),id=task.currentSessionId
    writeFileSync(join(f.cwd,'file'),'base'); let rev=await revision(f.cwd,'file')
    manager.send(id,'wait');for(let i=0;i<200&&store.session(id).state!=='awaiting';i++)await new Promise(resolve=>setTimeout(resolve,20))
    await assert.rejects(()=>manager.saveWorkspaceFile(id,'file',rev,'blocked'),/Agent 运行/);await manager.stop(id)
    for(let i=0;i<200&&store.session(id).state!=='idle';i++)await new Promise(resolve=>setTimeout(resolve,20))
    const terminal=await manager.openTerminal(id,randomUUID(),80,24);await assert.rejects(()=>manager.saveWorkspaceFile(id,'file',rev,'blocked'),/终端/);await manager.closeTerminal(id,terminal.id)
    const saving=manager.saveWorkspaceFile(id,'file',rev,'saved'); assert(manager.activeCount()>0)
    assert.throws(()=>manager.send(id,'blocked during save'),/文件正在保存/);await assert.rejects(()=>manager.gitStage(id,'file','0'.repeat(64)),/文件保存/);await saving
    rmSync(join(f.cwd,'.git'),{recursive:true,force:true})
    const run=store.startRun(id,'completed');store.endRun(run,'completed');store.state(id,'idle');let current=store.tasks.get(task.id)
    current=await manager.transitionTask(task.id,current.revision,'review'); assert.equal(current.status,'review')
    rev=await revision(f.cwd,'file');await manager.saveWorkspaceFile(id,'file',rev,'review changed')
    assert.equal(store.tasks.get(task.id).status,'in_progress');assert.equal(store.tasks.detail(task.id).events.at(-1)?.kind,'file_saved')
    current=await manager.transitionTask(task.id,store.tasks.get(task.id).revision,'review');current=await manager.transitionTask(task.id,current.revision,'accept')
    assert.throws(()=>manager.saveWorkspaceFile(id,'file',rev,'accepted'),/已接受/)
  } finally {await manager.close();f.clean()}
})
