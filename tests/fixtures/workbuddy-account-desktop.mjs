// Boots the actual production main with synthetic vendor HTTP and browser interception.
import { app, shell } from 'electron'
import { fileURLToPath } from 'node:url'
const fixture = globalThis.konaWorkbuddyAccountFixture = { urls: [], calls: [], waiting: false, multiple: false, serial: 0 }
const nativeFetch = globalThis.fetch
const json = (data, code = 0) => new Response(JSON.stringify({ code, data }), { headers: { 'Content-Type': 'application/json' } })
globalThis.fetch = async (input, init) => {
 const url = new URL(String(input))
 if (!['copilot.tencent.com','www.workbuddy.ai'].includes(url.hostname)) return nativeFetch(input, init)
 fixture.calls.push({ host: url.hostname, path: url.pathname })
 const edition = url.hostname === 'copilot.tencent.com' ? 'workbuddy' : 'workbuddy-ai'
 if (url.pathname.endsWith('/state')) { const state = fixture.multiple ? `${edition}-${++fixture.serial}` : edition; return json({ state, authUrl: `https://${edition === 'workbuddy' ? 'www.workbuddy.cn' : 'www.workbuddy.ai'}/login?state=${state}` }) }
 const identity = fixture.multiple ? url.searchParams.get('state') || edition : edition
 if (fixture.waiting) return json(null, url.pathname.endsWith('/token') ? 11217 : 12151)
 if (url.pathname.endsWith('/token')) return json({ accessToken: `SYNTHETIC_ACCOUNT_${identity}`, refreshToken: `SYNTHETIC_REFRESH_${identity}`, expiresIn: 3600, refreshExpiresIn: 7200 })
 if (url.pathname.endsWith('/account')) return json({ uid: `test-${identity}`, nickname: edition === 'workbuddy' ? '测试国内账号' : 'Test international account' })
 throw new Error('Unexpected synthetic account path')
}
shell.openExternal = async url => { fixture.urls.push(url) }
await import(fileURLToPath(new URL('../../out/main/index.js', import.meta.url)))
