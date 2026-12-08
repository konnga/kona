// Read-only release prerequisites; never echoes identities, keys, or account values.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir,writeFile } from 'node:fs/promises'
const exec=promisify(execFile),report={date:new Date().toISOString(),platform:process.platform,arch:process.arch,developerIdAvailable:false,notarizationConfigured:false,crossPlatformRuntimeVerified:false,ready:false}
if(process.platform==='darwin'){
 const result=await exec('security',['find-identity','-v','-p','codesigning']).catch(()=>({stdout:''}))
 report.developerIdAvailable=result.stdout.includes('Developer ID Application')
 report.notarizationConfigured=!!(process.env.APPLE_API_KEY&&process.env.APPLE_API_KEY_ID&&process.env.APPLE_API_ISSUER||process.env.APPLE_ID&&process.env.APPLE_APP_SPECIFIC_PASSWORD&&process.env.APPLE_TEAM_ID)
 report.ready=report.developerIdAvailable&&report.notarizationConfigured
}
await mkdir('.verification',{recursive:true});await writeFile('.verification/release-readiness.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2))
if(process.env.KONA_REQUIRE_RELEASE==='1'&&!report.ready)process.exitCode=1
