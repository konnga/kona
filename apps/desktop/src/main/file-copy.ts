import { t } from '@kona/shared/i18n'
import { randomUUID } from 'node:crypto'
import { lstat, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export async function writeFileCopy(parent: string, target: string, bytes: Buffer): Promise<void> {
  const before = await lstat(parent)
  const temporary = join(parent, '.kona-export-' + randomUUID())
  try {
    await writeFile(temporary, bytes, { flag: 'wx', mode: 0o600 })
    const after = await lstat(parent)
    if (before.ino !== after.ino || before.dev !== after.dev || !after.isDirectory()) {
      throw new Error(t('保存目录已变化，请重新选择。'))
    }
    await rename(temporary, target)
  } finally {
    await unlink(temporary).catch(() => {})
  }
}
