import test from 'node:test'
import assert from 'node:assert/strict'
import { codexHistoryItem, withCodexTurnEnds } from '../src/service/agents/codex-history.ts'
import { codexToolDetails } from '../src/service/agents/tool-presentation.ts'
import { conversationEntries } from '../src/renderer/src/conversation-presentation.ts'
const parse = (raw: unknown) => codexHistoryItem('thread', 'turn', raw, 1000)

test('unclassified long commands retain a bounded executable excerpt instead of a generic label', () => {
  const command = "/bin/zsh -lc \"python3 - <<'PY'\nprint('a very long source program')\nPY\""
  const item = parse({ type: 'commandExecution', id: 'long', command, status: 'completed', commandActions: [{ type: 'unknown', command: "python3 - <<'PY'\nprint('a very long source program')\nPY" }] })
  assert.equal(item.tool?.summary, "python3 - <<'PY'…"); assert.equal(item.tool?.input, command)
  const long = 'rg ' + 'a'.repeat(300)
  assert.equal(parse({ type: 'commandExecution', id: 'long2', command: long }).tool?.summary?.length, 121)
})

test('Codex structured command actions supply concise labels while full command and evidence survive', () => {
  const command = '/bin/zsh -lc "cat src/app.ts && rg -n hello src"'
  const item = parse({ type: 'commandExecution', id: 'read', command, cwd: '/project', status: 'completed', aggregatedOutput: null, exitCode: 1, durationMs: 1450,
    commandActions: [{ type: 'read', name: 'app.ts', path: '/project/src/app.ts' }, { type: 'search', query: 'hello', path: 'src' }] })
  assert.equal(item.tool?.summary, '读取 app.ts · 搜索 hello')
  assert.equal(item.tool?.input, command); assert.equal(item.tool?.output, undefined)
  assert.equal(item.tool?.exitCode, 1); assert.equal(item.tool?.durationMs, 1450); assert.equal(item.state, 'error')
  const previous = { phase: 'complete' as const, output: 'previous output' }
  assert.equal(codexToolDetails({ type: 'mcpToolCall', result: null, error: null }, previous).output, 'previous output')
  assert.equal(codexToolDetails({ type: 'commandExecution', aggregatedOutput: '' }, previous).output, '')
})

test('file change displays recorded diffs rather than substituting current Git state', () => {
  const item = parse({ type: 'fileChange', id: 'change', status: 'completed', changes: [{ path: '/project/src/a.ts', kind: { type: 'update' }, diff: '@@ -1 +1 @@\n-before\n+after' }] })
  assert.equal(item.tool?.summary, '修改 a.ts')
  assert.deepEqual(item.tool?.diffs, [{ path: '/project/src/a.ts', change: 'update', diff: '@@ -1 +1 @@\n-before\n+after' }])
})

test('known Codex variants have meaningful typed presentations and preserve their content', () => {
  const cases = [
    { type: 'webSearch', id: 'web', query: 'Vue', action: { type: 'search', queries: ['Vue', 'TypeScript'] }, results: [{ title: 'Vue docs', url: 'https://vuejs.org/' }] },
    { type: 'plan', id: 'plan', text: '1. Check\n2. Fix' },
    { type: 'collabAgentToolCall', id: 'collab', tool: 'spawnAgent', status: 'completed', prompt: 'Review module', agentsStates: { child: { status: 'running', message: 'Checking' } } },
    { type: 'subAgentActivity', id: 'activity', kind: 'completed', agentThreadId: 'child', agentPath: '/root/review', model: 'model' },
    { type: 'sleep', id: 'sleep', durationMs: 2000 },
    { type: 'imageGeneration', id: 'gen', status: 'completed', savedPath: '/tmp/result.png', revisedPrompt: 'Draw a tree' },
    { type: 'functionCallOutput', id: 'out', name: 'query', output: [{ type: 'input_text', text: 'result' }] },
    { type: 'enteredReviewMode', id: 'review', review: 'Review current changes' },
    { type: 'exitedReviewMode', id: 'end-review', review: 'Reviewed' },
    { type: 'contextCompaction', id: 'compact' },
    { type: 'hookPrompt', id: 'hook', fragments: [{ text: 'Original environment context' }] },
  ]
  const items = cases.map(parse)
  assert(items.every(item => item.presentation !== 'unsupported'))
  assert.equal(items[0]!.tool?.links?.[0]?.title, 'Vue docs')
  assert.equal(items[1]!.details?.type, 'plan')
  assert.equal(items[2]!.details?.agents?.[0]?.message, 'Checking')
  assert.equal(items[5]!.images?.[0]?.name, 'result.png')
  assert.equal(items[6]!.text, 'result')
  assert.equal(items[10]!.text, 'Original environment context')
  const unknown = parse({ type: 'futureEvent', id: 'unknown', value: { info: 'preserved' } })
  assert.match(unknown.details!.raw!, /preserved/)
  assert.equal(unknown.presentation, 'unsupported'); assert.equal(unknown.requestId, undefined)
})

