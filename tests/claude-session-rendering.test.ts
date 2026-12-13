import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { ClaudeHistory } from '../src/service/agents/claude-history.ts'
import { ClaudeContent } from '../src/service/agents/claude-content.ts'
import { computeClaudeMetrics } from '../src/service/agents/claude-jsonl.ts'
import { claudeToolPresentation, parseLocalCommandText, parseTaskNotification } from '../src/service/agents/claude-presentation.ts'
import { conversationEntries } from '../src/renderer/src/conversation-presentation.ts'
import type { DriverItem } from '../src/service/agents/driver.ts'

test('Claude tool presentation maps built-in tools, diffs, links, and deferred large outputs', () => {
  const fetch = claudeToolPresentation('WebFetch', { url: 'https://mole.fit/releases.md', prompt: 'check' }, {
    id: 't1', phase: 'complete', resultText: 'aborted', isError: true,
  })
  assert.equal(fetch.nativeType, 'webSearch')
  assert.equal(fetch.tool.category, 'web')
  assert.equal(fetch.tool.summary, '获取网页 https://mole.fit/releases.md')
  assert.deepEqual(fetch.tool.links, [{ title: 'https://mole.fit/releases.md', url: 'https://mole.fit/releases.md' }])
  assert.equal(fetch.state, 'error')

  const edit = claudeToolPresentation('Edit', { file_path: '/project/src/app.ts', old_string: 'const a = 1', new_string: 'const a = 2' }, {
    id: 't2', phase: 'complete', resultText: 'ok', isError: false,
    toolUseResult: {
      filePath: '/project/src/app.ts',
      structuredPatch: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: ['-const a = 1', '+const a = 2'] }],
    },
  })
  assert.equal(edit.nativeType, 'fileChange')
  assert.equal(edit.tool.summary, '修改 app.ts')
  assert.deepEqual(edit.tool.files, [{ path: '/project/src/app.ts', change: 'update' }])
  assert.equal(edit.tool.diffs?.length, 1)
  assert.match(edit.tool.diffs![0]!.diff, /-const a = 1\n\+const a = 2/)

  const bash = claudeToolPresentation('Bash', { command: 'rg "foo" src/', description: 'Search foo' }, {
    id: 't3', phase: 'complete', resultText: 'src/a.ts:1:foo', isError: false,
  })
  assert.equal(bash.nativeType, 'commandExecution')
  assert.deepEqual(bash.tool.commandActions, ['search'])
  assert.equal(bash.tool.summary, 'Search foo')
  assert.equal(bash.tool.input, 'rg "foo" src/')

  const large = claudeToolPresentation('Read', { file_path: '/project/big.txt', offset: 1, limit: 100 }, {
    id: 't4', phase: 'complete', resultText: 'x'.repeat(40_000), isError: false, deferLargeOutput: true,
  })
  assert.equal(large.tool.summary, '读取 big.txt:1-100')
  assert.equal(large.tool.outputDeferred, true)
  assert.equal(large.tool.output, undefined)

  const mcp = claudeToolPresentation('mcp__github__list_issues', { repo: 'kona' }, { id: 't5', phase: 'complete', resultText: '[]', isError: false })
  assert.equal(mcp.tool.category, 'mcp')
  assert.equal(mcp.tool.summary, 'github / list_issues')
})

test('Claude XML parsers extract task notifications and local commands cleanly', () => {
  const notif = parseTaskNotification(`<task-notification>
<task-id>sub123</task-id>
<tool-use-id>call_1</tool-use-id>
<status>completed</status>
<summary>Agent "Audit engine" finished</summary>
<result>Found 3 issues</result>
<usage><subagent_tokens>133318</subagent_tokens><tool_uses>37</tool_uses><duration_ms>735705</duration_ms></usage>
</task-notification>`)
  assert.deepEqual(notif, {
    taskId: 'sub123',
    toolUseId: 'call_1',
    status: 'completed',
    summary: 'Agent "Audit engine" finished',
    result: 'Found 3 issues',
    tokens: 133318,
    toolUses: 37,
    durationMs: 735705,
  })

  assert.equal(parseLocalCommandText('<local-command-caveat>caveat</local-command-caveat>')?.empty, true)
  const compact = parseLocalCommandText('<command-name>/compact</command-name><local-command-stdout>\x1b[2mCompacted\x1b[22m</local-command-stdout>')
  assert.equal(compact?.title, '本地命令 · /compact')
  assert.match(compact?.body ?? '', /\/compact/)
  assert.match(compact?.body ?? '', /Compacted/)
})

