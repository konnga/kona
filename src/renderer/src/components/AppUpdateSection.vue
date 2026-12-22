<script setup lang="ts">
import { computed } from 'vue'
import { BButton, BProgress, BScrollArea, BSwitch } from '@buddy-ui/vue'
import { Download, ExternalLink, RefreshCw } from '@lucide/vue'
import MarkdownMessage from './MarkdownMessage.vue'
import { formatTransferBytes, selectLocalizedReleaseNotes } from '../../../shared/app-update'
import { useAppUpdate } from '../composables/use-app-update'
import { useAppMessage } from '../message'
import { intlLocale, locale as activeLocale, t } from '../i18n'

const message = useAppMessage()
const updater = useAppUpdate()
const update = updater.state
const localizedNotes = computed(() => selectLocalizedReleaseNotes(update.value.releaseNotes, activeLocale.value))

const statusBadge = computed(() => {
  if (update.value.phase === 'available') return { state: 'available', text: `v${update.value.availableVersion}` }
  if (update.value.phase === 'downloading') return { state: 'downloading', text: `${Math.round(update.value.progress?.percent ?? 0)}%` }
  if (update.value.phase === 'downloaded') return { state: 'installed', text: t('已就绪') }
  if (update.value.phase === 'up-to-date') return { state: 'installed', text: t('已是最新') }
  if (update.value.phase === 'error') return { state: 'missing', text: t('检查失败') }
  return null
})

const checkedAtText = computed(() => {
  if (!update.value.checkedAt) return ''
  const date = new Date(update.value.checkedAt)
  if (Number.isNaN(date.getTime())) return ''
  try {
    return new Intl.DateTimeFormat(intlLocale(), {
      hour: '2-digit',
      minute: '2-digit',
    }).format(date)
  } catch {
    return ''
  }
})

