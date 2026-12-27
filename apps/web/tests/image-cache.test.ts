import test from 'node:test'
import assert from 'node:assert/strict'
import {
  clearViewerImageCache,
  getCachedViewerImage,
  loadCachedViewerImage,
  type ViewerImage,
} from '@kona/web/image-viewer'

const makeImage = (id: string): ViewerImage => ({
  id,
  alt: id,
  file: { kind: 'image', path: `${id}.png`, size: 10, revision: 'a'.repeat(64), mime: 'image/png', data: 'AA==' },
})

test('loadCachedViewerImage caches hits, deduplicates in-flight loads, and bypasses on force', async () => {
  clearViewerImageCache()
  let calls = 0
  let release!: (image: ViewerImage) => void
  const loader = () => {
    calls++
    return new Promise<ViewerImage>(resolve => { release = resolve })
  }

  const p1 = loadCachedViewerImage('k1', loader)
  const p2 = loadCachedViewerImage('k1', loader)
  assert.equal(calls, 1)
  release(makeImage('img1'))
  const [r1, r2] = await Promise.all([p1, p2])
  assert.equal(r1?.id, 'img1')
  assert.equal(r2?.id, 'img1')

  const r3 = await loadCachedViewerImage('k1', async () => { calls++; return makeImage('img2') })
  assert.equal(calls, 1)
  assert.equal(r3?.id, 'img1')

  const r4 = await loadCachedViewerImage('k1', async () => { calls++; return makeImage('img2') }, true)
  assert.equal(calls, 2)
  assert.equal(r4?.id, 'img2')
})

test('loadCachedViewerImage never caches errors or null and bounds size via LRU eviction', async () => {
  clearViewerImageCache()
  await assert.rejects(loadCachedViewerImage('err', async () => { throw new Error('boom') }))
  assert.equal(getCachedViewerImage('err'), undefined)
  assert.equal(await loadCachedViewerImage('nil', async () => null), null)
  assert.equal(getCachedViewerImage('nil'), undefined)

  for (let i = 0; i < 125; i++) {
    await loadCachedViewerImage(`item:${i}`, async () => makeImage(`img:${i}`))
  }
  assert.equal(getCachedViewerImage('item:0'), undefined, 'oldest entries are evicted past 120')
  assert.equal(getCachedViewerImage('item:4'), undefined)
  assert.equal(getCachedViewerImage('item:5')?.id, 'img:5')
  assert.equal(getCachedViewerImage('item:124')?.id, 'img:124')
})
