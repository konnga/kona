// Linux backend checks in an isolated Docker container. Does not claim a Linux desktop/keychain/PTY test.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { resolve,join } from 'node:path'
import { mkdir,writeFile } from 'node:fs/promises'
const exec=promisify(execFile),root=fileURLToPath(new URL('..',import.meta.url))
const mounts=[root,resolve(root,'../apple-ui'),resolve(root,'../../konnga/skill-buddy')].flatMap(path=>['--mount',`type=bind,source=${path},target=${path},readonly`])
const tests=['agent-profiles','agent-setup','run-results','workbuddy-account','workbuddy-native','tasks','model-check'].map(name=>`tests/${name}.test.ts`)
const script='npm install --prefix /tmp/kona-linux-tools --no-audit --no-fund @esbuild/linux-arm64@0.28.2 && ESBUILD_BINARY_PATH=/tmp/kona-linux-tools/node_modules/@esbuild/linux-arm64/bin/esbuild node --import tsx --test '+tests.join(' ')
const report={date:new Date().toISOString(),platform:'Linux ARM64 container',scope:'backend only; no native desktop or keychain validation',passed:false}
try{const result=await exec('docker',['run','--rm','--platform','linux/arm64',...mounts,'--workdir',root,'node:24-bookworm','sh','-c',script],{timeout:600000,maxBuffer:4*1024*1024});console.log(result.stdout);report.passed=true}
finally{await mkdir(join(root,'.verification'),{recursive:true});await writeFile(join(root,'.verification/linux-core.json'),JSON.stringify(report,null,2))}
