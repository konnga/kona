<script setup lang="ts">
import { computed } from 'vue'
import { BButton, BProgress, BScrollArea } from '@buddy-ui/vue'
import { ArrowUp, Download, RefreshCw, X } from '@lucide/vue'
import BrandMark from './BrandMark.vue'
import MarkdownMessage from './MarkdownMessage.vue'
import { formatTransferBytes, selectLocalizedReleaseNotes, type AppUpdateState } from '../../../shared/app-update'
import { locale as activeLocale, t } from '../i18n'

const props = defineProps<{
  update: AppUpdateState
  visible: boolean
}>()

const emit = defineEmits<{
  details: []
  download: []
  install: []
  dismiss: []
}>()

const versionLabel = computed(() => (props.update.availableVersion ? `v${props.update.availableVersion}` : ''))
const canRestartInstall = computed(() => props.update.mode === 'auto' || props.update.mode === 'mac-replace')
const localizedNotes = computed(() => selectLocalizedReleaseNotes(props.update.releaseNotes, activeLocale.value))

const heading = computed(() => {
  if (props.update.phase === 'downloading') return t('正在下载更新')
  if (props.update.phase === 'downloaded') {
    return canRestartInstall.value ? t('更新已就绪') : t('安装包已下载')
  }
  return t('发现新版本')
})

const subtitle = computed(() => {
  if (props.update.phase === 'downloading') {
    const progress = props.update.progress
    if (!progress) return t('正在连接下载服务器…')
    const size = progress.total > 0
      ? `${formatTransferBytes(progress.transferred)} / ${formatTransferBytes(progress.total)}`
      : formatTransferBytes(progress.transferred)
    const speed = progress.bytesPerSecond > 0 ? ` · ${formatTransferBytes(progress.bytesPerSecond)}/s` : ''
    return `${size}${speed}`
  }
  if (props.update.phase === 'downloaded') {
    return canRestartInstall.value
      ? t('重启应用即可完成安装，安装不影响运行中的后台任务。')
      : t('安装包已下载，打开即可覆盖安装。')
  }
  return ''
})
</script>

<template>
  <aside
    v-if="visible"
    class="app-update-toast"
    :data-phase="update.phase"
    role="status"
    :aria-label="heading"
  >
    <div class="app-update-toast-backdrop" aria-hidden="true">
      <svg class="app-update-toast-motif" viewBox="0 0 220 96" fill="none">
        <defs>
          <linearGradient id="kona-upgrade-fade" x1="0" y1="96" x2="0" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="currentColor" stop-opacity="0" />
            <stop offset="55%" stop-color="currentColor" stop-opacity="0.34" />
            <stop offset="100%" stop-color="currentColor" stop-opacity="0.72" />
          </linearGradient>
        </defs>
        <g stroke="url(#kona-upgrade-fade)" stroke-linecap="round" stroke-linejoin="round">
          <path d="M132 82V42M124 50L132 42L140 50" stroke-width="1.5" opacity="0.45" />
          <path d="M164 88V28M154 38L164 28L174 38" stroke-width="1.8" opacity="0.8" />
          <path d="M196 76V46M189 53L196 46L203 53" stroke-width="1.4" opacity="0.4" />
          <path d="M104 86V60M98 66L104 60L110 66" stroke-width="1.25" opacity="0.28" />
        </g>
        <g fill="currentColor">
          <circle cx="148" cy="22" r="1.5" opacity="0.32" />
          <circle cx="182" cy="18" r="2" opacity="0.42" />
          <circle cx="206" cy="34" r="1.25" opacity="0.28" />
          <circle cx="118" cy="34" r="1.25" opacity="0.24" />
        </g>
      </svg>
    </div>

    <header class="app-update-toast-header">
      <div class="app-update-toast-lead">
        <span class="app-update-toast-mark" aria-hidden="true">
          <BrandMark />
          <span class="app-update-toast-mark-badge">
            <ArrowUp />
          </span>
        </span>
        <div class="app-update-toast-heading">
          <div class="app-update-toast-title">
            <strong>{{ heading }}</strong>
            <span v-if="versionLabel" class="app-update-toast-version">{{ versionLabel }}</span>
          </div>
          <p v-if="subtitle" class="app-update-toast-subtitle">{{ subtitle }}</p>
        </div>
      </div>
      <BButton
        v-if="update.phase !== 'downloading'"
        variant="ghost"
        size="sm"
        class="app-update-toast-close"
        :aria-label="t('稍后提醒')"
        @click="emit('dismiss')"
      >
        <X aria-hidden="true" />
      </BButton>
    </header>

    <div v-if="update.phase === 'downloading'" class="app-update-toast-progress">
      <BProgress
        :value="update.progress && update.progress.total > 0 ? update.progress.percent : null"
        :max="100"
        :label="t('下载进度')"
        :show-value="Boolean(update.progress && update.progress.total > 0)"
      />
    </div>

    <BScrollArea
      v-if="localizedNotes"
      class="app-update-toast-notes"
      :label="t('更新说明')"
    >
      <div class="settings-update-notes-body app-update-toast-notes-body">
        <MarkdownMessage :text="localizedNotes" />
      </div>
    </BScrollArea>

    <footer class="app-update-toast-actions">
      <BButton variant="ghost" size="sm" class="app-update-toast-details" @click="emit('details')">{{ t('查看详情') }}</BButton>
      <BButton v-if="update.phase === 'available'" variant="primary" size="sm" class="app-update-toast-cta" @click="emit('download')">
        <Download aria-hidden="true" />{{ t('下载更新') }}
      </BButton>
      <BButton v-else-if="update.phase === 'downloaded'" variant="primary" size="sm" class="app-update-toast-cta" @click="emit('install')">
        <RefreshCw aria-hidden="true" />{{ canRestartInstall ? t('重启并更新') : t('打开安装包') }}
      </BButton>
    </footer>
  </aside>
</template>
