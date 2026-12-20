<script setup lang="ts">
import { t } from '../i18n'
import type { WorkspaceContext } from '../../../shared/workspace'
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef } from 'vue'
import {
  BAlertDialog,
  BButton,
  BCheckbox,
  BDisclosureGroup,
  BSelectButton,
  BSheet,
  BSpinner,
  BTextArea,
  BTextField,
} from '@buddy-ui/vue'
import { parseMcpServerConfig, type McpImportCandidate } from '../../../shared/skillbuddy/mcp-import'
import type {
  CapabilityContext,
  CapabilityMcp,
  CapabilityReport,
  CapabilitySkill,
} from '../../../shared/agent-capabilities'
import type {
  CapabilityChangePlan,
  CapabilityChangeResult,
  CapabilityMutation,
  CapabilityRecovery,
  McpDefinitionInput,
} from '../../../shared/capability-management'
import type { McpMarketCandidate, SkillMarketBundle } from '../../../shared/capability-market'
import { SKILL_IMPORT_LIMITS } from '../../../shared/capability-management'
import { invalidateWorkspaceFiles, workspaceDirtyFiles } from '../file-drafts'
import { readLocalSkill, skillFolders, type LocalSkillFolder } from '../skill-directory-import'

const props = defineProps<{
  open: boolean
  session: CapabilityContext
  sessions: WorkspaceContext[]
  report: CapabilityReport
  kind: 'skill' | 'mcp' | 'recovery'
  item: CapabilitySkill | CapabilityMcp | null
  importing?: boolean
  initialSkill?: SkillMarketBundle | null
  initialMcp?: McpMarketCandidate | null
  preferredTarget?: string | undefined
}>()
const emit = defineEmits<{ 'update:open': [boolean]; changed: [] }>()
const targets = computed(() => props.report.targets.filter((t) => t.kind === props.kind))
const targetId = ref(
  props.item?.targetId ??
    props.preferredTarget ??
    targets.value.find((t) => t.scope === 'project')?.id ??
    targets.value[0]?.id ??
    '',
)
const target = computed(() => targets.value.find((t) => t.id === targetId.value))
const title = computed(() =>
  props.kind === 'recovery'
    ? t('能力恢复记录')
    : props.kind === 'skill'
      ? props.item
        ? t('管理 Skill')
        : t('导入 Skill')
      : props.item
        ? t('管理 MCP')
        : t('新增 MCP'),
)
const error = ref(''),
  detail = ref(''),
  loading = ref(false),
  writing = ref(false),
  editable = ref(true),
  confirmDiscard = ref(false)
const plan = shallowRef<CapabilityChangePlan | null>(null),
  result = shallowRef<CapabilityChangeResult | null>(null),
  recoveries = ref<CapabilityRecovery[]>([])
const name = ref(props.initialSkill?.name ?? props.initialMcp?.input.name ?? ''),
  text = ref(props.initialSkill?.text ?? '')
const resources = shallowRef(props.initialSkill?.files ?? [])
const folders = shallowRef<LocalSkillFolder[]>([]),
  selectedFolders = ref<string[]>([])
const multi = computed(() => selectedFolders.value.length > 1)
const hasSkillSource = computed(() => !!props.item || !!props.initialSkill || selectedFolders.value.length > 0)
const mcp = reactive<McpDefinitionInput>({
  name: '',
  transport: 'stdio',
  command: '',
  args: [],
  url: '',
  references: {},
  enabled: true,
  preserveCredentials: true,
})
const argsText = ref(''),
  argsJson = ref(false),
  referencesText = ref('')
const localOpen = ref(!!props.importing)
const pasteOpen = ref(false),
  pasted = ref(''),
  pasteError = ref(''),
  warnings = ref<string[]>([]),
  candidates = shallowRef<McpImportCandidate[]>([])
const initialDraft = ref('')
const state = () =>
  JSON.stringify([
    name.value,
    text.value,
    targetId.value,
    selectedFolders.value,
    resources.value.map((f) => f.path),
    argsText.value,
    referencesText.value,
    mcp,
    pasted.value,
  ])