test('ClaudeHistory reads full JSONL with subagents, live activity, deferred items, and deduplicated metrics', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'kona-claude-rich-')))
  const cwd = join(root, 'project')
  const config = join(root, 'config')
  const sessionId = randomUUID()
  mkdirSync(cwd)
  const projectDir = join(config, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'))
  const subagentsDir = join(projectDir, sessionId, 'subagents')
  mkdirSync(subagentsDir, { recursive: true })

  const now = Date.now()
  const ts = (offsetMs: number) => new Date(now + offsetMs).toISOString()
  const bigContent = 'line\n'.repeat(10_000)

  const mainLines = [
    { type: 'user', sessionId, cwd, uuid: 'u1', parentUuid: null, timestamp: ts(-10_000), message: { role: 'user', content: 'Audit this repo' } },
    {
      type: 'assistant', sessionId, cwd, uuid: 'a1', parentUuid: 'u1', timestamp: ts(-9_500),
      message: {
        id: 'msg_1', model: 'claude-sonnet-4-6', stop_reason: 'tool_use',
        usage: { input_tokens: 1000, cache_read_input_tokens: 4000, cache_creation_input_tokens: 0, output_tokens: 200 },
        content: [{ type: 'thinking', thinking: 'Let me inspect files and spawn a subagent.' }],
      },
    },
    {
      type: 'assistant', sessionId, cwd, uuid: 'a2', parentUuid: 'a1', timestamp: ts(-9_400),
      message: {
        id: 'msg_1', model: 'claude-sonnet-4-6', stop_reason: 'tool_use',
        // Same message.id repeats usage — must be deduplicated in metrics!
        usage: { input_tokens: 1000, cache_read_input_tokens: 4000, cache_creation_input_tokens: 0, output_tokens: 200 },
        content: [{ type: 'tool_use', id: 'tool_read', name: 'Read', input: { file_path: join(cwd, 'README.md') } }],
      },
    },
    {
      type: 'assistant', sessionId, cwd, uuid: 'a3', parentUuid: 'a2', timestamp: ts(-9_300),
      message: {
        id: 'msg_1', model: 'claude-sonnet-4-6', stop_reason: 'tool_use',
        usage: { input_tokens: 1000, cache_read_input_tokens: 4000, cache_creation_input_tokens: 0, output_tokens: 200 },
        content: [{ type: 'tool_use', id: 'tool_agent', name: 'Agent', input: { subagent_type: 'Explore', description: 'Audit engine', prompt: 'Inspect engine/', run_in_background: true } }],
      },
    },
    {
      type: 'user', sessionId, cwd, uuid: 'r1', parentUuid: 'a2', timestamp: ts(-9_000),
      message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tool_read', content: bigContent }] },
    },
    {
      type: 'user', sessionId, cwd, uuid: 'r2', parentUuid: 'a3', timestamp: ts(-8_900),
      message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tool_agent', content: 'Async agent launched.' }] },
      toolUseResult: { isAsync: true, status: 'async_launched', agentId: 'sub_abc123', description: 'Audit engine', resolvedModel: 'claude-sonnet-4-6[1m]' },
    },
    {
      type: 'assistant', sessionId, cwd, uuid: 'a4', parentUuid: 'r2', timestamp: ts(-8_000),
      message: {
        id: 'msg_2', model: 'claude-sonnet-4-6', stop_reason: 'end_turn',
        usage: { input_tokens: 1500, cache_read_input_tokens: 6000, cache_creation_input_tokens: 0, output_tokens: 150 },
        content: [{ type: 'text', text: 'Launched background Explore subagent.' }],
      },
    },
    { type: 'system', subtype: 'turn_duration', durationMs: 2000, sessionId, cwd, uuid: 'sys1', parentUuid: 'a4', timestamp: ts(-8_000) },
  ]
  writeFileSync(join(projectDir, `${sessionId}.jsonl`), mainLines.map(v => JSON.stringify(v)).join('\n') + '\n')

  // Write an active (unfinished) subagent
  writeFileSync(join(subagentsDir, 'agent-sub_abc123.meta.json'), JSON.stringify({
    agentType: 'Explore', description: 'Audit engine', toolUseId: 'tool_agent', spawnDepth: 1, requestShape: 'background', model: 'claude-sonnet-4-6[1m]', finished: false,
  }))
  const subLines = [
    { type: 'user', isSidechain: true, agentId: 'sub_abc123', sessionId, cwd, uuid: 'su1', parentUuid: null, timestamp: ts(-8_800), message: { role: 'user', content: 'Inspect engine/' } },
    {
      type: 'assistant', isSidechain: true, agentId: 'sub_abc123', sessionId, cwd, uuid: 'sa1', parentUuid: 'su1', timestamp: ts(-3_000),
      message: {
        id: 'sub_msg_1', model: 'claude-sonnet-4-6', stop_reason: 'tool_use',
        usage: { input_tokens: 2000, cache_read_input_tokens: 10000, cache_creation_input_tokens: 0, output_tokens: 400 },
        content: [{ type: 'tool_use', id: 'sub_t1', name: 'Grep', input: { pattern: 'TODO', path: join(cwd, 'engine') } }],
      },
    },
  ]
  writeFileSync(join(subagentsDir, 'agent-sub_abc123.jsonl'), subLines.map(v => JSON.stringify(v)).join('\n') + '\n')

  const reader = new ClaudeHistory(cwd, { CLAUDE_CONFIG_DIR: config })
  try {
    let observedWatchPaths: string[] = []
    const page = await reader.read(sessionId, undefined, paths => { observedWatchPaths = paths })
    assert.equal(observedWatchPaths.length, 2, 'watches both main jsonl and subagents directory')
    assert.equal(page.thread.active, true, 'running background subagent marks thread active')
    assert.equal(page.thread.model, 'claude-sonnet-4-6')
    assert.equal(page.activity?.state, 'running')
    assert.equal(page.currentWork?.subagents?.length, 1)
    assert.equal(page.currentWork?.subagents?.[0]?.id, 'sub_abc123')
    assert.equal(page.currentWork?.subagents?.[0]?.tokens, 12400)
    assert.match(page.currentWork?.subagents?.[0]?.lastActivity ?? '', /搜索 TODO/)
    assert.equal(page.thread.subagents?.length, 1)
    assert.equal(page.thread.subagents?.[0]?.id, 'sub_abc123')
    assert.equal(page.thread.subagents?.[0]?.description, 'Audit engine')
    assert.equal(page.thread.subagents?.[0]?.prompt, undefined)

    // Subagent item stays visible outside turn folding
    const entries = conversationEntries(page.items)
    const turn = entries.find(e => 'turn' in e)
    assert(turn && 'turn' in turn)
    assert(turn.visible.some(u => 'item' in u && u.item.nativeType === 'subAgent'), 'subAgent card stays visible in turn')

    // Deferred large tool output loads via reader.item()
    const readItem = page.items.find(i => i.nativeItemId === 'tool_read')
    assert.equal(readItem?.tool?.outputDeferred, true)
    const fullRead = await reader.item(sessionId, readItem!.turnId!, readItem!.nativeItemId!)
    assert.equal(fullRead.tool?.outputDeferred, undefined)
    assert.equal(fullRead.tool?.output, bigContent)

    // Subagent transcript loads via reader.subagent() and rejects invalid IDs
    const sub = await reader.subagent(sessionId, 'sub_abc123')
    assert.equal(sub.agent.id, 'sub_abc123')
    assert.equal(sub.agent.tokens, 12400)
    assert.equal(sub.items.length, 2)
    assert.equal(sub.items[1]?.tool?.summary, '搜索 TODO (engine)')
    await assert.rejects(() => reader.subagent(sessionId, '../escape'), /无效/)

    // Deduplicated metrics: msg_1 (5000 in + 200 out) + msg_2 (7500 in + 150 out) = 12850 total, context = 7500 / 200000
    const metrics = await reader.metrics(sessionId)
    assert.equal(metrics?.usage.tokens?.input, 12500)
    assert.equal(metrics?.usage.tokens?.output, 350)
    assert.equal(metrics?.usage.tokens?.total, 12850)
    assert.deepEqual(metrics?.usage.context, { used: 7500, limit: 200_000, basis: 'last-input' })
  } finally {
    await reader.close()
    rmSync(root, { recursive: true, force: true })
  }
})

