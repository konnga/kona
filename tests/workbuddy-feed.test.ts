import test from 'node:test'
import assert from 'node:assert/strict'
import { WorkBuddyFeed, emptyWorkBuddyFeed } from '../src/renderer/src/workbuddy-feed.ts'
import type { WorkBuddyMessage, WorkBuddyMessagePage, WorkBuddyMessageQuery } from '../src/shared/workbuddy.ts'

const message = (i: number, text = `Message ${i}`): WorkBuddyMessage => ({ id: `m${i}`, role: 'assistant', text, type: 'text', createdAt: new Date(1796227200000 + i * 1000).toISOString() })
function clock() {
  let next: (() => void) | undefined, delay = 0
  return { set: (action: () => void, ms: number) => { next = action; delay = ms; return 1 }, clear: () => { next = undefined }, tick: () => { const action = next; next = undefined; action?.() }, delay: () => delay, scheduled: () => !!next }
}

test('inbox polling uses latest ID, updates messages in place, shifts older offsets and stops while hidden', async () => {
  const timer = clock(), state = emptyWorkBuddyFeed(), requests: WorkBuddyMessageQuery[] = []
  let page: WorkBuddyMessagePage = { messages: [message(1), message(2)], nextOffset: 100 }
  const feed = new WorkBuddyFeed(state, { workbuddyMessages: async input => { requests.push(input ?? {}); return page } }, timer)
  feed.setActive(true); await feed.whenIdle(); assert.deepEqual(requests[0], { offset: 0 }); assert.equal(timer.delay(), 5000)
  page = { messages: [message(2, 'Changed'), message(3)], nextOffset: null }
  timer.tick(); await feed.whenIdle(); assert.deepEqual(requests[1], { afterId: 'm2' })
  assert.deepEqual(state.messages.map(m => m.text), ['Message 1', 'Changed', 'Message 3']); assert.equal(state.nextOffset, 101)
  page = { messages: [message(0)], nextOffset: null }; await feed.earlier()
  assert.deepEqual(requests[2], { offset: 101 }); assert.equal(state.messages[0]?.id, 'm0')
  feed.setActive(false); assert.equal(timer.scheduled(), false)
  timer.tick(); assert.equal(requests.length, 3)
})

test('closing or reauthorizing discards a late response; reopening waits before starting another request', async () => {
  const state = emptyWorkBuddyFeed(), timer = clock(), pending: Array<(page: WorkBuddyMessagePage) => void> = []
  const feed = new WorkBuddyFeed(state, { workbuddyMessages: () => new Promise(resolve => pending.push(resolve)) }, timer)
  feed.setActive(true); await Promise.resolve(); const old = feed.whenIdle()
  feed.reset(); feed.setActive(true); assert.equal(pending.length, 1)
  pending[0]!({ messages: [message(1, 'old account')], nextOffset: null }); await old; await Promise.resolve()
  assert.equal(state.messages.length, 0)
  assert.equal(pending.length, 2)
  const fresh = feed.whenIdle(); pending[1]!({ messages: [message(2, 'new account')], nextOffset: null }); await fresh
  assert.equal(state.messages[0]?.text, 'new account'); feed.reset()
})

test('read failures back off without erasing messages; duplicate older pages and oversized history are bounded', async () => {
  const state = emptyWorkBuddyFeed(), timer = clock()
  let page: WorkBuddyMessagePage | Error = { messages: [message(1)], nextOffset: 100 }
  const feed = new WorkBuddyFeed(state, { workbuddyMessages: async () => { if (page instanceof Error) throw page; return page } }, timer)
  feed.setActive(true); await feed.whenIdle()
  page = new Error('Offline'); timer.tick(); await feed.whenIdle(); assert.equal(timer.delay(), 10000); assert.equal(state.messages[0]?.id, 'm1')
  timer.tick(); await feed.whenIdle(); assert.equal(timer.delay(), 20000)
  page = { messages: [message(1)], nextOffset: 200 }; await feed.earlier(); assert.match(state.error, /没有返回更早/); assert.equal(state.nextOffset, 100)
  page = { messages: Array.from({ length: 1500 }, (_, i) => message(i)), nextOffset: null }; await feed.refresh()
  assert.equal(state.messages.length, 1000); assert.equal(state.truncated, true); assert.equal(state.nextOffset, null); assert.equal(state.error, '')
  feed.reset()
})
