import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { CurrencyPreferences, parseCurrencyRates } from '../src/main/currency.ts'
import { regionalCurrency, localCost } from '../src/shared/currency.ts'
import { deepseekApiBalance, deepseekHarnessBalance, parseHarnessCredentials, readDeepseekBalance, officialDeepSeekEndpoint } from '../src/service/agents/deepseek-balance.ts'
import { AgentUsageReader, type UsageContext } from '../src/service/agent-usage.ts'
import { visibleAgentUsage } from '../src/shared/agent-usage.ts'

const today=new Date().toISOString().slice(0,10)
const rates=[{date:today,base:'USD',quote:'CNY',rate:7},{date:today,base:'USD',quote:'EUR',rate:.9}]
const grant='version: 1\nrecords:\n  deepseek-account-platform/default:\n    kind: grant\n    payload:\n      version: 1\n      issuer: https://platform.deepseek.com\n      token: PRIVATE_GRANT_VALUE\n'
const wallet={code:0,data:{biz_code:0,biz_data:{normal_wallets:[{currency:'CNY',balance:'8.60059124'}],bonus_wallets:[{currency:'CNY',balance:'0'}]}}}
const balance={provider:'deepseek' as const,source:'harness-account' as const,amounts:[{currency:'CNY' as const,total:8.6,granted:0,toppedUp:8.6}]}