const releaseDateText = computed(() => {
  if (!update.value.releaseDate) return ''
  const date = new Date(update.value.releaseDate)
  if (Number.isNaN(date.getTime())) return ''
  try {
    return new Intl.DateTimeFormat(intlLocale(), {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(date)
  } catch {
    return ''
  }
})

const statusDetail = computed(() => {
  const s = update.value
  if (s.phase === 'checking') return t('正在检查 GitHub Releases…')
  if (s.phase === 'up-to-date') {
    return checkedAtText.value
      ? t('当前已是最新版本（上次检查 {0}）', { 0: checkedAtText.value })
      : t('当前已是最新版本')
  }
  if (s.phase === 'available') {
    const parts = [
      releaseDateText.value,
      s.assetName,
    ].filter(Boolean)
    return parts.join(' · ')
  }
  if (s.phase === 'downloading') {
    const p = s.progress
    if (!p) return t('正在连接下载服务器…')
    const size = p.total > 0
      ? `${formatTransferBytes(p.transferred)} / ${formatTransferBytes(p.total)}`
      : formatTransferBytes(p.transferred)
    const speed = p.bytesPerSecond > 0 ? ` · ${formatTransferBytes(p.bytesPerSecond)}/s` : ''
    return `${size}${speed}`
  }
  if (s.phase === 'downloaded') {
    return s.mode === 'auto' || s.mode === 'mac-replace'
      ? t('重启应用即可完成安装，安装不影响运行中的后台任务。')
      : t('安装包已下载，打开即可覆盖安装。')
  }
  if (s.phase === 'error') return s.error || t('检查更新失败，请稍后重试。')
  return checkedAtText.value ? t('上次检查 {0}', { 0: checkedAtText.value }) : ''
})

async function handleCheck() {
  const next = await updater.checkForUpdate(true)
  if (!next) return
  if (next.phase === 'up-to-date') {
    message.info(t('当前已是最新版本'), { id: 'about:app-update', duration: 2400 })
  } else if (next.phase === 'available' && next.availableVersion) {
    message.success(t('发现新版本 Kona {0}', { 0: `v${next.availableVersion}` }), { id: 'about:app-update', duration: 3200 })
  }
}

async function handleDownload() {
  await updater.downloadUpdate()
}

async function handleInstall() {
  await updater.installUpdate()
}

function handleToggleAutoCheck(enabled: boolean) {
  void updater.setPreferences({ autoCheck: enabled })
}

function handleToggleAutoDownload(enabled: boolean) {
  void updater.setPreferences({ autoDownload: enabled })
}

function handleTogglePrerelease(enabled: boolean) {
  void updater.setPreferences({ includePrerelease: enabled })
}
</script>

<template>
  <section class="settings-group" data-setting-id="about-update">
    <h2 class="settings-group-title">{{ t('软件更新') }}</h2>
    <div class="settings-card">
      <div class="settings-row settings-update-row">
        <div class="settings-row-copy">
          <div class="settings-update-title">
            <span>{{ update.availableVersion && ['available', 'downloading', 'downloaded'].includes(update.phase) ? (update.releaseName || `Kona v${update.availableVersion}`) : t('检查更新') }}</span>
            <span v-if="statusBadge" class="settings-about-badge" :data-state="statusBadge.state" role="status">{{ statusBadge.text }}</span>
          </div>
          <p v-if="statusDetail" class="muted" :class="{ 'settings-update-error': update.phase === 'error' }">{{ statusDetail }}</p>
        </div>
        <div class="settings-about-runtime">
          <template v-if="update.phase === 'available'">
            <BButton size="sm" variant="primary" @click="handleDownload">
              <Download aria-hidden="true" />{{ t('下载更新') }}
            </BButton>
            <BButton size="sm" variant="ghost" @click="updater.openRelease()">
              <ExternalLink aria-hidden="true" />{{ t('发布页') }}
            </BButton>
          </template>
          <template v-else-if="update.phase === 'downloading'">
            <BButton size="sm" variant="ghost" disabled :loading="true">{{ t('下载中…') }}</BButton>
          </template>
          <template v-else-if="update.phase === 'downloaded'">
            <BButton size="sm" variant="primary" @click="handleInstall">
              <RefreshCw aria-hidden="true" />{{ update.mode === 'auto' || update.mode === 'mac-replace' ? t('重启并更新') : t('打开安装包') }}
            </BButton>
            <BButton size="sm" variant="ghost" @click="updater.openRelease()">
              <ExternalLink aria-hidden="true" />{{ t('发布页') }}
            </BButton>
          </template>
          <template v-else-if="update.phase === 'error'">
            <BButton size="sm" variant="ghost" @click="handleCheck">
              <RefreshCw aria-hidden="true" />{{ t('重试') }}
            </BButton>
            <BButton size="sm" variant="ghost" @click="updater.openRelease()">
              <ExternalLink aria-hidden="true" />{{ t('发布页') }}
            </BButton>
          </template>
          <template v-else>
            <BButton size="sm" variant="ghost" :loading="update.phase === 'checking'" @click="handleCheck">
              <RefreshCw v-if="update.phase !== 'checking'" aria-hidden="true" />{{ update.phase === 'checking' ? t('检查中…') : t('检查更新') }}
            </BButton>
          </template>
        </div>
      </div>

      <div v-if="update.phase === 'downloading'" class="settings-update-progress">
        <BProgress
          :value="update.progress && update.progress.total > 0 ? update.progress.percent : null"
          :max="100"
          :label="t('下载进度')"
          :show-value="Boolean(update.progress && update.progress.total > 0)"
        />
      </div>

      <div
        v-if="localizedNotes && ['available', 'downloading', 'downloaded'].includes(update.phase)"
        class="settings-update-notes"
      >
        <BScrollArea class="settings-update-notes-scroll" :label="t('更新说明')">
          <div class="settings-update-notes-body">
            <MarkdownMessage :text="localizedNotes" />
          </div>
        </BScrollArea>
      </div>

      <div class="settings-row">
        <span>{{ t('自动检查更新') }}</span>
        <BSwitch
          :model-value="update.preferences.autoCheck"
          :label="t('自动检查更新')"
          @update:model-value="handleToggleAutoCheck"
        />
      </div>

      <div class="settings-row">
        <span>{{ t('后台静默下载更新') }}</span>
        <BSwitch
          :model-value="update.preferences.autoDownload"
          :disabled="!update.preferences.autoCheck"
          :label="t('后台静默下载更新')"
          @update:model-value="handleToggleAutoDownload"
        />
      </div>

      <div class="settings-row">
        <span>{{ t('包含预发布版本') }}</span>
        <BSwitch
          :model-value="update.preferences.includePrerelease"
          :label="t('包含预发布版本')"
          @update:model-value="handleTogglePrerelease"
        />
      </div>
    </div>
  </section>
</template>
