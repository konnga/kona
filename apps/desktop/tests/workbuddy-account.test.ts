import test from 'node:test'
import assert from 'node:assert/strict'
import { WorkbuddyAccount } from '@kona/desktop/main/workbuddy-account'
import type { CredentialStore } from '@kona/desktop/main/credential-store'
import type { WorkbuddyAccountSession } from '@kona/desktop/main/workbuddy-account'
class Memory implements CredentialStore {
  value: unknown = null
  async read() { return this.value }
  async write(value: unknown) { this.value = structuredClone(value) }
  async clear() { this.value = null }
}
const json = (data: unknown, code = 0, status = 200) => new Response(JSON.stringify({ code, data }), { status })
const seed = (): WorkbuddyAccountSession => ({ access: 'SYNTHETIC_ACCESS', refresh: 'SYNTHETIC_REFRESH', expiresAt: Date.now() + 500, refreshExpiresAt: Date.now() + 600000, uid: 'user', domain: '', enterpriseId: '', name: 'User' })
async function until(predicate: () => Promise<boolean> | boolean) { for (let i = 0; i < 200; i++) { if (await predicate()) return; await new Promise(resolve => setTimeout(resolve, 5)) }; assert.fail('Login fixture timeout') }

test('invalid WorkBuddy account data stays intact until explicit removal, then status recovers', async () => {
  const store = new Memory(); store.value = { invalid: true }
  const account = new WorkbuddyAccount('workbuddy', store, async () => {}, () => {})
  await assert.rejects(() => account.status(), /不兼容/); assert.deepEqual(store.value, { invalid: true })
  await account.forget(); assert.equal(store.value, null); assert.equal((await account.status()).signedIn, false); account.close()
})

test('WorkBuddy browser sign-in binds edition, stores complete credentials and never returns tokens to UI', async () => {
  for (const id of ['workbuddy', 'workbuddy-ai'] as const) {
    const store = new Memory(), urls: string[] = [], calls: string[] = []
    const origin = id === 'workbuddy' ? 'https://copilot.tencent.com' : 'https://www.workbuddy.ai', login = id === 'workbuddy' ? 'https://www.workbuddy.cn' : origin
    const account = new WorkbuddyAccount(id, store, async url => { urls.push(url) }, () => {}, async (input, init) => {
      const u = new URL(String(input)); assert.equal(u.origin, origin); assert.equal(init?.redirect, 'error'); calls.push(u.pathname)
      if (u.pathname.endsWith('/state')) return json({ state: 'opaque-test-state', authUrl: login + '/login?state=opaque-test-state' })
      assert.equal(u.searchParams.get('state'), 'opaque-test-state')
      if (u.pathname.endsWith('/token')) return json({ accessToken: 'SYNTHETIC_ACCESS', refreshToken: 'SYNTHETIC_REFRESH', expiresIn: 3600, refreshExpiresIn: 7200 })
      return json({ uid: 'user', nickname: 'Test account' })
    }, 1)
    await account.begin(); await until(async () => !(await account.status()).signingIn)
    const status = await account.status(); assert(status.signedIn); assert.equal(status.name, 'Test account')
    assert(!JSON.stringify(status).includes('SYNTHETIC')); assert.equal(new URL(urls[0]!).origin, login)
    assert(new URL(urls[0]!).searchParams.get('loginSessionId')); assert.equal((await account.credential()).access, 'SYNTHETIC_ACCESS')
    await account.forget(); assert.equal(store.value, null); assert.equal((await account.status()).signedIn, false); account.close()
  }
})

test('WorkBuddy rejects foreign login hosts and cancelled late replies cannot save credentials', async () => {
  let opened = 0
  const foreign = new WorkbuddyAccount('workbuddy', new Memory(), async () => { opened++ }, () => {}, async () => json({ state: 's', authUrl: 'https://attacker.invalid/login' }))
  await assert.rejects(() => foreign.begin(), /登录地址/); assert.equal(opened, 0); foreign.close()
  const store = new Memory(); let release: ((value: Response) => void) | undefined
  const account = new WorkbuddyAccount('workbuddy', store, async () => {}, () => {}, async input => {
    if (String(input).includes('/state?')) return json({ state: 's', authUrl: 'https://www.workbuddy.cn/login' })
    return new Promise(resolve => { release = resolve })
  }, 1)
  await account.begin(); await until(() => !!release); account.cancel()
  release!(json({ accessToken: 'SYNTHETIC_ACCESS', expiresIn: 3600 }))
  await until(async () => !(await account.status()).signingIn)
  assert.equal(store.value, null); assert.equal((await account.status()).signedIn, false); account.close()
})

test('WorkBuddy refresh is serialized and consumed durably before request; lost result is never replayed', async () => {
  for (const fail of [false, true]) {
    const store = new Memory(); store.value = seed(); let count = 0
    const account = new WorkbuddyAccount('workbuddy', store, async () => {}, () => {}, async (_input, init) => {
      count++; assert.equal((store.value as WorkbuddyAccountSession).refresh, '')
      assert.equal(new Headers(init?.headers).get('X-Refresh-Token'), 'SYNTHETIC_REFRESH')
      await new Promise(resolve => setTimeout(resolve, 20))
      if (fail) throw new Error('SYNTHETIC_SECRET_IN_VENDOR_ERROR')
      return json({ accessToken: 'NEW_ACCESS', refreshToken: 'NEW_REFRESH', expiresIn: 3600, refreshExpiresIn: 7200 })
    })
    const results = await Promise.allSettled([account.credential(), account.credential()]); assert.equal(count, 1)
    if (fail) {
      assert(results.every(result => result.status === 'rejected'))
      await assert.rejects(() => account.credential(), /重新登录/); assert.equal(count, 1)
      assert(!JSON.stringify(await account.status()).includes('SYNTHETIC_SECRET'))
    } else { assert(results.every(result => result.status === 'fulfilled')); assert.equal((store.value as WorkbuddyAccountSession).refresh, 'NEW_REFRESH') }
    account.close()
  }
})
