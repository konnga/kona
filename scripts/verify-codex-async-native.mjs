// Actual installed Codex, ephemeral thread, isolated directory. No user chat is resumed.
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { CodexDriver } from '../src/service/agents/codex.ts'
const cwd = await mkdtemp(join(tmpdir(), 'kona-codex-async-native-'))
const report = { passed: false, actualAgent: 'installed Codex', events: [], asyncQuestion: false, answerAccepted: false }
let driver, answer, timer
try {
  driver = new CodexDriver({ command: process.env.KONA_CODEX_BINARY || '/Users/cheng/.local/bin/codex', cwd, nativeId: null, model: process.env.KONA_CODEX_MODEL || '', probe: true }, event => {
    if (event.type !== 'item') return
    const item = event.item
    report.events.push({ key: item.key, nativeItemId: item.nativeItemId, kind: item.kind, state: item.state, text: item.text.slice(0, 800), resolution: item.questionSet?.resolution, reply: !!item.questionReplies?.length })
    if (item.questionSet?.resolution === 'pending' && !answer) {
      report.asyncQuestion = true
      answer = Promise.resolve().then(() => driver.answer({ sessionId: 'verification', requestId: item.requestId, allowed: true,
        answers: Object.fromEntries(item.questionSet.questions.map(q => [q.id, 'KONA_ASYNC_VERIFIED'])) })).then(() => { report.answerAccepted = true })
      answer.catch(() => {})
    } else if (item.state === 'pending' && item.requestId && !item.nonBlocking) driver.answer({ sessionId: 'verification', requestId: item.requestId, allowed: false })
  })
  timer = setTimeout(() => driver.dispose(), 60000)
  await driver.ready()
  await driver.prompt('This is an isolated integration test of request_user_input_async. Do not read or modify files or run commands. Call request_user_input_async once with one question titled "Which verification token?" and no suggested options. Continue briefly while the answer arrives, then repeat the user supplied token in your final reply. Do not guess the token. If that tool is unavailable, state ASYNC_TOOL_UNAVAILABLE and finish.')
  await answer
  assert(report.asyncQuestion, 'The real Codex runtime did not emit an async question')
  assert(report.answerAccepted, 'The real Codex runtime did not acknowledge the answer')
  assert(report.events.some(e => e.kind === 'assistant' && e.text.includes('KONA_ASYNC_VERIFIED')), 'The real model did not receive the answer')
  assert.equal(new Set(report.events.filter(e => e.reply).map(e => e.key)).size, 1, 'The user reply must keep one displayed identity across Codex echo events')
  report.passed = true
} catch (error) { report.error = String(error); process.exitCode = 1 }
finally {
  clearTimeout(timer); driver?.dispose(); if (driver) await driver.process.closed
  await writeFile('.verification/codex-async-native.json', JSON.stringify(report, null, 2))
  await writeFile(`.verification/codex-async-native-${Date.now()}.json`, JSON.stringify(report, null, 2))
  await rm(cwd, { recursive: true, force: true })
  console.log(JSON.stringify(report, null, 2))
}
