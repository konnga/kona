<script setup lang="ts">
import { t } from '../i18n'
import CapabilityInstallationMenu from './CapabilityInstallationMenu.vue'
import ActionButton from './ActionButton.vue'
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { BButton, BSelectButton, BSpinner, BScrollArea } from '@buddy-ui/vue'
import {
  ArrowRightLeft,
  ExternalLink,
  FolderGit2,
  Power,
  PowerOff,
  ShieldAlert,
  Trash2,
  TriangleAlert,
} from '@lucide/vue'
import AgentIcon from './AgentIcon.vue'
import type { CapabilityBatchAction } from '../../../shared/capability-management'
import type { CapabilityMcp, CapabilitySkill } from '../../../shared/agent-capabilities'
import type { CapabilityKind, Installation, ResourceGroup } from '../capability-inventory'
import type { SkillMarketBundle } from '../../../shared/capability-market'
import { scopeLabel } from '../capability-inventory'
import { previewSkillFile } from '../capability-discovery'

const NON_CREDENTIAL_SUFFIX =
  /_(?:PATH|FILE|DIR|ID|NAME|PREFIX|SUFFIX|TYPE|FORMAT|ALGORITHM|ENABLED|TIMEOUT|EXPIRY|TTL|VERSION)$/i
const CREDENTIAL_NAME =
  /(?:^|_)(?:TOKEN|SECRET|PASSWORD|PASSWD|KEY|APIKEY|API_?KEY|AUTHORIZATION|CREDENTIALS?|PRIVATE_?KEY|ACCESS_?KEY|DATABASE_?URL|DB_?URL|REDIS_?URL|MONGODB_?URI|MONGO_?URI|CONNECTION_?STRING|CLIENT_?SECRET|SESSION_?KEY|COOKIE|BEARER|DSN|PAT)(?:$|_)/i

function isCredentialName(name: string): boolean {
  if (NON_CREDENTIAL_SUFFIX.test(name)) return false
  return CREDENTIAL_NAME.test(name)
}

const props = defineProps<{ kind: CapabilityKind; group: ResourceGroup; showTitle: boolean; busy: boolean; active: boolean }>()
const emit = defineEmits<{
  edit: [Installation]
  batch: [CapabilityBatchAction, Installation[]]
  legacy: [Installation]
}>()
const inspected = ref(''),
  file = ref('body'),
  bundle = shallowRef<SkillMarketBundle | null>(null),
  loading = ref(false),
  error = ref('')
let generation = 0
const preview = computed(() => (bundle.value ? previewSkillFile(bundle.value, file.value) : null))
const fileOptions = computed(() => [
  { value: 'body', label: 'SKILL.md' },
  ...(bundle.value?.files ?? []).map((f, i) => ({ value: String(i), label: f.path })),
])
function reset() {
  generation++
  inspected.value = ''
  bundle.value = null
  file.value = 'body'
  loading.value = false
  error.value = ''
}
function inspectedSkill(group: ResourceGroup) {
  const item = group.installs.find((install) => install.key === inspected.value)?.item
  return item && 'hash' in item ? item : undefined
}
watch(
  () => props.group,
  (next, previous) => {
    if (!inspected.value) return
    const before = inspectedSkill(previous),
      after = inspectedSkill(next)
    if (
      next.name !== previous.name ||
      !after?.contentHash ||
      after.contentHash !== before?.contentHash ||
      after.hash !== before.hash ||
      after.target !== before.target
    )
      reset()
  },
)
watch(
  () => props.active,
  (active) => {
    if (!active && loading.value) reset()
  },
)
onBeforeUnmount(reset)
async function inspect(inst: Installation) {
  if (inspected.value === inst.key) {
    reset()
    return
  }
  reset()
  const id = generation,
    { context, report } = inst.inventory
  inspected.value = inst.key
  loading.value = true
  try {
    const value = await window.desktop!.readCapabilitySkillBundle(context.id, report.revision, inst.item.id)
    if (id === generation) bundle.value = value
  } catch (cause) {
    // The bounded directory may contain a nested link, but the checked Markdown can still be read.
    try {
      const value = await window.desktop!.readCapabilitySkill(context.id, report.revision, inst.item.id)
      if (id === generation) {
        bundle.value = { name: inst.item.name, text: value.text, files: [] }
        error.value = t('附属文件无法读取。')
      }
    } catch {
      if (id === generation) error.value = cause instanceof Error ? cause.message : t('读取失败。')
    }
  } finally {
    if (id === generation) loading.value = false
  }
}
const mcp = (i: Installation) => i.item as CapabilityMcp
const skill = (i: Installation) => i.item as CapabilitySkill
const primaryMcp = computed(() => (props.kind === 'mcp' ? (props.group.installs[0]?.item as CapabilityMcp | undefined) : undefined))
const hasDrift = computed(() => props.group.drift || props.group.stateDrift)
const writableInstalls = computed(() => props.group.installs.filter(isWritable))
const credentialRequirements = computed(() => (primaryMcp.value?.referenceNames ?? []).filter(isCredentialName))
const environmentRequirements = computed(() => (primaryMcp.value?.referenceNames ?? []).filter((name) => !isCredentialName(name)))

