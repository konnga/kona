<script setup lang="ts">
import { computed, ref } from 'vue'
import { BButton, BPopover } from '@buddy-ui/vue'
import { ArrowUpRight, ChevronDown, ChevronRight, Download } from '@lucide/vue'
import { GITHUB_RELEASES_URL, type Locale } from '../../i18n/content'
import { architectureHint, architectureLabel, DOWNLOAD_CONTENT } from '../../i18n/downloads'
import { systemNames, formatDownloadSize, useDownloads } from '../../lib/downloads'
import { withBase } from '../../utils/url'
import PlatformIcon from './PlatformIcon.vue'

const props = defineProps<{ lang: Locale }>()
const { release, primaryDownload, groups } = useDownloads()
const open = ref(false)
const t = computed(() => DOWNLOAD_CONTENT[props.lang])
const anchor = ref<HTMLElement>()
const downloadPage = computed(() => withBase(props.lang === 'zh' ? 'download/' : 'en/download/'))
const buttonLabel = computed(() => {
  const asset = primaryDownload.value
  if (!asset) return props.lang === 'zh' ? '下载桌面版' : 'Download for desktop'
  const system = systemNames[asset.system]
  return props.lang === 'zh' ? `下载 ${system} 版` : `Download for ${system}`
})
const buttonTitle = computed(() => {
  const asset = primaryDownload.value
  return asset ? `${buttonLabel.value} · ${architectureLabel(props.lang, asset.system, asset.arch)} · ${asset.format} · ${release.value.version}` : undefined
})
</script>

<template>
  <div ref="anchor" class="site-download">
    <a
      class="download-primary"
      :href="primaryDownload?.url ?? downloadPage"
      :download="primaryDownload?.name"
      :title="buttonTitle"
    >
      <PlatformIcon v-if="primaryDownload" :system="primaryDownload.system" :size="18" />
      <Download v-else :size="17" aria-hidden="true" />
      <span>{{ buttonLabel }}</span>
      <span v-if="primaryDownload" class="download-primary-arch">· {{ architectureLabel(lang, primaryDownload.system, primaryDownload.arch) }}</span>
    </a>
    <BPopover
      v-model:open="open"
      :reference="anchor"
      :label="t.more"
      :show-close="false"
      :width="lang === 'zh' ? 552 : 648"
      align="center"
      class="download-picker"
    >
      <template #trigger>
        <BButton variant="primary" size="md" icon-only class="download-more" :aria-label="t.more" :title="t.more">
          <ChevronDown :size="16" aria-hidden="true" />
        </BButton>
      </template>
      <div class="download-platforms" :lang="lang">
        <section v-for="group in groups" :key="group.system" class="download-group">
          <h3><PlatformIcon :system="group.system" :size="16" />{{ group.name }}</h3>
          <a
            v-for="row in group.rows"
            :key="row.arch"
            class="download-entry"
            :href="row.primary.url"
            :download="row.primary.name"
            :aria-label="`${group.name} ${architectureLabel(lang, group.system, row.arch)} ${row.primary.format}`"
            @click="open = false"
          >
            <span class="download-entry-title">
              {{ architectureLabel(lang, group.system, row.arch) }}
              <span v-if="primaryDownload?.system === group.system && primaryDownload.arch === row.arch" class="download-recommended">{{ t.recommended }}</span>
            </span>
            <span class="download-entry-detail">{{ group.system === 'linux' ? row.primary.format : architectureHint(lang, group.system, row.arch) }}<template v-if="row.primary.size"> · {{ formatDownloadSize(row.primary.size) }}</template></span>
          </a>
        </section>
      </div>
      <template #footer>
        <div class="download-picker-footer">
          <a :href="downloadPage">{{ t.allAndInstall }}<ChevronRight :size="15" aria-hidden="true" /></a>
          <a :href="`${GITHUB_RELEASES_URL}/tag/${release.version}`" target="_blank" rel="noopener noreferrer">{{ t.githubDownload }}<ArrowUpRight :size="15" aria-hidden="true" /></a>
        </div>
      </template>
    </BPopover>
  </div>
</template>

