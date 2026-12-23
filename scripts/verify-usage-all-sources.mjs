// Read-only live inventory. Missing login/data is recorded, not promoted to a successful native integration.
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store } from '@kona/service/store'
import { ExternalUsageCollector } from '@kona/service/usage-external'
import { usageRoots, UsageCollector } from '@kona/service/usage-collector'
import { aggregateDashboard } from '@kona/service/usage-dashboard'
import { USAGE_SOURCES } from '@kona/shared/usage-sources'
const home=await mkdtemp(join(tmpdir(),'kona-all-sources-')),store=new Store(home),native=new UsageCollector(store.usage),external=new ExternalUsageCollector(store.usage,home),roots=usageRoots(home,[])
const start=Date.now()
try {
 await Promise.all([native.refresh(roots,true),external.refresh(true)])
 const sources=store.usage.statuses([...roots,...external.roots])
 const data=aggregateDashboard({days:30,timeZone:'Asia/Shanghai'},[...store.usage.files(roots),...external.files()],[],[],[])
 const visited=[...new Set(sources.filter(source=>source.updatedAt).map(source=>source.agent==='workbuddy-ai'?'workbuddy':source.agent))]
 const report={date:new Date().toISOString(),elapsedMs:Date.now()-start,evidence:'read-only existing native data and existing-session usage endpoints; temporary numeric index; no model calls',registered:USAGE_SOURCES.length,visitedSources:visited.length,inventoryPassed:USAGE_SOURCES.every(source=>visited.includes(source)),nonempty:data.agents.map(agent=>({source:agent.id,tokens:agent.tokens,records:agent.records})),sources}
 await writeFile('.verification/usage-all-sources-native.json',JSON.stringify(report,null,2))
 console.log(JSON.stringify({registered:report.registered,visited:report.visitedSources,inventoryPassed:report.inventoryPassed,nonempty:report.nonempty.map(row=>row.source),unavailable:sources.filter(source=>source.issues.length).map(source=>source.agent)},null,2))
} finally { await Promise.all([native.close(),external.close()]);store.close();await rm(home,{recursive:true,force:true}) }