test('completed native turns use exact time and explicit final phase, retaining all process records', () => {
  const items = [parse({ type: 'userMessage', id: 'user', content: [{type:'text',text:'Task'}] }),
    parse({ type: 'agentMessage', id: 'progress', text: 'Checking', phase: 'commentary' }),
    parse({ type: 'commandExecution', id: 'cmd', command: 'cat file', status: 'completed', aggregatedOutput: 'data' }),
    parse({ type: 'imageView', id: 'image', path: '/tmp/image.png' }),
    parse({ type: 'agentMessage', id: 'answer', text: 'Done', phase: 'final_answer' }),
  ]
  const turns = [{ id: 'turn', status: 'completed', completedAt: 10, durationMs: 2345, items: [{type:'agentMessage', id:'answer', phase:'final_answer'}] }]
  const complete = withCodexTurnEnds(items, turns, true), projected = conversationEntries(complete)
  assert.equal(complete.at(-1)?.turn?.durationMs, 2345)
  assert.equal(complete.at(-1)?.turn?.endedAt, 10000)
  const group = projected[1]!
  assert('turn' in group)
  assert.deepEqual(group.visible.map(entry=>entry.id), ['native:turn:answer'])
  assert.equal(group.work.length, 3)
  assert.equal(conversationEntries(complete, true).length, complete.length)
})

test('a live external turn reported interrupted without an end time never becomes a completed/failed fold', () => {
  const items = [parse({type:'agentMessage',id:'progress',text:'Still working',phase:'commentary'})]
  assert.deepEqual(withCodexTurnEnds(items, [{id:'turn',status:'interrupted',completedAt:null, durationMs:null,items:[]}], true), items)
  assert.equal(conversationEntries(items).length, 1)
})

test('historical questions remain noninteractive and tool images retain only source references', () => {
  const question = parse({type:'agentMessage',id:'question',text:'Choose',questions:[{title:'Which?',options:['A','B']}]})
  assert.deepEqual(question.historicalQuestions, [{title:'Which?',options:['A','B']}])
  assert.equal(question.requestId, undefined); assert.equal(question.kind, 'assistant')
  const image = parse({type:'mcpToolCall',id:'picture',server:'test',tool:'render',status:'completed',result:{content:[{type:'image',mimeType:'image/png',data:'base64'}]}})
  assert.deepEqual(image.images, [{index:0,name:'图片 1'}])
})

test('partial native turn boundaries retain a visible completeness flag and never invent usage', () => {
  const answer = parse({type:'agentMessage',id:'answer',text:'Done',phase:'final_answer'})
  const complete = withCodexTurnEnds([answer], [{id:'turn',status:'completed',completedAt:3,durationMs:2000,items:[{type:'agentMessage',id:'answer',phase:'final_answer'}]}], false)
  assert.equal(complete.at(-1)?.turn?.partial, true)
  assert.equal(complete.at(-1)?.turn?.tokens, undefined)
  const cited = parse({type:'agentMessage',id:'cited',text:'Answer',memoryCitation:{entries:[{path:'MEMORY.md',lineStart:2,lineEnd:5,note:'prior choice'}]}})
  assert.deepEqual(cited.memoryCitations,[{path:'MEMORY.md',lineStart:2,lineEnd:5,note:'prior choice'}])
  assert.equal(codexToolDetails({type:'mcpToolCall',status:'completed',result:{isError:true,content:[{type:'text',text:'Tool rejected'}]}}).status,'error')
})
