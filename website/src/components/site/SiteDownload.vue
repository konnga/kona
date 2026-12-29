<script setup lang="ts">
import { computed, ref } from 'vue'
import { BButton, BPopover } from '@buddy-ui/vue'
import { ArrowRight, ArrowUpRight, Check, ChevronDown, ChevronsUpDown, Download } from '@lucide/vue'
import { GITHUB_RELEASES_URL, type Locale } from '../../i18n/content'
import { architectureLabel, DOWNLOAD_CONTENT } from '../../i18n/downloads'
import { formatDownloadSize, useDownloads, type DownloadSystem } from '../../lib/downloads'
import { withBase } from '../../utils/url'
import PlatformIcon from './PlatformIcon.vue'

const props = defineProps<{ lang: Locale }>()
const { release, primaryDownload, groups } = useDownloads()
const open = ref(false)
const t = computed(() => DOWNLOAD_CONTENT[props.lang])
const anchor = ref<HTMLElement>()
const downloadPage = computed(() => withBase(props.lang === 'zh' ? 'download/' : 'en/download/'))
const expanded = ref<DownloadSystem | null>(null)
const pickerPage = computed(() => expanded.value && expanded.value !== primaryDownload.value?.system
  ? `${downloadPage.value}?platform=${expanded.value}`
  : downloadPage.value)
const buttonTitle = computed(() => {
  const asset = primaryDownload.value
  return asset ? `${t.value.download} ${asset.name}${asset.size ? ' · ' + formatDownloadSize(asset.size) : ''}` : t.value.title
})

function togglePicker(next: boolean) {
  if (next) expanded.value = primaryDownload.value?.system ?? groups.value[0]?.system ?? null
  open.value = next
}
</script>

<template>
  <div ref="anchor" class="site-download">
    <a
      class="download-primary"
      :href="primaryDownload?.url ?? downloadPage"
      :download="primaryDownload?.name"
      :title="buttonTitle"
      :aria-label="buttonTitle"
    >
      <Download :size="18" aria-hidden="true" />
      {{ t.title }}
    </a>
    <BPopover
      :open="open"
      :reference="anchor"
      :label="t.more"
      :show-close="false"
      :width="356"
      align="center"
      class="download-picker"
      @update:open="togglePicker"
    >
      <template #trigger>
        <BButton variant="ghost" class="download-more" :aria-label="t.more" :title="t.more">
          <template v-if="primaryDownload">
            <PlatformIcon :system="primaryDownload.system" :size="15" />
            {{ architectureLabel(lang, primaryDownload.system, primaryDownload.arch) }}
          </template>
          <template v-else>{{ t.system }}</template>
          <ChevronsUpDown :size="14" aria-hidden="true" />
        </BButton>
      </template>
      <section v-for="group in groups" :key="group.system" class="download-group">
        <BButton
          variant="ghost"
          class="system-row"
          :aria-expanded="expanded === group.system"
          @click="expanded = expanded === group.system ? null : group.system"
        >
          <PlatformIcon :system="group.system" :size="19" />
          {{ group.name }}
          <ChevronDown :size="16" aria-hidden="true" />
        </BButton>
        <div v-show="expanded === group.system" class="download-entries">
          <a
            v-for="row in group.rows"
            :key="row.arch"
            class="download-entry"
            :href="row.primary.url"
            :download="row.primary.name"
            :aria-label="`${t.download} ${group.name} ${architectureLabel(lang, group.system, row.arch)} ${row.primary.format}`"
            @click="open = false"
          >
            <span>
              {{ architectureLabel(lang, group.system, row.arch) }}
              <Check v-if="primaryDownload === row.primary" class="download-recommended" :size="15" :aria-label="t.recommended" />
            </span>
            <small>{{ row.primary.format === 'AppImage' ? row.primary.format : row.primary.format.toUpperCase() }}<template v-if="row.primary.size"> · {{ formatDownloadSize(row.primary.size) }}</template></small>
            <Download :size="15" aria-hidden="true" />
          </a>
        </div>
      </section>
      <template #footer>
        <div class="download-picker-footer">
          <a :href="pickerPage">{{ t.downloadCenter }}<ArrowRight :size="15" aria-hidden="true" /></a>
          <a :href="`${GITHUB_RELEASES_URL}/tag/${release.version}`" :aria-label="t.githubDownload" target="_blank" rel="noopener noreferrer">
            {{ release.version }}<ArrowUpRight :size="13" aria-hidden="true" />
          </a>
        </div>
      </template>
    </BPopover>
  </div>
