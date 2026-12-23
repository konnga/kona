import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { z } from 'zod'
import { createServiceRouter } from '@kona/service/rpc'
import { getLocale, isCatalogLoaded, setLocale } from '@kona/shared/i18n'

test('service RPC router registers every preload runtimeCall method and runtime-request target', () => {
  const router = createServiceRouter()
  const preloadSrc = readFileSync(resolve('apps/desktop/src/preload/index.ts'), 'utf8')
  const preloadMethods = [...preloadSrc.matchAll(/runtimeCall\s*\(\s*\{\s*method:\s*'([^']+)'/g)].map(m => m[1]!)
  assert.ok(preloadMethods.length > 200, `Expected >200 preload RPC methods, got ${preloadMethods.length}`)

  const missingFromRouter = preloadMethods.filter(method => !router.has(method))
  assert.deepEqual(missingFromRouter, [], `Preload methods missing in service RPC router: ${missingFromRouter.join(', ')}`)

  const runtimeReqSrc = readFileSync(resolve('apps/desktop/src/main/runtime-request.ts'), 'utf8')
  const targetBlock = /const accountTargets[\s\S]*?\{([\s\S]*?)\}/.exec(runtimeReqSrc)?.[1] ?? ''
  const targetMethods = [...targetBlock.matchAll(/'([^']+)':/g)].map(m => m[1]!)
  assert.ok(targetMethods.length > 10)
  const missingTargets = targetMethods.filter(method => !router.has(method))
  assert.deepEqual(missingTargets, [], `runtime-request targets missing in service RPC router: ${missingTargets.join(', ')}`)
})

test('service RPC router rejects malformed or unknown payloads with ZodError', () => {
  const router = createServiceRouter()
  const ctx = { manager: {} as never, privateInput: false }

  assert.throws(() => router.dispatch(null, ctx), err => err instanceof z.ZodError)
  assert.throws(() => router.dispatch({}, ctx), err => err instanceof z.ZodError)
  assert.throws(() => router.dispatch({ method: 'does.not.exist' }, ctx), err => err instanceof z.ZodError)
  assert.throws(() => router.dispatch({ method: 'usage.price-settings', unexpected: true }, ctx), err => err instanceof z.ZodError)
})

test('internal.locale-set lazily loads the requested catalog before activating locale', async () => {
  const router = createServiceRouter()
  const ctx = { manager: {} as never, privateInput: false }
  const prev = getLocale()
  try {
    await router.dispatch({ method: 'internal.locale-set', locale: 'en' }, ctx)
    assert.equal(getLocale(), 'en')
    assert.equal(isCatalogLoaded('en'), true)
  } finally {
    setLocale(prev)
  }
})
