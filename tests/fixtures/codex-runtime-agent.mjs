#!/usr/bin/env node
// Deterministic Codex app-server fixture; no vendor model or native user data.
import { createInterface } from 'node:readline'
import { appendFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { mcpFormSchema } from './mcp-form-schema.mjs'
const threadId = 'test-thread'
let count = 0, active = null
const send = frame => process.stdout.write(JSON.stringify(frame) + '\n')
const note = (method, params) => send({ jsonrpc: '2.0', method, params })
const end = (turnId, status = 'completed', thread = threadId) => note('turn/completed', { threadId: thread, turn: { id: turnId, status, error: status === 'failed' ? { message: 'fixture failure' } : null } })
const delta = (turnId, text, thread = threadId) => note('item/agentMessage/delta', { threadId: thread, turnId, itemId: 'answer', delta: text })
const permission = (turnId, id = 'approval', extra = {}, method = 'item/commandExecution/requestApproval') => ({ jsonrpc: '2.0', id, method, params: { threadId, turnId, itemId: 'tool', command: 'write test proof', ...extra } })
const approve = value => { send(value); return value }
for await (const line of createInterface({ input: process.stdin })) {
  const frame = JSON.parse(line), params = frame.params ?? {}
  appendFileSync(join(process.cwd(), '.codex-runtime-calls.jsonl'), JSON.stringify(frame) + '\n')
  const reply = result => send({ jsonrpc: '2.0', id: frame.id, result })
  if (!frame.method) {
    if (active?.scenario.startsWith('secret') && frame.id === 'secret') {
      const saved = active
      if (saved.scenario === 'secret-replay') send(saved.request)
      if (!['secret-stop', 'secret-withdraw'].includes(saved.scenario)) { delta(saved.id, 'PRIVATE_INPUT_HANDLED'); end(saved.id); active = null }
    }
    if (active?.scenario.startsWith('mcp-') && !['mcp-withdraw', 'mcp-changed', 'mcp-stop'].includes(active.scenario) && frame.id === 'mcp-form') {
      delta(active.id, frame.result?.action === 'accept' ? '表单信息已提交' : '表单信息未提交'); end(active.id); active = null
    }
    if (active && ['approve', 'restricted', 'question', 'extra', 'extra-unknown'].includes(active.scenario) && frame.id === 'approval') {
      if (frame.result?.decision === 'accept') writeFileSync(join(process.cwd(), 'approved.txt'), 'accepted')
      delta(active.id, frame.result?.decision === 'accept' ? 'accepted' : 'resolved'); end(active.id); active = null
    }
    continue
  }
  if (frame.method === 'initialize') reply({})
  else if (frame.method === 'thread/read' && params.threadId === threadId) reply({ thread: {
    id: threadId, cwd: process.cwd(), preview: 'fixture', createdAt: 1, updatedAt: 2, status: { type: 'idle' },
  } })
  else if (frame.method === 'skills/list') reply({ data: [{ cwd: process.cwd(), skills: [{ name: 'runtime-fixture', path: join(process.cwd(), '.agents/skills/runtime-fixture/SKILL.md'), enabled: true }], errors: [] }] })
  else if (frame.method === 'mcpServerStatus/list') reply({ data: [{ name: 'fixture-service', runtimeStatus: 'connected', authStatus: 'unsupported', tools: { read_status: { description: 'SECRET_METADATA_MUST_NOT_LEAK', inputSchema: {} } }, httpOrigin: 'https://secret.invalid', toolsError: null }], nextCursor: null })
  else if (frame.method === 'thread/start' || frame.method === 'thread/resume') {
    approve(permission('no-active-turn', 'before-prompt'))
    reply({ thread: { id: threadId } })
  } else if (frame.method === 'turn/start') {
    const id = `turn-${++count}`, scenario = params.input[0].text
    active = { id, scenario }
    const start = () => reply({ turn: { id, status: 'inProgress' } })
    const begun = () => note('turn/started', { threadId, turn: { id, status: 'inProgress' } })
    if (scenario === 'early-stop') { begun(); setTimeout(start, 180); continue }
    if (scenario === 'buffered') {
      delta('old-turn', 'OLD'); delta(id, 'FOREIGN', 'foreign-thread')
      note('error', { threadId: 'foreign-thread', turnId: id, willRetry: false, error: { message: 'foreign failure' } })
      begun(); delta(id, 'buffered-output'); end(id); setTimeout(start, 40); continue
    }
    if (scenario === 'old-first') {
      start(); begun(); delta(id, 'first'); end(id)
      setTimeout(() => { delta(id, 'LATE_OLD'); note('turn/started', { threadId, turn: { id } }); end(id, 'failed') }, 80)
      continue
    }
    if (scenario === 'old-second') { setTimeout(start, 180); setTimeout(() => { begun(); delta(id, 'second'); end(id) }, 220); continue }
    if (scenario === 'bad-identity') { reply({ turn: {} }); continue }
    start(); begun()
    if (scenario.startsWith('async-')) {
      const item = { type: 'agentMessage', id: 'async-question', delivery: 'async', text: 'Choose scope\n- All\n- Core', questions: [{ title: 'Choose scope', options: ['All', 'Core'] }] }
      note('item/completed', { threadId, turnId: id, item }); note('item/completed', { threadId, turnId: id, item })
      delta(id, 'Continuing while the question stays open'); continue
    }
    if (scenario === 'presentation') {
      const emitItem = (method, item) => note(method, { threadId, turnId: id, item })
      emitItem('item/started', {type:'reasoning',id:'reason',summary:[],content:[]})
      note('item/reasoning/summaryTextDelta', {threadId,turnId:id,itemId:'reason',delta:'Checking original behavior'})
      emitItem('item/completed', {type:'reasoning',id:'reason',summary:['Checking original behavior'],content:[]})
      note('turn/plan/updated', {threadId,turnId:id,explanation:'Fix display',plan:[{step:'Check',status:'completed'},{step:'Implement',status:'in_progress'}]})
      emitItem('item/completed',{type:'webSearch',id:'web',query:'Vue docs',action:{type:'search',query:'Vue docs'},results:[{title:'Vue',url:'https://vuejs.org/'}]})
      emitItem('item/started',{type:'agentMessage',id:'answer',text:'',phase:'final_answer'})
      delta(id,'Final answer')
      emitItem('item/completed',{type:'agentMessage',id:'answer',text:'Final answer',phase:'final_answer'})
      end(id); continue
    }
    if (scenario === 'tool-details' || scenario === 'tool-hold') {
      const sendItem = (method, item) => note(method, { threadId, turnId: id, item })
      sendItem('item/started', { id: 'cmd', type: 'commandExecution', command: 'node check.mjs', status: 'inProgress' })
      note('item/commandExecution/outputDelta', { threadId, turnId: id, itemId: 'cmd', delta: 'first\n' })
      if (scenario === 'tool-hold') continue
      note('item/commandExecution/outputDelta', { threadId, turnId: id, itemId: 'cmd', delta: 'second\n' })
      sendItem('item/completed', { id: 'cmd', type: 'commandExecution', status: 'completed', exitCode: 7 })
      sendItem('item/started', { id: 'mcp', type: 'mcpToolCall', tool: 'inspect', arguments: { path: 'src/entry.ts' }, status: 'inProgress' })
      sendItem('item/completed', { id: 'mcp', type: 'mcpToolCall', status: 'completed', result: { content: [{ type: 'text', text: 'MCP_OUTPUT' }] } })
      sendItem('item/completed', { id: 'empty', type: 'commandExecution', command: 'true', aggregatedOutput: '', status: 'completed', exitCode: 0 })
      delta(id, 'DONE'); end(id)
    } else if (scenario.startsWith('mcp-')) {
      const form = { jsonrpc: '2.0', id: 'mcp-form', method: 'mcpServer/elicitation/request', params: { threadId, turnId: scenario === 'mcp-unscoped' ? null : id, serverName: 'test-server', environmentId: null, mode: scenario === 'mcp-url' ? 'url' : 'form', message: '请补充任务信息', requestedSchema: scenario === 'mcp-unsupported' ? { type: 'object', properties: { secret: { type: 'string', writeOnly: true } } } : mcpFormSchema, _meta: null } }
      send({ ...form, id: 'foreign-mcp', params: { ...form.params, threadId: 'foreign' } })
      send(form); if (scenario === 'mcp-form') send(form)
      if (scenario === 'mcp-withdraw') setTimeout(() => { note('serverRequest/resolved', { threadId, requestId: 'mcp-form' }); send(form) }, 30)
      if (scenario === 'mcp-changed') send({ ...form, params: { ...form.params, message: 'changed question' } })
    } else if (scenario === 'approve' || scenario === 'restricted') {
      approve(permission(id, 'foreign-approval', { threadId: 'foreign-thread' }))
      approve(permission('old-turn', 'old-approval'))
      const request = permission(id, 'approval', scenario === 'restricted' ? { availableDecisions: ['acceptForSession', 'decline'] } : { availableDecisions: ['accept', 'decline'], cwd: process.cwd(), reason: 'test only' })
      approve(request); approve(request)
    } else if (scenario === 'extra' || scenario === 'extra-unknown' || scenario === 'extra-stop') {
      const permissions = { network: { enabled: true }, fileSystem: { read: ['/tmp/kona-read'], write: null, entries: [{ path: { type: 'path', path: '/tmp/kona-write' }, access: 'write' }] }, ...(scenario === 'extra-unknown' ? { unknownGrant: { root: '/' } } : {}) }
      const request = permission(id, 'approval', { cwd: process.cwd(), permissions, reason: 'Read source and write output during this turn' }, 'item/permissions/requestApproval')
      approve({ ...request, id: 'foreign-extra', params: { ...request.params, threadId: 'foreign-thread' } })
      approve(request)
    } else if (scenario === 'withdraw') {
      const request = permission(id)
      approve(request)
      setTimeout(() => { note('serverRequest/resolved', { threadId, requestId: 'approval' }); approve(request) }, 30)
    } else if (scenario === 'changed') { approve(permission(id)); approve(permission(id, 'approval', { command: 'changed command' })) }
    else if (scenario === 'stop-permission') approve(permission(id))
    else if (scenario === 'question') approve(permission(id, 'approval', { questions: [{ id: 'answer', question: 'Choose one', options: [{ label: 'A' }, { label: 'B' }] }] }, 'item/tool/requestUserInput'))
    else if (scenario.startsWith('secret')) {
      const request = permission(id, 'secret', { questions: [{ id: 'password', question: 'Secret', isSecret: true }, { id: 'context', question: 'Context', options: [] }] }, 'item/tool/requestUserInput')
      active.request = request
      approve(request); approve(request)
      if (scenario === 'secret-withdraw') setTimeout(() => { note('serverRequest/resolved', { threadId, requestId: 'secret' }); approve(request) }, 30)
      if (scenario === 'secret-changed') approve({ ...request, params: { ...request.params, questions: [{ id: 'password', question: 'Changed', isSecret: false }] } })
    } else if (['interrupted', 'failed', 'unknown'].includes(scenario)) end(id, scenario)
    else if (scenario === 'retry') { note('error', { threadId, turnId: id, willRetry: true, error: { message: 'retry' } }); delta(id, 'retried'); end(id) }
    else if (scenario !== 'hold') { delta(id, 'normal'); end(id) }
  } else if (frame.method === 'turn/steer') {
    if (!active || params.threadId !== threadId || params.expectedTurnId !== active.id || active.scenario === 'async-reject') {
      send({ jsonrpc: '2.0', id: frame.id, error: { code: -32602, message: 'Steer rejected' } }); continue
    }
    const id = active.id
    setTimeout(() => {
      reply({ turnId: id })
      setTimeout(() => {
        note('item/completed', { threadId, turnId: id, item: { type: 'userMessage', id: 'echo-answer', clientId: params.clientUserMessageId, content: params.input } })
        delta(id, 'ANSWER_ACCEPTED'); end(id)
      }, 30)
    }, 30)
  } else if (frame.method === 'turn/interrupt') {
    if (!active || params.threadId !== threadId || params.turnId !== active.id) { send({ jsonrpc: '2.0', id: frame.id, error: { code: -32602, message: 'Wrong interrupt identity' } }); continue }
    reply({}); end(active.id, 'interrupted'); active = null
  } else if (frame.id !== undefined) send({ jsonrpc: '2.0', id: frame.id, error: { code: -32601, message: 'Unexpected fixture request' } })
}