</template>

<style scoped>
.site-download {
  display: inline-flex;
  align-items: center;
  min-height: 48px;
  padding: 5px;
  border-radius: 13px;
  background: var(--atelier-bg);
  color: var(--atelier-ink);
  box-shadow: 0 1px 2px #20150626, inset 0 0 0 1px #ffffff26;
}
.download-primary, .download-more.au-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 9px;
  padding: 0 15px;
  min-height: 38px;
  font-size: 15px;
  font-weight: 560;
  text-decoration: none;
}
.download-primary { border-radius: 9px; }
.download-primary svg { color: var(--atelier-accent); transition: transform .18s ease; }
.download-primary:hover svg { transform: translateY(2px); }
.download-more.au-button {
  gap: 6px;
  padding: 0 10px;
  font-size: 13px;
  background: #ffffff16;
  color: inherit;
  border-radius: 9px;
}
.download-more.au-button:is(:hover, [aria-expanded=true]) { color: var(--atelier-bg); background: var(--atelier-accent); }
:global(.au-popover.download-picker) {
  --au-radius-popover: 16px;
  --au-shadow-popover: var(--shadow-lg);
  border-color: var(--au-line);
}
:global(.download-picker .au-popover-scroll > .au-scroll-area-viewport) { padding: 7px; }
:global(.download-picker .au-popover-footer) { margin-top: 6px; }
.download-group + .download-group { margin-top: 2px; }
.system-row.au-button {
  justify-content: flex-start;
  width: 100%;
  height: 44px;
  gap: 12px;
  padding: 0 12px;
  font-weight: 560;
  font-size: 15px;
  color: var(--au-text);
  border-radius: 10px;
}
.system-row.au-button[aria-expanded=true] { background: var(--au-surface-muted); }
.system-row svg { margin-left: auto; color: var(--au-text-secondary); }
.system-row[aria-expanded=true] svg { transform: rotate(180deg); }
.download-entries { padding: 3px 0 3px 32px; position: relative; }
.download-entries::before { content: ''; position: absolute; top: 8px; bottom: 8px; left: 22px; border-left: 1px solid var(--au-control-border); }
.download-entry, .download-entry span { display: flex; gap: 7px; align-items: center; }
.download-entry { min-height: 43px; padding: 0 12px; border-radius: 9px; font-size: 14px; font-weight: 500; text-decoration: none; }
.download-entry small { margin-left: auto; color: var(--au-text-secondary); font-size: 12px; font-weight: 420; }
.download-entry:hover { background: var(--au-accent-subtle); }
.download-recommended, .download-entry:hover > svg { color: var(--au-accent); }
.download-picker-footer { display: flex; align-items: center; justify-content: space-between; padding: 6px 10px 0; border-top: 1px solid var(--au-line); }
.download-picker-footer a { display: inline-flex; gap: 5px; align-items: center; min-height: 34px; font-size: 13px; font-weight: 540; text-decoration: none; }
.download-picker-footer a:last-child { font: 12px var(--font-mono); color: var(--au-text-secondary); }
.download-picker-footer a:hover { color: var(--au-accent); }
@media (max-width: 380px) {
  .download-primary, .download-more.au-button { padding-inline: 8px; gap: 5px; }
  .download-entries { padding-left: 19px; }
  .download-entries::before { left: 12px; }
  .download-entry { gap: 5px; padding-inline: 6px; }
  .download-entry small { font-size: 11px; }
}
</style>
