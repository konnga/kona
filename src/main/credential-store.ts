import { safeStorage } from 'electron'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { randomUUID } from 'node:crypto'

export interface CredentialStore { read(): Promise<unknown>; write(value: unknown): Promise<void>; clear(): Promise<void> }

// A user's own developer credentials only. No shared application secret is shipped.
// Never fall back to a plaintext file when the OS key store is unavailable.
export class EncryptedCredentialStore implements CredentialStore {
  constructor(private path: string, private label = 'WorkBuddy') {}
  private available(): void {
    if (!safeStorage.isEncryptionAvailable() || (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')) throw new Error(`系统密钥存储不可用，无法保存或读取 ${this.label} 凭据。`)
  }
  async read(): Promise<unknown> {
    let bytes: Buffer
    try { bytes = await readFile(this.path) }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw new Error(`无法读取 ${this.label} 配置。`) }
    this.available()
    try { return JSON.parse(safeStorage.decryptString(bytes)) }
    catch { throw new Error(`${this.label} 配置无法解密，请检查系统密钥存储。原文件已保留。`) }
  }
  async write(value: unknown): Promise<void> {
    this.available()
    const encrypted = safeStorage.encryptString(JSON.stringify(value))
    await mkdir(dirname(this.path), { recursive: true, mode: 0o700 })
    const temporary = `${this.path}.${randomUUID()}.tmp`
    try { await writeFile(temporary, encrypted, { mode: 0o600, flag: 'wx' }); await rename(temporary, this.path) }
    catch { throw new Error(`无法保存 ${this.label} 加密配置。`) }
    finally { await unlink(temporary).catch(() => {}) }
  }
  async clear(): Promise<void> { await unlink(this.path).catch(error => { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error(`无法删除 ${this.label} 配置。`) }) }
}
