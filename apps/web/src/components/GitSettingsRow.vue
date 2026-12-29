<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue'
import { FolderOpen, RotateCcw } from '@lucide/vue'
import { BButton, BTextField } from '@buddy-ui/vue'
import type { GitEnvironment } from '@kona/shared/desktop'
import { runtimeErrorMessage } from '@kona/shared/runtime'
import { t } from '../i18n'
import { useAppMessage } from '../message'

const message = useAppMessage()
const environmentMessage = 'settings:git-env'
const desktop = window.desktop
const editing = ref(false)
const draft = ref('')
const error = ref('')
const saving = ref<'save' | 'reset' | null>(null)
const field = ref<InstanceType<typeof BTextField>>()
const editButton = ref<InstanceType<typeof BButton>>()
const gitEnv = ref<GitEnvironment | null>(null)
const gitEnvLoading = ref(false)
const installingGitClt = ref(false)
async function loadGitEnv(manual = false) {
  if (gitEnvLoading.value || !desktop?.gitEnvironment) return
  gitEnvLoading.value = true
  if (manual) message.loading(t('正在检测 Git 环境…'), { id: environmentMessage })
  try {
    const result = await desktop.gitEnvironment()
    gitEnv.value = result
    if (manual) {
      if (result.installed) {
        message.success(t('已检测到 Git{0}', { 0: result.version ? ` ${result.version}` : '' }), { id: environmentMessage, duration: 2800 })
      } else {
        message.info(result.custom ? t('无法验证 Git，请检查可执行文件路径。') : t('仍未检测到 Git，安装完成后请再次检测'), { id: environmentMessage, duration: 3500 })
      }
    }
  } catch {
    if (manual) message.error(t('检测 Git 环境失败'), { id: environmentMessage, duration: 4000, closable: true })
  } finally {
    gitEnvLoading.value = false
  }
}
async function installGitClt() {
  if (installingGitClt.value || !desktop?.installGitClt) return
  installingGitClt.value = true
  const msgId = 'settings:git-clt'
  message.loading(t('正在唤起命令行工具安装向导…'), { id: msgId })
  try {
    const result = await desktop.installGitClt()
    if (result.ok) message.info(result.message, { id: msgId, duration: 4500 })
    else message.error(result.message, { id: msgId, duration: 4500, closable: true })
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : t('无法唤起命令行工具安装向导')
    message.error(detail, { id: msgId, duration: 4000, closable: true })
  } finally {
    installingGitClt.value = false
  }
}
function openGitDownload() {
  void desktop?.openExternal('https://git-scm.com/downloads')
}
async function editPath() {
  message.dismiss(environmentMessage)
  error.value = ''
  draft.value = gitEnv.value?.path ?? ''
  editing.value = true
  await nextTick()
  field.value?.focus()
  field.value?.$el.querySelector('input')?.select()
}
async function choosePath() {
  try {
    const path = await desktop?.chooseGitExecutable?.()
    if (path) { draft.value = path; error.value = '' }
  } catch { error.value = t('无法选择文件') }
}
function closeEdit() {
  editing.value = false
  void nextTick(() => {
    const el = editButton.value?.$el as HTMLElement | undefined
    el?.focus()
  })
}
async function savePath(path: string | null) {
  if (saving.value || !desktop?.configureGit || path === '') return
  saving.value = path === null ? 'reset' : 'save'
  error.value = ''
  try {
    gitEnv.value = await desktop.configureGit(path)
    closeEdit()
  } catch (cause) {
    error.value = runtimeErrorMessage(cause, t('无法验证 Git，请检查可执行文件路径。'))
  } finally { saving.value = null }
}
onMounted(() => loadGitEnv())
</script>

<template>
  <div class="settings-row git-settings-row">
    <form v-if="editing" class="git-path-form" @submit.prevent="savePath(draft.trim())" @keydown.esc.stop="!saving && closeEdit()">
      <label for="git-executable-path" aria-hidden="true">{{ t('Git 可执行文件路径') }}</label>
      <div class="git-path-input">
        <BTextField id="git-executable-path" ref="field" v-model="draft" :label="t('Git 可执行文件路径')" hidden-label :error="error" :disabled="!!saving" :maxlength="4096" autocomplete="off" :spellcheck="false" @update:model-value="error = ''" />
        <BButton v-if="desktop?.chooseGitExecutable" variant="ghost" :disabled="!!saving" @click="choosePath"><FolderOpen aria-hidden="true" />{{ t('选择文件') }}</BButton>
      </div>
      <div class="git-path-actions">
        <BButton v-if="gitEnv?.custom" class="git-path-reset" variant="ghost" size="sm" :disabled="!!saving" :loading="saving === 'reset'" @click="savePath(null)"><RotateCcw aria-hidden="true" />{{ t('恢复自动检测') }}</BButton>
        <BButton variant="ghost" size="sm" :disabled="!!saving" @click="closeEdit">{{ t('取消') }}</BButton>
        <BButton variant="primary" size="sm" type="submit" :disabled="!!saving || !draft.trim()" :loading="saving === 'save'">{{ t('保存') }}</BButton>
      </div>
    </form>
    <template v-else>
      <div class="settings-row-copy">
        <span>Git</span>
        <p class="muted" :class="{ 'settings-about-git-path': gitEnv?.path }">
          {{ gitEnv?.path || (gitEnvLoading ? t('正在检测…') : !gitEnv ? t('检测 Git 环境失败') : t('未检测到 Git，安装后可使用代码差异、提交与独立副本')) }}
        </p>
      </div>
      <div class="settings-about-runtime">
        <span v-if="gitEnv" class="settings-about-badge" :data-state="gitEnv.installed ? 'installed' : 'missing'" role="status">
          {{ gitEnv.installed ? t('已安装{0}', { 0: gitEnv.version ? ' ' + gitEnv.version : '' }) : t('未检测到') }}
        </span>
        <template v-if="!gitEnvLoading && gitEnv && !gitEnv.installed && !gitEnv.custom">
          <BButton v-if="gitEnv.canInstallClt" size="sm" variant="primary" :loading="installingGitClt" @click="installGitClt">
            {{ installingGitClt ? t('正在唤起…') : t('安装命令行工具') }}
          </BButton>
          <BButton size="sm" :variant="gitEnv.canInstallClt ? 'ghost' : 'primary'" @click="openGitDownload">{{ t('下载 Git') }}</BButton>
        </template>
        <BButton v-if="desktop?.configureGit" ref="editButton" size="sm" variant="ghost" :disabled="gitEnvLoading" @click="editPath">{{ gitEnv?.custom ? t('修改路径') : t('自定义路径') }}</BButton>
        <BButton size="sm" variant="ghost" :loading="gitEnvLoading" @click="loadGitEnv(true)">{{ gitEnvLoading ? t('检测中…') : t('重新检测') }}</BButton>
      </div>
    </template>
  </div>
</template>

<style scoped>
.settings-about-git-path { overflow-wrap: anywhere; user-select: text; }
.settings-row-copy { flex: 1 1 160px; }
.settings-about-runtime { flex: 0 1 auto; }
@media (max-width: 767px) {
  .settings-row-copy { flex: none; max-width: 100%; }
}
.git-path-form > label { font-size: 13px; font-weight: 500; }
.git-path-form { display: grid; width: 100%; min-width: 0; gap: 8px; }
.git-path-input { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; align-items: start; }
.git-path-actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; }
.git-path-reset { margin-right: auto; }
</style>