<style scoped>
.site-download {
  display: inline-flex;
  align-items: stretch;
  max-width: 100%;
  border-radius: 999px;
  background: var(--au-action-accent-start);
  color: var(--au-action-foreground);
}
.download-primary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 9px;
  min-height: 48px;
  padding: 0 19px 0 24px;
  border-radius: 999px 0 0 999px;
  font-size: 16px;
  font-weight: 560;
  text-decoration: none;
}
.download-primary-arch { opacity: 0.68; font-weight: 450; }
.site-download .download-more.au-button[data-variant='primary'] {
  width: 50px;
  min-width: 50px;
  height: 48px;
  padding: 0;
  border: none;
  border-radius: 0 999px 999px 0;
  box-shadow: none;
  background: color-mix(in srgb, currentColor 7%, transparent);
}
.download-primary:hover,
.site-download .download-more.au-button[data-variant='primary']:is(:hover, [aria-expanded='true']) {
  background: color-mix(in srgb, currentColor 13%, transparent);
}
.download-more svg { transition: transform 160ms ease; }
.download-more[aria-expanded='true'] svg { transform: rotate(180deg); }
:global(.au-popover.download-picker) {
  --au-radius-popover: 22px;
  --au-shadow-popover: var(--shadow-lg);
  border-color: var(--au-line);
  background: color-mix(in srgb, var(--au-surface-raised) 96%, transparent);
}
:global(.download-picker .au-popover-scroll > .au-scroll-area-viewport) { padding: 20px 8px 12px; }
:global(.download-picker .au-popover-footer) { margin-top: 11px; }
.download-platforms { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }
.download-group { min-width: 0; padding: 0 15px; }
.download-group + .download-group { border-left: 1px solid var(--au-line); }
.download-group h3 {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 10px;
  font-size: 15px;
  font-weight: 550;
  line-height: 1.35;
  color: var(--au-text-secondary);
}
.download-group h3 .platform-icon { color: var(--au-text); }
.download-entry { display: block; padding: 8px; margin: 0 -8px; border-radius: 9px; text-decoration: none; }
.download-entry + .download-entry { margin-top: 3px; }
.download-entry:hover { background: var(--au-accent-subtle); }
.download-entry-title { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; color: var(--au-text); font-size: 15px; line-height: 20px; font-weight: 560; }
.download-recommended { color: var(--au-accent); background: var(--au-accent-subtle); padding: 0 5px; border-radius: 6px; font-size: 12px; line-height: 18px; font-weight: 600; }
.download-entry-detail { display: block; margin-top: 2px; color: var(--au-text-secondary); font-size: 14px; line-height: 20px; }
.download-picker-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
  padding: 10px 12px 0;
  border-top: 1px solid var(--au-line);
}
.download-picker-footer a { display: inline-flex; align-items: center; gap: 5px; line-height: 22px; color: var(--au-text-secondary); font-size: 14px; font-weight: 500; text-decoration: none; }
.download-picker-footer a:hover { color: var(--au-text); }
.download-platforms:lang(en) .download-recommended { font-size: 11px; padding-inline: 4px; }
@media (min-width: 621px) {
  .download-platforms:lang(en) { grid-template-columns: 1.2fr 1fr 1fr; }
}
@media (max-width: 700px) { .download-primary-arch { display: none; } }
@media (max-width: 620px) {
  :global(.download-picker .au-popover-scroll > .au-scroll-area-viewport) { padding: 14px 8px 8px; }
  :global(.download-picker .au-popover-footer) { margin-top: 7px; }
  .download-platforms { grid-template-columns: 1fr; gap: 7px; }
  .download-group { display: grid; grid-template-columns: 1fr 1fr; gap: 0 14px; padding: 0 8px; }
  .download-group + .download-group { padding-top: 10px; border-left: 0; border-top: 1px solid var(--au-line); }
  .download-group h3 { grid-column: 1 / -1; margin-bottom: 1px; font-size: 14px; }
  .download-entry { padding: 6px; margin: 0 -6px; }
  .download-entry + .download-entry { margin-top: 0; }
  .download-entry-detail { font-size: 12px; line-height: 17px; }
  .download-picker-footer { padding: 6px 6px 0; }
  .download-picker-footer a { min-height: 32px; font-size: 12px; gap: 2px; }
}
@media (max-width: 365px) {
  .download-primary { padding: 0 14px; font-size: 14px; }
  .download-entry-detail { font-size: 11px; }
}
@media (prefers-reduced-motion: reduce) { .download-more svg { transition: none; } }
</style>