test('Claude history reads the window variant from the requested model', () => {
  const assistant = {
    type: 'assistant',
    requestedModel: 'example-gateway[1m]',
    message: { id: 'first', model: 'example-gateway', usage: { input_tokens: 906, cache_read_input_tokens: 406_000, output_tokens: 5 } },
  }
  const newer = { type: 'assistant', message: { ...assistant.message, id: 'second' } }
  assert.deepEqual(computeClaudeMetrics([assistant], 1)?.usage.context, { used: 406_906, limit: 1_000_000, basis: 'last-input' })
  assert.equal(computeClaudeMetrics([assistant, newer], 1)?.usage.context?.limit, null)
})

test('Live ClaudeContent enriches tool calls, preserves tool identity on result, and updates subagent task events', () => {
  const items = new Map<string, DriverItem>()
  const content = new ClaudeContent(item => items.set(item.key, item))

  content.assistant({
    uuid: 'u1',
    message: {
      id: 'm1',
      content: [
        { type: 'tool_use', id: 'fetch1', name: 'WebFetch', input: { url: 'https://example.com' } },
        { type: 'tool_use', id: 'agent1', name: 'Agent', input: { subagent_type: 'Explore', description: 'Check UI' } },
      ],
    },
  })
  assert.equal(items.get('tool:fetch1')?.tool?.summary, '获取网页 https://example.com')
  assert.equal(items.get('tool:agent1')?.nativeType, 'subAgent')
  assert.equal(items.get('tool:agent1')?.details?.agents?.[0]?.status, 'running')

  content.toolResult('fetch1', 'HTTP 200', false)
  assert.equal(items.get('tool:fetch1')?.title, '获取网页 https://example.com')
  assert.equal(items.get('tool:fetch1')?.tool?.output, 'HTTP 200')
  assert.equal(items.get('tool:fetch1')?.state, 'done')

  content.system({ subtype: 'task_started', task_id: 'sub_live_1', tool_use_id: 'agent1', description: 'Check UI' })
  content.system({ subtype: 'task_progress', task_id: 'sub_live_1', tool_use_id: 'agent1', last_tool_name: 'Read', usage: { total_tokens: 4200, tool_uses: 3, duration_ms: 1500 } })
  assert.equal(items.get('tool:agent1')?.details?.agents?.[0]?.lastActivity, 'Read')
  assert.equal(items.get('tool:agent1')?.details?.agents?.[0]?.tokens, 4200)

  content.system({ subtype: 'task_notification', task_id: 'sub_live_1', tool_use_id: 'agent1', status: 'completed', summary: 'UI looks clean', usage: { total_tokens: 5100, tool_uses: 4, duration_ms: 2100 } })
  assert.equal(items.get('tool:agent1')?.state, 'done')
  assert.equal(items.get('tool:agent1')?.details?.agents?.[0]?.status, 'completed')
  assert.equal(items.get('tool:agent1')?.details?.agents?.[0]?.message, 'UI looks clean')

  // Partial JSON streaming via input_json_delta immediately surfaces tool target filename
  content.stream({ parent_tool_use_id: null, event: { type: 'message_start', message: { id: 'm_stream' } } })
  content.stream({ parent_tool_use_id: null, event: { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'write_1', name: 'Write' } } })
  content.stream({ parent_tool_use_id: null, event: { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"file_path": "/repo/engine/clitools.go", "content": "package main\\n' } } })
  assert.equal(items.get('tool:write_1')?.state, 'running')
  assert.equal(items.get('tool:write_1')?.tool?.summary, '写入 clitools.go')
  assert.deepEqual(items.get('tool:write_1')?.tool?.files, [{ path: '/repo/engine/clitools.go', change: 'update' }])
})

test('readClaudeSessionTranscript reads bounded tail when JSONL exceeds 32 MB instead of failing', async () => {
  const { readClaudeSessionTranscript } = await import('../src/service/agents/claude-jsonl.ts')
  const { openSync, writeSync, closeSync } = await import('node:fs')
  const home = mkdtempSync(join(tmpdir(), 'kona-claude-tail-'))
  try {
    const cwd = join(home, 'repo')
    const configDir = join(home, 'claude-config')
    const sessionId = '11111111-2222-4333-8444-555555555555'
    mkdirSync(cwd, { recursive: true })
    const encoded = realpathSync(cwd).replace(/[^a-zA-Z0-9]/g, '-')
    const dir = join(configDir, 'projects', encoded)
    mkdirSync(dir, { recursive: true })
    const file = join(dir, `${sessionId}.jsonl`)
    // Write a 33 MB sparse-padded JSONL file with a valid recent turn at the tail
    const fd = openSync(file, 'w')
    const earlyLine = JSON.stringify({ type: 'user', uuid: 'u-old', sessionId, message: { role: 'user', content: 'old turn' } }) + '\n'
    writeSync(fd, earlyLine, 0)
    const padOffset = 33 * 1024 * 1024
    const tail = [
      JSON.stringify({ type: 'user', uuid: 'u-tail', sessionId, timestamp: '2026-12-12T10:00:00.000Z', message: { role: 'user', content: 'Recent tail prompt' } }),
      JSON.stringify({ type: 'assistant', uuid: 'a-tail', sessionId, timestamp: '2026-12-12T10:00:02.000Z', message: { id: 'm-tail', role: 'assistant', model: 'claude-sonnet-5-5', content: [{ type: 'text', text: 'Tail answer ok' }] } }),
    ].join('\n') + '\n'
    writeSync(fd, '\n' + tail, padOffset)
    closeSync(fd)

    const result = await readClaudeSessionTranscript(
      { id: sessionId, agentId: 'claude', title: 'Large Session', cwd: realpathSync(cwd), createdAt: 1, updatedAt: 2, active: false, linkedSessionId: null },
      cwd,
      { CLAUDE_CONFIG_DIR: configDir },
    )
    assert.ok(result)
    assert.equal(result.model, 'claude-sonnet-5-5')
    assert.ok(result.items.some(item => item.kind === 'user' && item.text.includes('Recent tail prompt')))
    assert.ok(result.items.some(item => item.kind === 'assistant' && item.text.includes('Tail answer ok')))
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('Claude native history exposes user and tool_result images and reads validated PNG previews', async () => {
  const { readClaudeSessionTranscript, readClaudeNativeImage } = await import('../src/service/agents/claude-jsonl.ts')
  // Valid 1x1 transparent PNG
  const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
  const home = mkdtempSync(join(tmpdir(), 'kona-claude-img-'))
  try {
    const cwd = join(home, 'repo')
    const configDir = join(home, 'claude-config')
    const sessionId = '22222222-3333-4444-8555-666666666666'
    mkdirSync(cwd, { recursive: true })
    const encoded = realpathSync(cwd).replace(/[^a-zA-Z0-9]/g, '-')
    const dir = join(configDir, 'projects', encoded)
    mkdirSync(dir, { recursive: true })
    const file = join(dir, `${sessionId}.jsonl`)
    const lines = [
      JSON.stringify({
        type: 'user',
        uuid: 'u-img-1',
        sessionId,
        timestamp: '2026-12-13T10:00:00.000Z',
        message: {
          role: 'user',
          content: [
            { type: 'text', text: '[Image #14] 1A不错，但单配色我不太喜欢' },
            { type: 'image', source: { type: 'base64', media_type: 'image/png', data: pngBase64 } },
          ],
        },
      }),
      JSON.stringify({
        type: 'assistant',
        uuid: 'a-img-1',
        sessionId,
        timestamp: '2026-12-13T10:00:01.000Z',
        message: {
          id: 'm-1',
          role: 'assistant',
          content: [
            { type: 'tool_use', id: 'toolu_img_read', name: 'Read', input: { file_path: '/tmp/preview.png' } },
          ],
        },
      }),
      JSON.stringify({
        type: 'user',
        uuid: 'u-res-1',
        sessionId,
        timestamp: '2026-12-13T10:00:02.000Z',
        message: {
          role: 'user',
          content: [
            {
              type: 'tool_result',
              tool_use_id: 'toolu_img_read',
              content: [
                { type: 'image', source: { type: 'base64', media_type: 'image/png', data: pngBase64 } },
              ],
            },
          ],
        },
      }),
    ].join('\n') + '\n'
    writeFileSync(file, lines)

    const result = await readClaudeSessionTranscript(
      { id: sessionId, agentId: 'claude', title: 'Images', cwd: realpathSync(cwd), createdAt: 1, updatedAt: 2, active: false, linkedSessionId: null },
      cwd,
      { CLAUDE_CONFIG_DIR: configDir },
    )
    assert.ok(result)
    const userItem = result.items.find(item => item.kind === 'user')
    assert.ok(userItem)
    assert.deepEqual(userItem.images, [{ index: 0, name: 'Image #14' }])

    const userPreview = await readClaudeNativeImage(sessionId, userItem.turnId!, userItem.nativeItemId!, 0, cwd, { CLAUDE_CONFIG_DIR: configDir })
    assert.equal(userPreview.kind, 'image')
    assert.equal(userPreview.mime, 'image/png')
    assert.equal(userPreview.fileBacked, false)
    assert.equal(userPreview.data, pngBase64)

    const toolItem = result.items.find(item => item.kind === 'tool' && item.nativeItemId === 'toolu_img_read')
    assert.ok(toolItem)
    assert.deepEqual(toolItem.images, [{ index: 0, name: '图片 1' }])

    const toolPreview = await readClaudeNativeImage(sessionId, toolItem.turnId!, toolItem.nativeItemId!, 0, cwd, { CLAUDE_CONFIG_DIR: configDir })
    assert.equal(toolPreview.kind, 'image')
    assert.equal(toolPreview.mime, 'image/png')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