test('currency defaults follow explicit system region ahead of language',()=>{
 assert.equal(regionalCurrency('en-US','CN').currency,'CNY')
 assert.equal(regionalCurrency('zh-TW').currency,'TWD')
 assert.equal(regionalCurrency('en-GB').currency,'GBP')
 assert.equal(regionalCurrency('de-DE').currency,'EUR')
 assert.equal(regionalCurrency('ja-JP').currency,'JPY')
 assert.equal(regionalCurrency('en-CA').currency,'CAD')
 assert.equal(regionalCurrency('invalid_locale').currency,'USD')
})
test('currency overrides persist, conversions use supplied rates and offline cache stays dated',async()=>{
 const home=mkdtempSync(join(tmpdir(),'kona-currency-test-'));let calls=0
 const fetcher=async()=>{calls++;return new Response(JSON.stringify(rates))}
 const p=new CurrencyPreferences(home,'zh-CN','CN',()=>{},fetcher)
 try{
  const auto=await p.get();assert.equal(auto.currency,'CNY');assert.equal(auto.rate,7);assert.match(localCost(10,auto)!,/70\.00/)
  await p.set('EUR');assert.equal((await p.get()).currency,'EUR');assert.equal(calls,1)
  const restart=new CurrencyPreferences(home,'zh-CN','CN',()=>{},async()=>{throw new Error('offline')})
  try{const value=await restart.get();assert.equal(value.preference,'EUR');assert.equal(value.rate,.9);const stale=await restart.get(true);assert.equal(stale.status,'cached');assert.equal(stale.rateDate,today);assert.equal((await restart.set('auto')).currency,'CNY')}finally{restart.close()}
  await assert.rejects(p.set('BAD'),/币种/)
  await p.set('USD');assert.equal((await p.get()).rate,1)
 }finally{p.close();rmSync(home,{recursive:true,force:true})}
})
test('invalid or stale currency quotes never become an invented exchange rate',()=>{
 for(const rate of [-1,0,Infinity,'7'])assert.throws(()=>parseCurrencyRates([{date:today,base:'USD',quote:'CNY',rate}]))
 assert.throws(()=>parseCurrencyRates([{date:'2020-01-01',base:'USD',quote:'CNY',rate:7}]))
 assert.equal(localCost(5,null),null)
})
test('DeepSeek grant parsing validates issuer/version; balances preserve zero and reject inconsistent numbers',()=>{
 assert.equal(parseHarnessCredentials(grant)?.kind,'harness-account')
 assert.equal(parseHarnessCredentials(grant.replace('https://platform.deepseek.com','https://evil.test')),null)
 assert.equal(parseHarnessCredentials(grant.replace('version: 1','version: 2')),null)
 assert.deepEqual(deepseekHarnessBalance(wallet.data.biz_data),[{currency:'CNY',total:8.60059124,granted:0,toppedUp:8.60059124}])
 assert.deepEqual(deepseekApiBalance({balance_infos:[{currency:'USD',total_balance:'0',granted_balance:'0',topped_up_balance:'0'}]}),[{currency:'USD',total:0,granted:0,toppedUp:0}])
 assert.deepEqual(deepseekApiBalance({balance_infos:[{currency:'CNY',total_balance:9,granted_balance:0,topped_up_balance:8}]}),[])
 assert.deepEqual(deepseekHarnessBalance({normal_wallets:[{currency:'CNY',balance:-1}],bonus_wallets:[]}),[])
})
test('DeepSeek credentials go only to the matching official endpoint and never leave the result',async()=>{
 const home=mkdtempSync(join(tmpdir(),'kona-deepseek-test-'));writeFileSync(join(home,'.credentials.yaml'),grant)
 let calls=0
 try{
  const result=await readDeepseekBalance({DSH_HOME:home},new AbortController().signal,async(url,init)=>{calls++;assert.equal(url,'https://platform.deepseek.com/api/v0/users/get_user_summary');assert.equal((init!.headers as Record<string,string>)['x-dsh-auth-token'],'PRIVATE_GRANT_VALUE');assert.equal(init!.redirect,'error');return new Response(JSON.stringify(wallet))})
  assert.equal(result.state,'ready');assert.equal(result.balance!.amounts[0]!.toppedUp,8.60059124);assert(!JSON.stringify(result).includes('PRIVATE_'))
  const custom=await readDeepseekBalance({KONA_USAGE_PROFILE:'1',DSH_HOME:home,DEEPSEEK_BASE_URL:'https://custom.test',DEEPSEEK_API_KEY:'PRIVATE_OTHER_KEY'},new AbortController().signal,async()=>{throw new Error('must not fetch')});assert.equal(custom.state,'unsupported')
  const api=await readDeepseekBalance({KONA_USAGE_PROFILE:'1',DEEPSEEK_API_KEY:'PRIVATE_API_KEY',DEEPSEEK_BASE_URL:'https://api.deepseek.com/anthropic'},new AbortController().signal,async(url,init)=>{assert.equal(url,'https://api.deepseek.com/user/balance');assert.equal((init!.headers as Record<string,string>).Authorization,'Bearer PRIVATE_API_KEY');return new Response(JSON.stringify({balance_infos:[{currency:'CNY',total_balance:'2',granted_balance:'1',topped_up_balance:'1'}]}))});assert.equal(api.balance!.amounts[0]!.total,2)
  const expired=await readDeepseekBalance({DSH_HOME:home},new AbortController().signal,async()=>new Response(JSON.stringify({code:40003})));assert.equal(expired.state,'signed-out')
  rmSync(join(home,'.credentials.yaml'));const isolated=await readDeepseekBalance({KONA_USAGE_PROFILE:'1',DSH_HOME:home},new AbortController().signal,async()=>{throw new Error('must not use default account')});assert.equal(isolated.state,'signed-out');assert.equal(calls,1)
 }finally{rmSync(home,{recursive:true,force:true})}
 assert(officialDeepSeekEndpoint('https://api.deepseek.com/v1'));assert(!officialDeepSeekEndpoint('https://api.deepseek.com.evil.test'));assert(!officialDeepSeekEndpoint('http://api.deepseek.com'))
})
test('DSH API profiles can read balance; staleness expires and external credential changes invalidate cache',async()=>{
 let fail=false,stamp='one',calls=0
 const reader=new AgentUsageReader(async()=>{calls++;return fail?{state:'unavailable',detail:'offline',windows:[],failureKind:'network'}:{state:'ready',detail:'balance',windows:[],balance}},async()=>stamp)
 const context:UsageContext={agent:{id:'dsh',name:'DeepSeek Harness',command:'/dsh',version:'1',installed:true,supported:true,detail:'',probe:null,transport:'acp'},profileId:'account',profileKind:'api',revision:'1',cwd:tmpdir(),environment:async()=>({})}
 try{
  const first=await reader.get(context,'manual');assert(first.balance);assert.equal(calls,1)
  await reader.get(context,'activation');assert.equal(calls,1)
  fail=true;const stale=await reader.get(context,'manual');assert.equal(stale.state,'stale');assert(stale.balance)
  const expired=visibleAgentUsage(stale,stale.expiresAt);assert.equal(expired.balance,undefined);assert.equal(expired.state,'expired')
  stamp='two';const changed=await reader.get(context,'manual');assert.equal(changed.balance,undefined);assert.equal(changed.state,'unavailable')
 }finally{await reader.close()}
})
test('a native credential change during a balance request discards the result',async()=>{
 let stamp='before'
 const reader=new AgentUsageReader(async()=>{stamp='after';return{state:'ready',detail:'balance',windows:[],balance}},async()=>stamp)
 const context:UsageContext={agent:{id:'dsh',name:'DeepSeek Harness',command:'/dsh',version:'1',installed:true,supported:true,detail:'',probe:null,transport:'acp'},profileId:'',revision:'1',cwd:tmpdir(),environment:async()=>({})}
 try{const value=await reader.get(context,'manual');assert.equal(value.state,'unavailable');assert.equal(value.balance,undefined);assert.equal(value.failureKind,'cancelled')}finally{await reader.close()}
})
