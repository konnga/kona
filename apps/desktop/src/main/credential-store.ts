import { t } from '@kona/shared/i18n'
import { safeStorage } from 'electron'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { randomUUID } from 'node:crypto'

export interface CredentialStore { read(): Promise<unknown>; write(value: unknown): Promise<void>; clear(): Promise<void> }

// A user's own developer credentials only. No shared application secret is shipped.
// Never fall back to a plaintext file when the OS key store is unavailable.
export class EncryptedCredentialStore implements CredentialStore {
  constructor(private path: string, private label = 'WorkBuddy') {}
  private async available(): Promise<void> {
    if (!await safeStorage.isAsyncEncryptionAvailable() || (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')) throw new Error(t('系统密钥存储不可用，无法保存或读取 {0} 凭据。', { 0: this.label }))
  }
  async read(): Promise<unknown> {
    let bytes: Buffer
    try { bytes = await readFile(this.path) }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw new Error(t('无法读取 {0} 配置。', { 0: this.label })) }
    await this.available()
    try {
      const { result } = await safeStorage.decryptStringAsync(bytes)
      return JSON.parse(result)
    }
    catch { throw new Error(t('{0} 配置无法解密，请检查系统密钥存储。原文件已保留。', { 0: this.label })) }
  }
  async write(value: unknown): Promise<void> {
    await this.available()
    const encrypted = await safeStorage.encryptStringAsync(JSON.stringify(value))
    await mkdir(dirname(this.path), { recursive: true, mode: 0o700 })
    const temporary = `${this.path}.${randomUUID()}.tmp`
    try { await writeFile(temporary, encrypted, { mode: 0o600, flag: 'wx' }); await rename(temporary, this.path) }
    catch { throw new Error(t('无法保存 {0} 加密配置。', { 0: this.label })) }
    finally { await unlink(temporary).catch(() => {}) }
  }
  async clear(): Promise<void> { await unlink(this.path).catch(error => { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error(t('无法删除 {0} 配置。', { 0: this.label })) }) }
}
