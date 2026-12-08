import test from 'node:test'
import assert from 'node:assert/strict'
import { HistoryReadQueue } from '../src/service/history-read-queue.ts'
test('history process capacity is reserved before async startup, prioritizes clicks, and release is idempotent', async () => {
  const queue = new HistoryReadQueue(2), first = await queue.acquire(false), second = await queue.acquire(false)
  const order: string[] = []
  const list = queue.acquire(false).then(release => { order.push('list'); return release })
  const read = queue.acquire(true).then(release => { order.push('read'); return release })
  first(); first(); const releaseRead = await read
  assert.deepEqual(order, ['read']); second(); const releaseList = await list
  assert.deepEqual(order, ['read', 'list']); releaseList(); releaseRead(); queue.close()
})
test('history queue bounds pending work and rejects queued work on shutdown without hanging', async () => {
  const queue = new HistoryReadQueue(1, 1), release = await queue.acquire()
  const pending = queue.acquire()
  await assert.rejects(queue.acquire(), /过多/)
  queue.close(); await assert.rejects(pending, /退出/); release(); await assert.rejects(queue.acquire(), /退出/)
})
