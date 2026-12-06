import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
for (const name of ['core', 'tokens', 'vue', 'agent']) {
  const linked = resolve(root, 'node_modules/@buddy-ui', name)
  const expected = realpathSync(resolve(root, '../apple-ui/packages', name))
  if (!lstatSync(linked).isSymbolicLink() || realpathSync(linked) !== expected) {
    throw new Error(`@buddy-ui/${name} 必须软链接到 ${expected}。请重新运行 pnpm install。`)
  }
  const manifest = JSON.parse(readFileSync(resolve(linked, 'package.json'), 'utf8'))
  if (manifest.name !== `@buddy-ui/${name}`) throw new Error(`包名不匹配：${manifest.name}`)
  console.log(`${manifest.name} → ${expected}`)
}