const dirty = computed(() => initialDraft.value !== state())
const transports = computed(() =>
  [
    { value: 'stdio', label: t('本地命令') },
    { value: 'streamable-http', label: 'HTTP' },
    { value: 'sse', label: 'SSE' },
    { value: 'websocket', label: 'WebSocket' },
  ].filter((option) => target.value?.transports?.includes(option.value)),
)
const compatible = computed(
  () => props.kind !== 'mcp' || transports.value.some((t) => t.value === mcp.transport),
)
const canSave = computed(
  () =>
    !loading.value &&
    !writing.value &&
    !!target.value &&
    editable.value &&
    !props.session.archived &&
    compatible.value &&
    (props.kind !== 'skill' || hasSkillSource.value) &&
    (multi.value || !!name.value.trim()) &&
    (!folders.value.length || !!selectedFolders.value.length),
)
const unsaved = computed(() => workspaceDirtyFiles(props.session.cwd, props.sessions).length > 0)
let request = '',
  generation = 0,
  importGeneration = 0,
  opener: HTMLElement | null = null
const fail = (cause: unknown) =>
  cause instanceof Error
    ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    : t('配置操作失败。')

function fillMcp(value: McpDefinitionInput) {
  Object.assign(mcp, value)
  mcp.cwd = value.cwd
  name.value = value.name
  argsJson.value = value.args.some((arg) => !arg || /[\r\n]/.test(arg))
  argsText.value = argsJson.value ? JSON.stringify(value.args, null, 2) : value.args.join('\n')
  referencesText.value = Object.entries(value.references)
    .map(([k, v]) => k + '=' + v)
    .join('\n')
}
function parseImport() {
  pasteError.value = ''
  candidates.value = []
  warnings.value = []
  try {
    const parsed = parseMcpServerConfig(pasted.value)
    candidates.value = parsed.candidates
    warnings.value = [
      ...new Set(
        parsed.warnings.map(
          (warning) =>
            ({
              'literal-discarded': t('明文凭据已转为环境变量引用。'),
              'arg-secret-removed': t('参数中的凭据已移除，请核对启动参数。'),
              'ignored-field': t('导入格式不支持部分字段，请核对配置。'),
              'duplicate-entry': t('已合并重复条目。'),
              'unrecognized-server': t('部分服务无法识别。'),
            })[warning.code],
        ),
      ),
    ]
  } catch (cause) {
    pasteError.value = fail(cause)
  }
}
function useImport(candidate: McpImportCandidate) {
  const t = candidate.definition.transport
  const refs = Object.fromEntries(
    Object.entries(t.kind === 'stdio' ? t.env : t.headers).flatMap(([k, v]) =>
      v.kind === 'env' ? [[k, v.name]] : [],
    ),
  )
  fillMcp({
    name: candidate.serverName,
    transport: t.kind,
    command: t.kind === 'stdio' ? t.command : '',
    args: t.kind === 'stdio' ? t.args : [],
    cwd: t.kind === 'stdio' ? t.cwd : undefined,
    url: t.kind === 'stdio' ? '' : t.url,
    references: refs,
    enabled: true,
    preserveCredentials: true,
  })
  pasteOpen.value = false
  pasted.value = ''
  candidates.value = []
  detail.value = warnings.value.join(' ')
}
function definition() {
  if (props.item && mcp.transport === 'stdio' && !mcp.command.trim() && argsText.value)
    throw new Error(t('替换参数时请同时填写启动命令。'))
  const refs: Record<string, string> = Object.create(null)
  for (const line of referencesText.value
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)) {
    const [key, value, ...rest] = line.split('=').map((s) => s.trim())
    if (!key || !value || rest.length || Object.hasOwn(refs, key))
      throw new Error(t('环境引用按 KEY=ENV_NAME 填写，每个键只能出现一次。'))
    refs[key] = value
  }
  const args: unknown = argsJson.value
    ? JSON.parse(argsText.value)
    : argsText.value
      ? argsText.value.split('\n')
      : []
  if (!Array.isArray(args) || !args.every((v) => typeof v === 'string'))
    throw new Error(t('参数必须是字符串数组。'))
  return { ...mcp, name: name.value, args, references: refs }
}
async function setFolders(keys: string[]) {
  const seq = ++importGeneration
  selectedFolders.value = keys
  error.value = ''
  resources.value = []
  if (keys.length !== 1) {
    loading.value = false
    return
  }
  const folder = folders.value.find((f) => f.root === keys[0])
  if (!folder) return
  loading.value = true
  try {
    const skill = await readLocalSkill(folder)
    if (seq === importGeneration) {
      name.value = skill.name
      text.value = skill.text
      resources.value = skill.files
    }
  } catch (cause) {
    if (seq === importGeneration) {
      selectedFolders.value = []
      error.value = fail(cause)
    }
  } finally {
    if (seq === importGeneration) loading.value = false
  }
}
async function importFiles(event: Event) {
  const input = event.target as HTMLInputElement,
    files = Array.from(input.files ?? [])
  input.value = ''
  if (!files.length) return
  try {
    folders.value = skillFolders(files)
    await setFolders(folders.value.map((f) => f.root))
  } catch (cause) {
    error.value = fail(cause)
  }
}
async function discard() {
  const pending = request
  request = ''
  plan.value = null
  if (pending) await window.desktop!.discardCapabilityChange(props.session.id, pending).catch(() => {})
}
async function review(build: (id: string) => Promise<CapabilityChangePlan>) {
  if (writing.value || loading.value) return
  const seq = ++generation
  await discard()
  if (seq !== generation) return
  error.value = ''
  result.value = null
  loading.value = true
  const id = (request = crypto.randomUUID())
  try {
    const value = await build(id)
    if (seq === generation) plan.value = value
    else await window.desktop!.discardCapabilityChange(props.session.id, id)
  } catch (cause) {
    if (seq === generation) error.value = fail(cause)
  } finally {
    if (seq === generation) loading.value = false
  }
}
function prepare(action: 'create' | 'edit' | 'remove' | 'toggle', enabled?: boolean) {
  if (!target.value) return
  void review(async (id) => {
    if (action === 'create' && multi.value) {
      const chosen = folders.value.filter((f) => selectedFolders.value.includes(f.root))
      const total = chosen.reduce(
        (n, f) => n + f.body.size + f.resources.reduce((s, r) => s + r.file.size, 0),
        0,
      )
      if (total > SKILL_IMPORT_LIMITS.bytes) throw new Error(t('一次最多导入 8 MiB，请分批选择。'))
      const drafts = []
      for (const folder of chosen) drafts.push(await readLocalSkill(folder))
      return window.desktop!.prepareSkillImport(
        props.session.id,
        id,
        props.report.revision,
        targetId.value,
        drafts,
      )
    }
    const base = { action, targetId: targetId.value, itemId: props.item?.id ?? null, enabled }
    const mutation: CapabilityMutation =
      props.kind === 'mcp'
        ? {
            ...base,
            kind: 'mcp',
            ...(action === 'create' || action === 'edit' ? { definition: definition() } : {}),
          }
        : {
            ...base,
            kind: 'skill',
            name: name.value,
            text: text.value,
            files: resources.value.map((f) => ({ ...f })),
          }
    return window.desktop!.prepareCapabilityChange(props.session.id, id, props.report.revision, mutation)
  })
}
function restore(entry: CapabilityRecovery) {
  void review((id) => window.desktop!.prepareCapabilityRecovery(props.session.id, id, entry.id))
}
async function apply() {
  if (!plan.value || writing.value || unsaved.value) return
  const seq = generation,
    id = plan.value.id
  writing.value = true
  request = ''
  error.value = ''
  try {
    const outcome = await window.desktop!.applyCapabilityChange(props.session.id, id)
    if (seq === generation) {
      result.value = outcome
      invalidateWorkspaceFiles(props.session.cwd, props.sessions)
      emit('changed')
    }
  } catch (cause) {
    if (seq === generation) error.value = fail(cause)
  } finally {
    if (seq === generation) {
      plan.value = null
      writing.value = false
    }
  }
}
function close() {
  if (!writing.value) {
    if (!loading.value && !result.value && !plan.value && dirty.value && props.kind !== 'recovery')
      confirmDiscard.value = true
    else emit('update:open', false)
  }
}
function focus(event: Event) {
  if (opener?.isConnected) {
    event.preventDefault()
    opener.focus()
  }
}
onMounted(async () => {
  opener = document.activeElement as HTMLElement | null
  const seq = ++generation
  loading.value = true
  try {
    if (props.kind === 'recovery')
      recoveries.value = await window.desktop!.capabilityRecoveries(props.session.id)
    else if (props.item) {
      editable.value = false
      const edit = await window.desktop!.capabilityEdit(
        props.session.id,
        props.report.revision,
        props.kind,
        props.item.id,
      )
      if (seq !== generation) return
      name.value = edit.name
      detail.value = edit.detail
      editable.value = edit.editable
      if (edit.mcp) fillMcp(edit.mcp)
      if (edit.skillText !== undefined) text.value = edit.skillText
    } else if (props.initialMcp) fillMcp(props.initialMcp.input)
  } catch (cause) {
    if (seq === generation) error.value = fail(cause)
  } finally {
    if (seq === generation) {
      loading.value = false
      initialDraft.value = state()
    }
  }
})
onBeforeUnmount(() => {
  generation++
  importGeneration++
  void discard()
})
</script>
<template>
  <BSheet
    :open="open"
    :title="title"
    description=""
    side="right"
    class="capability-manager"
    :close-on-outside="!writing"
    @update:open="!$event && close()"
    @close-auto-focus="focus"
  >
    <div class="capability-manager-content">
      <BSpinner v-if="loading || writing" :label="writing ? t('正在应用') : t('正在检查')" />
      <p v-if="error" role="alert" class="capability-error">{{ error }}</p>
      <template v-if="plan"
        ><strong>{{ plan.name }}</strong>
        <div v-for="entry in plan.entries" :key="entry.path">
          <b>{{ entry.name }}</b> · {{ entry.summary }}<code>{{ entry.path }}</code>
        </div>
        <code v-for="path in plan.entries ? [] : plan.paths" :key="path">{{ path }}</code>
        <p v-for="line in plan.summary" :key="line">{{ line }}</p>
        <p>{{ plan.scope === 'user' ? t('用户配置会影响该 Agent 的其他项目。') : t('配置保存在当前项目。') }}</p>
        <p v-if="unsaved" role="alert" class="capability-error">{{ t('请先处理此工作目录的未保存草稿。') }}</p>
      </template>
      <template v-else-if="result"
        ><p role="status">{{ result.message }}</p>
        <p>{{ t('恢复编号：') }}{{ result.recoveryId }}</p></template
      >
      <template v-else-if="kind === 'recovery'"
        ><p v-if="!loading && !recoveries.length">{{ t('暂无恢复记录。') }}</p>
        <article v-for="entry in recoveries" :key="entry.id">
          <div class="capability-row">
            <strong>{{ entry.name }}</strong
            ><BButton v-if="entry.status !== 'restored'" size="sm" @click="restore(entry)">{{ t('检查恢复') }}</BButton
            ><span v-else>{{ t('已恢复') }}</span>
          </div>
          <code v-for="path in entry.paths" :key="path">{{ path }}</code><time>{{
            new Date(entry.createdAt).toLocaleString()
          }}</time>
        </article>
      </template>
      <template v-else-if="!loading">
        <BSelectButton
          v-if="!item"
          v-model="targetId"
          :label="t('保存位置')"
          :options="targets.map((t) => ({ value: t.id, label: t.label + ' · ' + t.path }))"
        /><code v-else>{{ target?.path }}</code>
        <template v-if="kind === 'skill'">
          <BDisclosureGroup v-if="!item" v-model:open="localOpen" :label="t('从本地导入')" variant="plain"
            ><div class="cap-import">
              <label
                >{{ t('Skill 目录') }}<input
                  type="file"
                  :aria-label="t('导入 Skill 目录')"
                  webkitdirectory
                  multiple
                  @change="importFiles"
              /></label>
              <label
                >{{ t('SKILL.md 文件') }}<input
                  type="file"
                  :aria-label="t('导入 SKILL.md')"
                  accept=".md"
                  @change="importFiles"
              /></label></div
          ></BDisclosureGroup>
          <div v-if="folders.length > 1" class="cap-stack">
            <BCheckbox
              v-for="folder in folders"
              :key="folder.root"
              :label="folder.root || 'SKILL.md'"
              :model-value="selectedFolders.includes(folder.root)"
              @update:model-value="
                setFolders(
                  $event
                    ? [...selectedFolders, folder.root]
                    : selectedFolders.filter((key) => key !== folder.root),
                )
              "
            />
          </div>
          <template v-if="hasSkillSource && !multi"
            ><BTextField v-model="name" :label="t('目录名称')" :disabled="!!item" :maxlength="80" /><BTextArea
              v-if="editable"
              v-model="text"
              label="SKILL.md"
              :rows="12"
              :max-rows="22"
              :maxlength="524288"
            />
            <p v-if="resources.length">{{ resources.length }} {{ t('个附属文件，随 Skill 保存。') }}</p></template
          >
        </template>
        <template v-else>
          <BDisclosureGroup v-if="!item" v-model:open="pasteOpen" :label="t('粘贴 MCP 配置')" variant="plain"
            ><div class="cap-stack">
              <BTextArea v-model="pasted" :label="t('MCP JSON 或 JSONC')" :rows="5" :maxlength="524288" /><BButton
                size="sm"
                @click="parseImport"
                >{{ t('解析配置') }}</BButton
              >
              <p v-if="pasteError" class="capability-error" role="alert">{{ pasteError }}</p>
              <p v-for="warning in warnings" :key="warning">{{ warning }}</p>
              <BButton v-for="(candidate, i) in candidates" :key="i" size="sm" @click="useImport(candidate)"
                >{{ candidate.serverName }} · {{ candidate.definition.transport.kind }}</BButton
              >
            </div>
          </BDisclosureGroup>
          <BTextField v-model="name" :label="t('MCP 名称')" :disabled="!!item" :maxlength="128" />
          <BSelectButton v-model="mcp.transport" :label="t('连接方式')" :options="transports" />
          <p v-if="!compatible" class="capability-error" role="alert">
            {{ t('所选目标不支持此连接方式，请更换目标或连接方式。') }}
          </p>
          <template v-if="mcp.transport === 'stdio'"
            ><BTextField
              v-model="mcp.command"
              :label="t('命令')"
              :placeholder="item ? t('留空保留原命令和参数') : t('例如 node 或 npx')"
            />
            <BTextArea
              v-model="argsText"
              :label="argsJson ? t('参数（JSON 数组）') : t('参数（每行一个）')"
              :rows="3"
            />
            <BTextField v-if="mcp.cwd !== undefined" v-model="mcp.cwd" :label="t('工作目录')" /> </template
          ><BTextField
            v-else
            v-model="mcp.url"
            :label="t('服务地址')"
            :placeholder="item ? t('留空保留原地址') : 'https://'"
          />
          <BTextArea v-model="referencesText" :label="t('环境引用（KEY=ENV_NAME）')" :rows="3" />
          <BCheckbox v-if="item" v-model="mcp.preserveCredentials" :label="t('保留后台已有凭据')" />
          <BCheckbox v-if="target?.toggle" v-model="mcp.enabled" :label="t('启用配置')" />
          <p v-if="target?.schema === 'codex' && mcp.transport === 'stdio'">
            {{ t('Codex 的本地命令要求两侧变量名相同，如 TOKEN=TOKEN。') }}
          </p>
        </template>
        <p v-if="detail">{{ detail }}</p>
      </template>
    </div>
    <template #footer>
      <BButton :disabled="writing" @click="close">{{ plan ? t('取消') : t('关闭') }}</BButton>
      <template v-if="plan"
        ><BButton variant="primary" :disabled="writing || loading || unsaved" @click="apply"
          >{{ t('应用此变更') }}</BButton
        ></template
      >
      <template v-else-if="!result && kind !== 'recovery'">
        <BButton
          v-if="item && target?.toggle"
          :disabled="loading || writing || session.archived"
          @click="prepare('toggle', item.enabled === false)"
          >{{ item.enabled === false ? t('启用…') : t('停用…') }}</BButton
        >
        <BButton v-if="item" :disabled="loading || writing || session.archived" @click="prepare('remove')"
          >{{ t('移除…') }}</BButton
        >
        <BButton variant="primary" :disabled="!canSave" @click="prepare(item ? 'edit' : 'create')"
          >{{ t('预览保存') }}</BButton
        >
      </template>
    </template>
  </BSheet>
  <BAlertDialog
    v-model:open="confirmDiscard"
    :title="t('放弃能力配置草稿？')"
    :description="t('未保存的内容将丢弃。')"
    :confirm-label="t('放弃并关闭')"
    :cancel-label="t('继续编辑')"
    @confirm="emit('update:open', false)"
  />
</template>
<style>
.au-sheet.capability-manager {
  --au-drawer-width: 640px;
}
.capability-manager-content,
.cap-import {
  display: grid;
  gap: 14px;
  min-width: 0;
  font-size: 13px;
  line-height: 1.6;
}
.capability-manager-content p {
  margin: 0;
  overflow-wrap: anywhere;
}
.capability-manager-content code {
  display: block;
  overflow-wrap: anywhere;
  font: 12px/1.6 var(--au-font-mono);
  color: var(--au-text-secondary);
}
.capability-manager-content article {
  display: grid;
  gap: 8px;
  border-bottom: 1px solid var(--au-line);
  padding: 12px 0;
}
.capability-manager-content time {
  color: var(--au-text-secondary);
}
.cap-import label {
  display: grid;
  gap: 4px;
}
.cap-import input {
  max-width: 100%;
}
.capability-manager .au-sheet-footer {
  flex-wrap: wrap;
}
</style>
