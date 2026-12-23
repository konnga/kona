import { z } from 'zod'
import type { CredentialStore } from './credential-store'
const entries = z.record(z.string().uuid(), z.string().min(1).max(32768).refine(value => !/[\r\n\0]/.test(value)))
export class AgentProfileCredentials {
  private chain: Promise<unknown> = Promise.resolve()
  constructor(private store: CredentialStore) {}
  async all(): Promise<Record<string, string>> { const value = await this.store.read(); return value === null ? {} : entries.parse(value) }
  update(id: string, key: string | null) {
    const job = this.chain.then(async () => { const saved = await this.all(); if (key === null) delete saved[id]; else saved[id] = key; await this.store.write(entries.parse(saved)) })
    this.chain = job.catch(() => {}); return job
  }
}