function isWritable(inst: Installation): boolean {
  return !!inst.item.targetId && !inst.inventory.context.archived
}
function canLegacyToggle(inst: Installation): boolean {
  return mcp(inst).toggleSupported && !inst.inventory.context.id.startsWith('capability:')
}
function canNativeToggle(inst: Installation): boolean {
  if (!isWritable(inst) || canLegacyToggle(inst)) return false
  return !!inst.inventory.report.targets.find((t) => t.id === inst.item.targetId)?.toggle
}
function basename(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path
}
function mcpScopeLabel(scope: string): string {
  if (scope === 'user') return t('全局')
  if (scope === 'local') return t('本地')
  if (scope === 'project') return t('项目')
  return scopeLabel(scope)
}
function authLabel(item: CapabilityMcp): string {
  if (item.prerequisites === 'missing') return t('缺少引用：') + item.missing.join('、')
  if (item.prerequisites === 'oauth') return t('需要 OAuth，尚未核验')
  if (item.prerequisites === 'present') return t('认证就绪')
  return t('引用状态未知')
}
function isOpenableUrl(url: string | undefined): url is string {
  return !!url && /^https?:\/\//i.test(url) && !url.includes('[redacted]') && !url.includes('%5Bredacted%5D')
}
function openUrl(url: string) {
  void window.desktop?.openExternal(url)
}
</script>
<template>
  <section v-if="kind === 'mcp'" class="cap-mcp-detail">
    <header class="cap-mcp-head">
      <div class="cap-mcp-title-row">
        <h3 v-if="showTitle" class="cap-mcp-title">{{ group.name }}</h3>
        <span v-if="primaryMcp" class="cap-mcp-pill">{{ primaryMcp.transport }}</span>
        <span v-if="hasDrift" class="cap-mcp-pill cap-mcp-pill-warn">
          <TriangleAlert aria-hidden="true" />{{ t('同名差异') }}
        </span>
      </div>
      <div class="cap-mcp-head-actions">
        <BButton
          v-if="!hasDrift && group.installs[0]"
          variant="secondary"
          size="sm"
          class="cap-mcp-sync-btn"
          :disabled="busy"
          @click="emit('batch', 'sync', [group.installs[0]!])"
        >
          <ArrowRightLeft aria-hidden="true" />{{ t('同步到') }}
        </BButton>
        <ActionButton
          v-if="writableInstalls.length"
          variant="ghost"
          size="sm"
          icon-only
          class="cap-mcp-danger-btn"
          :label="t('从所有可写位置移除')"
          :disabled="busy"
          @click="emit('batch', 'remove', writableInstalls)"
        >
          <Trash2 aria-hidden="true" />
        </ActionButton>
      </div>
    </header>

    <section v-if="primaryMcp" class="cap-mcp-section">
      <h4 class="cap-mcp-section-title">{{ t('定义') }}</h4>
      <dl class="cap-mcp-def">
        <template v-if="primaryMcp.transport === 'stdio'">
          <div class="cap-mcp-field">
            <dt>{{ t('命令') }}</dt>
            <dd><code class="cap-mcp-code">{{ primaryMcp.command || '—' }}</code></dd>
          </div>
          <div class="cap-mcp-field">
            <dt>{{ t('参数') }}</dt>
            <dd><code class="cap-mcp-code">{{ primaryMcp.args?.length ? primaryMcp.args.join(' ') : '—' }}</code></dd>
          </div>
          <div v-if="primaryMcp.cwd" class="cap-mcp-field">
            <dt>{{ t('工作目录') }}</dt>
            <dd><code class="cap-mcp-code">{{ primaryMcp.cwd }}</code></dd>
          </div>
        </template>
        <div v-else class="cap-mcp-field">
          <dt>URL</dt>
          <dd>
            <button
              v-if="isOpenableUrl(primaryMcp.url)"
              type="button"
              class="cap-mcp-url-link"
              :title="primaryMcp.url"
              @click="openUrl(primaryMcp.url)"
            >
              <span>{{ primaryMcp.url }}</span>
              <ExternalLink aria-hidden="true" />
            </button>
            <code v-else class="cap-mcp-code">{{ primaryMcp.url || '—' }}</code>
          </dd>
        </div>

        <div v-if="credentialRequirements.length" class="cap-mcp-field">
          <dt>{{ t('所需凭据') }}</dt>
          <dd class="cap-mcp-chips">
            <span v-for="secret in credentialRequirements" :key="secret" class="cap-mcp-chip">{{ secret }}</span>
          </dd>
        </div>
        <div v-if="environmentRequirements.length" class="cap-mcp-field">
          <dt>{{ t('环境配置') }}</dt>
          <dd class="cap-mcp-chips">
            <span v-for="envName in environmentRequirements" :key="envName" class="cap-mcp-chip cap-mcp-chip-outline">{{ envName }}</span>
          </dd>
        </div>
        <div v-if="!credentialRequirements.length && !environmentRequirements.length" class="cap-mcp-field">
          <dt>{{ t('配置要求') }}</dt>
          <dd class="cap-meta">—</dd>
        </div>
      </dl>
    </section>

    <section class="cap-mcp-section cap-mcp-section-last">
      <div class="cap-mcp-section-head">
        <h4 class="cap-mcp-section-title">{{ t('安装位置') }}</h4>
        <span class="cap-mcp-count">{{ group.installs.length }}</span>
      </div>
      <div class="cap-mcp-installs">
        <article v-for="inst in group.installs" :key="inst.key" class="capability-item cap-mcp-install">
          <AgentIcon :agent="inst.inventory.context.agentId" class="cap-mcp-agent-icon" />
          <div class="cap-mcp-install-body">
            <div class="cap-mcp-install-top">
              <strong class="cap-mcp-agent-name">{{ inst.inventory.agentName }}</strong>
              <span class="cap-meta">
                {{ mcp(inst).surface }} · {{ mcpScopeLabel(inst.item.scope)
                }}<template v-if="inst.item.origin !== inst.item.scope"> · {{ scopeLabel(inst.item.origin) }}</template>
              </span>
              <span v-if="!inst.item.targetId" class="cap-mcp-badge">{{ t('只读') }}</span>
              <span v-if="inst.item.enabled === false" class="cap-mcp-badge cap-mcp-badge-warn">{{ t('已停用') }}</span>
            </div>
            <div class="cap-mcp-install-sub">
              <span class="cap-mcp-auth" :data-state="mcp(inst).prerequisites">
                <ShieldAlert v-if="mcp(inst).prerequisites !== 'present'" aria-hidden="true" />
                <span>{{ authLabel(mcp(inst)) }}</span>
              </span>
              <span v-if="inst.item.projectRoot" class="cap-mcp-project" :title="inst.item.projectRoot">
                <FolderGit2 aria-hidden="true" />
                <span>{{ basename(inst.item.projectRoot) }}</span>
              </span>
              <code class="cap-mcp-file" :title="inst.item.path">{{ basename(inst.item.path) }}</code>
            </div>
          </div>
          <div class="cap-mcp-install-actions">
            <ActionButton
              v-if="hasDrift"
              variant="ghost"
              size="sm"
              icon-only
              :label="t('以此为源同步')"
              :disabled="busy"
              @click="emit('batch', 'sync', [inst])"
            >
              <ArrowRightLeft aria-hidden="true" />
            </ActionButton>
            <ActionButton
              v-if="canNativeToggle(inst)"
              variant="ghost"
              size="sm"
              icon-only
              class="cap-mcp-power-btn"
              :data-enabled="inst.item.enabled !== false || undefined"
              :label="inst.item.enabled === false ? t('启用') : t('停用')"
              :aria-pressed="inst.item.enabled !== false"
              :disabled="busy"
              @click="emit('batch', inst.item.enabled === false ? 'enable' : 'disable', [inst])"
            >
              <PowerOff v-if="inst.item.enabled === false" aria-hidden="true" />
              <Power v-else aria-hidden="true" />
            </ActionButton>
            <ActionButton
              v-else-if="canLegacyToggle(inst)"
              variant="ghost"
              size="sm"
              icon-only
              class="cap-mcp-power-btn"
              :data-enabled="inst.item.enabled !== false || undefined"
              :label="inst.item.enabled === false ? t('启用配置…') : t('停用配置…')"
              :aria-pressed="inst.item.enabled !== false"
              :disabled="busy || inst.inventory.context.archived"
              @click="emit('legacy', inst)"
            >
              <PowerOff v-if="inst.item.enabled === false" aria-hidden="true" />
              <Power v-else aria-hidden="true" />
            </ActionButton>
            <ActionButton
              v-if="isWritable(inst)"
              variant="ghost"
              size="sm"
              icon-only
              class="cap-mcp-danger-btn"
              :label="t('移除')"
              :disabled="busy"
              @click="emit('batch', 'remove', [inst])"
            >
              <Trash2 aria-hidden="true" />
            </ActionButton>
            <CapabilityInstallationMenu
              :kind="kind"
              :installs="[inst]"
              :label="inst.inventory.agentName + t(' 安装操作')"
              :busy="busy"
              @edit="emit('edit', $event)"
              @batch="(action, installs) => emit('batch', action, installs)"
            />
          </div>
        </article>
      </div>
    </section>
  </section>

  <section v-else class="cap-mcp-detail cap-skill-detail">
    <header v-if="showTitle || hasDrift || writableInstalls.length || group.installs[0]" class="cap-mcp-head">
      <div class="cap-mcp-title-row">
        <h3 v-if="showTitle" class="cap-mcp-title">{{ group.name }}</h3>
        <span v-if="hasDrift" class="cap-mcp-pill cap-mcp-pill-warn">
          <TriangleAlert aria-hidden="true" />{{ t('同名内容不同') }}
        </span>
      </div>
      <div class="cap-mcp-head-actions">
        <BButton
          v-if="!hasDrift && group.installs[0]"
          variant="secondary"
          size="sm"
          class="cap-mcp-sync-btn"
          :disabled="busy"
          @click="emit('batch', 'sync', [group.installs[0]!])"
        >
          <ArrowRightLeft aria-hidden="true" />{{ t('同步到') }}
        </BButton>
        <ActionButton
          v-if="writableInstalls.length"
          variant="ghost"
          size="sm"
          icon-only
          class="cap-mcp-danger-btn"
          :label="t('从所有可写位置移除')"
          :disabled="busy"
          @click="emit('batch', 'remove', writableInstalls)"
        >
          <Trash2 aria-hidden="true" />
        </ActionButton>
      </div>
    </header>

    <section class="cap-mcp-section cap-mcp-section-last">
      <div class="cap-mcp-section-head">
        <h4 class="cap-mcp-section-title">{{ t('安装位置') }}</h4>
        <span class="cap-mcp-count">{{ group.installs.length }}</span>
      </div>
      <div class="cap-mcp-installs">
        <article v-for="inst in group.installs" :key="inst.key" class="capability-item cap-skill-install">
          <div class="cap-skill-install-row">
            <AgentIcon :agent="inst.inventory.context.agentId" class="cap-mcp-agent-icon" />
            <div class="cap-mcp-install-body">
              <div class="cap-mcp-install-top">
                <strong class="cap-mcp-agent-name">{{ inst.inventory.agentName }}</strong>
                <span class="cap-meta">
                  {{ scopeLabel(inst.item.scope)
                  }}<template v-if="inst.item.origin !== inst.item.scope"> · {{ scopeLabel(inst.item.origin) }}</template>
                </span>
                <span v-if="!inst.item.targetId" class="cap-mcp-badge">{{ t('只读') }}</span>
                <span v-if="inst.item.enabled === false" class="cap-mcp-badge cap-mcp-badge-warn">{{ t('已停用') }}</span>
              </div>
              <p v-if="skill(inst).description" class="cap-skill-desc">{{ skill(inst).description }}</p>
              <div class="cap-mcp-install-sub">
                <code class="cap-mcp-file" :title="inst.item.path">{{ inst.item.path }}</code>
              </div>
              <p v-if="skill(inst).problem" class="capability-error">{{ skill(inst).problem }}</p>
            </div>
            <div class="cap-mcp-install-actions">
              <BButton size="sm" variant="ghost" :disabled="busy || !skill(inst).hash" @click="inspect(inst)">{{
                inspected === inst.key ? t('收起正文') : t('查看正文')
              }}</BButton>
              <CapabilityInstallationMenu
                :kind="kind"
                :installs="[inst]"
                :label="inst.inventory.agentName + t(' 安装操作')"
                :busy="busy"
                @edit="emit('edit', $event)"
                @batch="(action, installs) => emit('batch', action, installs)"
              />
            </div>
          </div>
          <div v-if="inspected === inst.key" class="cap-skill-preview">
            <BSpinner v-if="loading" :label="t('正在读取 Skill')" size="sm" />
            <p v-if="error" role="alert" class="capability-error">{{ error }}</p>
            <BSelectButton
              v-if="fileOptions.length > 1"
              v-model="file"
              :label="t('Skill 文件')"
              :options="fileOptions"
            />
            <BScrollArea v-if="preview && preview.text !== null" :label="preview.path" class="capability-body">
              <pre>{{ preview.text }}</pre>
            </BScrollArea>
            <p v-if="preview?.note" class="cap-meta">{{ preview.note }}</p>
          </div>
        </article>
      </div>
    </section>
  </section>
