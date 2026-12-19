import { z } from 'zod'
import { ensureLocaleCatalog, setLocale, SUPPORTED_LOCALES } from '../../shared/i18n'
import { imageLocationSchema } from '../../shared/image-location-schema'
import { profileSchema } from '../../shared/agent-profile-schema'
import { providerProbeSchema, storedModelProviderSchema } from '../../shared/model-provider-schema'
import { agentId } from '../agents/catalog'
import { workbuddyCredentialSchema } from '../agents/workbuddy'
import { usageDetailSchema, usagePriceRuleSchema, usageQuerySchema } from '../usage-query-schema'
import { hash64, short, type RpcRouter } from './router'

export function registerUsageProviderRoutes(router: RpcRouter): void {
  // Usage dashboard & pricing
  router
    .add('usage.dashboard', z.object({ method: z.literal('usage.dashboard'), query: usageQuerySchema, refresh: z.boolean().optional() }).strict(), (p, { manager }) => manager.usageDashboard(p.query, p.refresh))
    .add('usage.details', z.object({ method: z.literal('usage.details'), input: usageDetailSchema }).strict(), (p, { manager }) => manager.usageDetails(p.input))
    .add('usage.price-settings', z.object({ method: z.literal('usage.price-settings') }).strict(), (_p, { manager }) => manager.usagePriceSettings())
    .add('usage.price-preview', z.object({ method: z.literal('usage.price-preview'), rule: usagePriceRuleSchema, remove: z.boolean(), query: usageQuerySchema }).strict(), (p, { manager }) => manager.usagePricePreview(p.rule, p.remove, p.query))
    .add('usage.price-save', z.object({ method: z.literal('usage.price-save'), rule: usagePriceRuleSchema, remove: z.boolean(), revision: hash64 }).strict(), (p, { manager }) => manager.usagePriceSave(p.rule, p.remove, p.revision))
    .add('usage.retry-source', z.object({ method: z.literal('usage.retry-source'), id: z.string().min(1).max(200) }).strict(), (p, { manager }) => manager.usageRetrySource(p.id))

  // Internal main -> service bridge calls
  router
    .add('internal.profile-add', z.object({ method: z.literal('internal.profile-add'), profile: profileSchema }), (p, { manager }) => manager.addAgentProfile(p.profile))
    .add('internal.profile-secrets', z.object({ method: z.literal('internal.profile-secrets'), secrets: z.record(z.string().uuid(), z.string().min(1).max(32768)) }), (p, { manager }) => {
      for (const profile of manager.profiles.all()) {
        if (profile.kind === 'api' && p.secrets[profile.id]) manager.profiles.secret(profile.id, p.secrets[profile.id]!)
      }
    })
    .add('internal.provider-save', z.object({ method: z.literal('internal.provider-save'), provider: storedModelProviderSchema }).strict(), (p, { manager }) => manager.saveModelProvider(p.provider))
    .add('internal.provider-secrets', z.object({ method: z.literal('internal.provider-secrets'), secrets: z.record(z.string().uuid(), z.string().min(1).max(32768)) }).strict(), (p, { manager }) => {
      manager.providers.setSecrets(p.secrets)
    })
    .add('internal.locale-set', z.object({ method: z.literal('internal.locale-set'), locale: z.enum(SUPPORTED_LOCALES) }).strict(), async (p) => {
      await ensureLocaleCatalog(p.locale).catch(() => {})
      setLocale(p.locale)
    })
    .add('internal.provider-test', z.object({ method: z.literal('internal.provider-test'), target: providerProbeSchema }).strict(), (p, { manager }) => manager.testModelProviderDirect(p.target))
    .add('internal.provider-fetch-models', z.object({ method: z.literal('internal.provider-fetch-models'), target: providerProbeSchema }).strict(), (p, { manager }) => manager.fetchModelProviderModelsDirect(p.target))
    .add('internal.workbuddy-auth', z.object({ method: z.literal('internal.workbuddy-auth'), id: z.enum(['workbuddy', 'workbuddy-ai']), credential: workbuddyCredentialSchema.nullable(), profileId: z.string().uuid().optional() }), (p, { manager }) => manager.setWorkbuddyCredential(p.id, p.credential, p.profileId))
    .add('internal.image-path', z.strictObject({ method: z.literal('internal.image-path'), input: imageLocationSchema }), (p, { manager }) => {
      if (p.input.kind !== 'native') return manager.imagePath(p.input)
      const { sessionId, ...image } = p.input
      return manager.imagePath({ ...image, ...(sessionId ? { sessionId } : {}) })
    })
    .add('internal.file-reveal-path', z.strictObject({ method: z.literal('internal.file-reveal-path'), id: short, path: z.string().max(4096) }), (p, { manager }) => manager.workspaceRevealPath(p.id, p.path))
    .add('internal.file-trash-prepare', z.strictObject({ method: z.literal('internal.file-trash-prepare'), id: short, path: z.string().min(1).max(4096) }), (p, { manager }) => manager.prepareWorkspaceTrash(p.id, p.path))
    .add('internal.file-mutated', z.strictObject({ method: z.literal('internal.file-mutated'), id: short }), (p, { manager }) => manager.notifyWorkspaceFileMutated(p.id))

  // Model providers
  router
    .add('providers.list', z.object({ method: z.literal('providers.list') }).strict(), (_p, { manager }) => manager.listModelProviders())
    .add('providers.toggle', z.object({ method: z.literal('providers.toggle'), id: z.string().uuid(), enabled: z.boolean() }).strict(), (p, { manager }) => manager.toggleModelProvider(p.id, p.enabled))
    .add('providers.remove', z.object({ method: z.literal('providers.remove'), id: z.string().uuid() }).strict(), (p, { manager }) => manager.removeModelProvider(p.id))
    .add('providers.test', z.object({ method: z.literal('providers.test'), id: z.string().uuid() }).strict(), (p, { manager }) => manager.testModelProvider(p.id))
    .add('providers.fetch-models', z.object({ method: z.literal('providers.fetch-models'), id: z.string().uuid() }).strict(), (p, { manager }) => manager.fetchModelProviderModels(p.id))

  // Agents: detection, installation, profiles, accounts, models, usage
  router
    .add('agents.refresh', z.object({ method: z.literal('agents.refresh') }), (_p, { manager }) => manager.refreshAgents())
    .add('agents.configure', z.object({ method: z.literal('agents.configure'), id: short, command: z.string().max(2000) }), (p, { manager }) => manager.configureAgent(p.id, p.command))
    .add('agents.probe', z.object({ method: z.literal('agents.probe'), id: short }), (p, { manager }) => manager.probeAgent(p.id))
    .add('agents.usage', z.object({ method: z.literal('agents.usage'), id: short, sessionId: short.optional(), refresh: z.boolean().optional(), mode: z.enum(['cached', 'activation', 'poll']).optional() }), (p, { manager }) => manager.agentUsage(agentId(p.id), p.sessionId, p.refresh, p.mode))
    .add('agents.check-model', z.object({ method: z.literal('agents.check-model'), id: short }), (p, { manager }) => manager.checkAgentModel(p.id))
    .add('agents.cancel-model-check', z.object({ method: z.literal('agents.cancel-model-check'), id: short }), (p, { manager }) => manager.cancelAgentModelCheck(p.id))
    .add('agents.models', z.object({ method: z.literal('agents.models'), projectId: short, agentId: short, profileId: z.string().max(100).optional() }), (p, { manager }) => manager.agentModels(p.projectId, agentId(p.agentId), p.profileId))
    .add('agents.install-prepare', z.object({ method: z.literal('agents.install-prepare'), id: short }), (p, { manager }) => manager.installer.prepare(agentId(p.id)))
    .add('agents.install', z.object({ method: z.literal('agents.install'), id: short, planId: z.string().uuid() }), (p, { manager }) => manager.startAgentInstall(agentId(p.id), p.planId))
    .add('agents.install-cancel', z.object({ method: z.literal('agents.install-cancel'), id: short }), (p, { manager }) => manager.installer.cancel(p.id))
    .add('agents.profiles', z.object({ method: z.literal('agents.profiles'), id: short }), (p, { manager }) => manager.profiles.list(agentId(p.id)))
    .add('agents.profile-select', z.object({ method: z.literal('agents.profile-select'), id: short, profileId: z.string().max(100) }), (p, { manager }) => manager.selectAgentProfile(agentId(p.id), p.profileId))
    .add('agents.profile-remove', z.object({ method: z.literal('agents.profile-remove'), id: short, profileId: z.string().max(100) }), (p, { manager }) => manager.removeAgentProfile(agentId(p.id), p.profileId))
    .add('agents.account-status', z.object({ method: z.literal('agents.account-status'), id: z.enum(['codex', 'claude']) }), (p, { manager }) => manager.nativeAccountStatus(p.id))
    .add('agents.account-signin', z.object({ method: z.literal('agents.account-signin'), id: z.enum(['codex', 'claude']) }), (p, { manager }) => manager.signInNativeAccount(p.id))
    .add('agents.account-cancel', z.object({ method: z.literal('agents.account-cancel'), id: z.enum(['codex', 'claude']) }), (p, { manager }) => manager.cancelNativeAccountSignIn(p.id))
}