</template>
<style scoped>
.cap-mcp-detail {
  display: grid;
  min-width: 0;
}
.cap-mcp-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 4px 2px 16px;
  border-bottom: 1px solid var(--au-line);
}
.cap-mcp-title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}
.cap-mcp-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: var(--au-text);
  overflow-wrap: anywhere;
}
.cap-mcp-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--au-surface-muted);
  color: var(--au-text-secondary);
  font-size: 11.5px;
  font-weight: 450;
  line-height: 1.4;
}
.cap-mcp-pill-warn {
  background: color-mix(in srgb, var(--au-warning) 12%, transparent);
  color: var(--au-warning);
  border: 1px solid color-mix(in srgb, var(--au-warning) 35%, transparent);
}
.cap-mcp-pill-warn :deep(.lucide) {
  width: 12px;
  height: 12px;
}
.cap-mcp-head-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
}
.cap-mcp-sync-btn {
  height: 29px;
  min-height: 29px;
  padding: 0 10px;
  gap: 5px;
  font-size: 12px;
}
.cap-mcp-sync-btn :deep(.lucide) {
  width: 13px;
  height: 13px;
}
.cap-mcp-danger-btn {
  color: var(--au-text-secondary);
}
.cap-mcp-danger-btn:hover:not(:disabled) {
  color: var(--au-danger);
  background: color-mix(in srgb, var(--au-danger) 10%, transparent);
}
.cap-mcp-section {
  padding: 16px 2px;
  border-bottom: 1px solid var(--au-line);
  min-width: 0;
}
.cap-mcp-section-last {
  border-bottom: 0;
}
.cap-mcp-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}
.cap-mcp-section-title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--au-text);
}
.cap-mcp-section > .cap-mcp-section-title {
  margin-bottom: 12px;
}
.cap-mcp-count {
  font-size: 12px;
  color: var(--au-text-secondary);
  font-variant-numeric: tabular-nums;
}
.cap-mcp-def {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 1fr));
  gap: 14px 24px;
  margin: 0;
  min-width: 0;
}
.cap-mcp-field {
  min-width: 0;
}
.cap-mcp-field dt {
  margin: 0 0 5px;
  font-size: 12px;
  color: var(--au-text-secondary);
}
.cap-mcp-field dd {
  margin: 0;
  min-width: 0;
}
.cap-mcp-code {
  font: 12px/1.6 var(--au-font-mono);
  color: var(--au-text);
  overflow-wrap: anywhere;
  user-select: text;
}
.cap-mcp-url-link {
  display: inline-flex;
  align-items: flex-start;
  gap: 5px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--au-text);
  font: 12px/1.6 var(--au-font-mono);
  text-align: start;
  cursor: pointer;
  overflow-wrap: anywhere;
}
.cap-mcp-url-link:hover {
  color: var(--au-accent-text, var(--au-accent));
  text-decoration: underline;
  text-underline-offset: 2px;
}
.cap-mcp-url-link :deep(.lucide) {
  flex: none;
  width: 12px;
  height: 12px;
  margin-top: 3px;
  color: var(--au-text-secondary);
}
.cap-mcp-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.cap-mcp-chip {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--au-surface-muted);
  color: var(--au-text);
  font: 11.5px/1.45 var(--au-font-mono);
}
.cap-mcp-chip-outline {
  background: transparent;
  border: 1px solid var(--au-line);
  color: var(--au-text-secondary);
}
.cap-mcp-installs {
  border: 1px solid var(--au-line);
  border-radius: var(--au-radius-control, 8px);
  overflow: hidden;
  min-width: 0;
}
.cap-mcp-install {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--au-line);
  background: var(--au-surface);
}
.cap-mcp-install:last-child {
  border-bottom: 0;
}
.cap-mcp-agent-icon {
  flex: none;
  --au-icon-size: 20px;
  width: 20px;
  height: 20px;
}
.cap-mcp-install-body {
  display: grid;
  gap: 4px;
  min-width: 0;
  flex: 1;
}
.cap-mcp-install-top {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}
.cap-mcp-agent-name {
  font-size: 13px;
  font-weight: 550;
  color: var(--au-text);
}
.cap-mcp-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--au-surface-muted);
  color: var(--au-text-secondary);
  font-size: 11px;
}
.cap-mcp-badge-warn {
  background: color-mix(in srgb, var(--au-warning) 12%, transparent);
  color: var(--au-warning);
}
.cap-mcp-install-sub {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 12px;
  min-width: 0;
  font-size: 12px;
}
.cap-mcp-auth {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--au-text-secondary);
}
.cap-mcp-auth[data-state='present'] {
  color: var(--au-success);
}
.cap-mcp-auth[data-state='missing'] {
  color: var(--au-warning);
}
.cap-mcp-auth :deep(.lucide) {
  width: 12px;
  height: 12px;
  flex: none;
}
.cap-mcp-project {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  max-width: 180px;
  color: var(--au-text-secondary);
}
.cap-mcp-project :deep(.lucide) {
  width: 12px;
  height: 12px;
  flex: none;
}
.cap-mcp-project span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cap-mcp-file {
  font: 12px/1.4 var(--au-font-mono);
  color: var(--au-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 100%;
}
.cap-mcp-install-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  flex: none;
}
.cap-mcp-power-btn {
  color: var(--au-warning);
  background: color-mix(in srgb, var(--au-warning) 10%, transparent);
}
.cap-mcp-power-btn:hover:not(:disabled) {
  background: color-mix(in srgb, var(--au-warning) 16%, transparent);
}
.cap-mcp-power-btn[data-enabled] {
  color: var(--au-success);
  background: color-mix(in srgb, var(--au-success) 12%, transparent);
}
.cap-mcp-power-btn[data-enabled]:hover:not(:disabled) {
  background: color-mix(in srgb, var(--au-success) 18%, transparent);
}
.cap-skill-install {
  display: grid;
  gap: 10px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--au-line);
  background: var(--au-surface);
}
.cap-skill-install:last-child {
  border-bottom: 0;
}
.cap-skill-install-row {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  min-width: 0;
}
.cap-skill-desc {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--au-text);
  overflow-wrap: anywhere;
}
.cap-skill-preview {
  display: grid;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--au-line);
  min-width: 0;
}
</style>
