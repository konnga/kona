<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { BButton, BProvider, BScrollArea } from '@buddy-ui/vue'
import { ArrowUpRight, Check, ChevronDown, Download, ExternalLink, FolderOpen } from '@lucide/vue'
import { CONTENT, GITHUB_RELEASES_URL, GITHUB_REPO_URL, type Locale } from '../../i18n/content'
import { architectureHint, architectureLabel, DOWNLOAD_CONTENT } from '../../i18n/downloads'
import { systemNames, formatDownloadSize, useDownloads, type DownloadArch, type DownloadSystem } from '../../lib/downloads'
import { useSiteTheme } from '../../lib/site-theme'
import SoftwareBox from './SoftwareBox.vue'
import PlatformIcon from './PlatformIcon.vue'
import SiteFooter from './SiteFooter.vue'
import SiteNav from './SiteNav.vue'

const props = defineProps<{ lang: Locale }>()
const t = computed(() => DOWNLOAD_CONTENT[props.lang])
const { themeMode, resolvedTheme, cycleTheme } = useSiteTheme()
const { release, primaryDownload, target, groups } = useDownloads()
const selection = ref<DownloadSystem>()
const arch = ref<DownloadArch>()

const selectedGroup = computed(() => {
  const preferred = selection.value ?? target.value.system
  return groups.value.find(group => group.system === preferred) ?? groups.value[0]!
})
const system = computed(() => selectedGroup.value.system)
const chosenRow = computed(() => {
  const preferred = arch.value ?? (primaryDownload.value?.system === system.value ? primaryDownload.value.arch : undefined)
  return selectedGroup.value.rows.find(row => row.arch === preferred) ?? selectedGroup.value.rows[0]!
})
const asset = computed(() => chosenRow.value.primary)

onMounted(() => {
  const params = new URLSearchParams(window.location.search)
  const requested = groups.value.find(group => group.system === params.get('platform'))
  selection.value = requested?.system
  arch.value = requested?.rows.find(row => row.arch === params.get('arch'))?.arch
})

function chooseBuild(next: DownloadSystem, nextArch?: DownloadArch) {
  if (next === system.value && !nextArch) return
  selection.value = next
  arch.value = nextArch
  const url = new URL(window.location.href)
  url.searchParams.set('platform', next)
  if (nextArch) url.searchParams.set('arch', nextArch)
  else url.searchParams.delete('arch')
  history.replaceState(history.state, '', url)
}

const steps = computed(() => t.value.steps[system.value])
const platformHelp = computed(() => ({ mac: t.value.macHelp, win: t.value.winHelp, linux: t.value.linuxHelp })[system.value])
const allFiles = computed(() => groups.value.flatMap(group => group.rows.flatMap(row => [row.primary, ...row.alternates])))
const releaseUrl = computed(() => `${GITHUB_RELEASES_URL}/tag/${release.value.version}`)
const releaseDate = computed(() => release.value.publishedAt && new Intl.DateTimeFormat(CONTENT[props.lang].langAttr, {
  dateStyle: 'medium', timeZone: 'UTC',
}).format(new Date(release.value.publishedAt)))
const setupUrl = computed(() => `${GITHUB_REPO_URL}/blob/main/docs/${props.lang === 'zh' ? 'zh-CN/' : ''}agent-setup.md`)

</script>

<template>
  <div class="kona-site-shell" :data-site-theme="resolvedTheme">
    <BProvider :theme="resolvedTheme" layout="auto" material="glass" :locale="lang === 'zh' ? 'zh-CN' : 'en-US'">
      <SiteNav :lang="lang" :nav="CONTENT[lang].nav" :theme-mode="themeMode" page="download" @cycle-theme="cycleTheme" />
      <main class="download-page">
        <div class="page-wrap">
          <section id="packages" class="showcase" aria-labelledby="download-title">
            <SoftwareBox :asset="asset" :version="release.version" />
            <div class="configuration">
              <h1 id="download-title">{{ t.title }}</h1>
              <div class="release-meta">
                <a :href="releaseUrl" target="_blank" rel="noopener noreferrer">
                  {{ release.version }} · {{ t.releaseNotes }}<ArrowUpRight :size="13" aria-hidden="true" />
                </a>
                <time v-if="releaseDate" :datetime="release.publishedAt">{{ releaseDate }}</time>
              </div>

              <div class="platform-switch" role="group" :aria-label="t.platformLabel">
                <BButton
                  v-for="group in groups"
                  :key="group.system"
                  variant="ghost"
                  :aria-pressed="system === group.system"
                  @click="chooseBuild(group.system)"
                >
                  <PlatformIcon :system="group.system" :size="20" />{{ group.name }}
                </BButton>
              </div>
              <div class="architecture-options" role="group" :aria-label="t.architecture">
                <BButton
                  v-for="row in selectedGroup.rows"
                  :key="row.arch"
                  variant="ghost"
                  :aria-pressed="chosenRow.arch === row.arch"
                  @click="chooseBuild(system, row.arch)"
                >
                  <span class="radio" :class="{ checked: chosenRow.arch === row.arch }">
                    <Check v-if="chosenRow.arch === row.arch" :size="13" :stroke-width="3" />
                  </span>
                  <span>{{ architectureLabel(lang, system, row.arch) }}</span>
                  <small>{{ architectureHint(lang, system, row.arch) }}</small>
                </BButton>
              </div>
              <p class="platform-help">{{ platformHelp }}</p>
              <div class="download-actions" aria-live="polite">
                <a class="package-download" :href="asset.url" :download="asset.name" :aria-label="`${t.download} ${asset.name}`">
                  <Download :size="19" aria-hidden="true" />
                  {{ t.download }} {{ asset.format === 'AppImage' ? 'AppImage' : asset.format.toUpperCase() }}
                  <span v-if="asset.size">{{ formatDownloadSize(asset.size) }}</span>
                </a>
                <a
                  v-for="alt in chosenRow.alternates"
                  :key="alt.name"
                  class="alternate"
                  :href="alt.url"
                  :download="alt.name"
                  :aria-label="`${t.download} ${alt.name}`"
                >
                  {{ alt.format.toUpperCase() }} <Download :size="15" aria-hidden="true" />
                </a>
              </div>
            </div>
          </section>

          <section id="install" class="guide">
            <div class="section-heading">
              <h2>{{ t.install }}<span> / {{ selectedGroup.name }}</span></h2>
              <a :href="setupUrl" target="_blank" rel="noopener noreferrer">{{ t.setupDocs }}<ArrowUpRight :size="15" aria-hidden="true" /></a>
            </div>
            <ol class="install-steps">
              <li v-for="(step, index) in steps" :key="step.title">
                <span aria-hidden="true">0{{ index + 1 }}</span>
                <h3>{{ step.title }}</h3>
                <p>{{ step.text }}</p>
              </li>
            </ol>
          </section>

          <details id="all-files" class="all-files">
            <summary><FolderOpen :size="20" />{{ t.allFiles }}<span>{{ allFiles.length }}</span><ChevronDown :size="17" /></summary>
            <BScrollArea orientation="horizontal" :label="t.allFiles" class="files-scroll">
              <table class="files-table">
                <thead><tr><th>{{ t.system }}</th><th>{{ t.architecture }}</th><th>{{ t.file }}</th><th>{{ t.size }}</th><th><span class="sr-only">{{ t.download }}</span></th></tr></thead>
                <tbody>
                  <tr v-for="asset in allFiles" :key="asset.name">
                    <td><span class="file-system"><PlatformIcon :system="asset.system" :size="16" />{{ systemNames[asset.system] }}</span></td>
                    <td>{{ architectureLabel(lang, asset.system, asset.arch) }}</td>
                    <td class="filename">{{ asset.name }}</td>
                    <td>{{ formatDownloadSize(asset.size) }}</td>
                    <td><a :href="asset.url" :download="asset.name" :aria-label="`${t.download} ${asset.name}`">{{ t.download }}<Download :size="13" aria-hidden="true" /></a></td>
                  </tr>
                </tbody>
              </table>
            </BScrollArea>
          </details>
          <div class="files-links">
            <a v-if="release.checksumUrl" :href="release.checksumUrl" download="SHA256SUMS.txt">{{ t.checksums }}<Download :size="13" aria-hidden="true" /></a>
            <a :href="GITHUB_RELEASES_URL" target="_blank" rel="noopener noreferrer">{{ t.otherVersions }}<ExternalLink :size="12" aria-hidden="true" /></a>
            <a :href="`${GITHUB_REPO_URL}/blob/main/${lang === 'zh' ? 'README.zh-CN.md#安装' : 'README.md#installation'}`" target="_blank" rel="noopener noreferrer">{{ t.source }}<ExternalLink :size="12" aria-hidden="true" /></a>
          </div>
        </div>
      </main>
      <SiteFooter :lang="lang" compact />
    </BProvider>
  </div>
</template>

<style scoped>
.page-wrap { max-width: var(--wrap); margin: 0 auto; padding: 0 var(--gutter) 72px; }
.showcase {
  display: grid;
  grid-template-columns: 1.1fr 1fr;
  align-items: center;
  gap: clamp(30px, 6vw, 90px);
  padding: 60px 3% 76px 0;
  scroll-margin-top: 58px;
}
.configuration { min-width: 0; }
h1, h2, h3, p { margin: 0; }
h1 { font-size: clamp(40px, 4.4vw, 62px); letter-spacing: -.047em; font-weight: 710; line-height: 1.16; }
.release-meta, .release-meta a, .section-heading a, .files-links a { display: flex; align-items: center; gap: 5px; font-size: 14px; text-decoration: none; }
.release-meta { margin: 14px 0 34px; gap: 18px; color: var(--au-text-secondary); }
.release-meta a { color: var(--au-accent); font-weight: 530; }
.release-meta a:hover, .section-heading a:hover, .files-links a:hover { text-decoration: underline; text-underline-offset: 4px; }
.platform-switch, .architecture-options { display: grid; gap: 9px; grid-auto-columns: minmax(0, 1fr); grid-auto-flow: column; }
.platform-switch .au-button, .architecture-options .au-button {
  gap: 9px;
  height: 54px;
  padding: 0;
  font-size: 15px;
  font-weight: 540;
  border-radius: 12px;
  border: 1px solid var(--au-control-border);
  background: var(--au-surface);
  color: var(--au-text-secondary);
}
.platform-switch .au-button:hover, .architecture-options .au-button:hover { border-color: var(--au-text-secondary); color: var(--au-text); }
.platform-switch .au-button[aria-pressed=true] { color: var(--au-text); border-color: var(--au-text); box-shadow: inset 0 0 0 1px var(--au-text); }
.architecture-options { margin-top: 12px; }
.architecture-options .au-button {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 4px 10px;
  text-align: left;
  padding: 14px 16px;
  height: auto;
  color: var(--au-text);
}
.architecture-options .au-button[aria-pressed=true] { background: var(--au-accent-subtle); border-color: var(--au-accent); }
.radio { display: grid; place-items: center; width: 17px; height: 17px; border-radius: 50%; border: 1px solid var(--au-control-border); }
.radio.checked { background: var(--au-accent); color: var(--au-on-accent); border: 0; }
.architecture-options small { grid-column: 2; color: var(--au-text-secondary); font-size: 13px; font-weight: 420; }
.platform-help { font-size: 13px; margin-top: 14px; color: var(--au-text-secondary); line-height: 1.65; min-height: 3.3em; }
.download-actions { display: flex; align-items: stretch; gap: 10px; margin-top: 20px; }
.download-actions a { display: flex; align-items: center; gap: 9px; height: 56px; font-weight: 570; border-radius: 12px; padding: 0 20px; text-decoration: none; }
.package-download { flex: 1; background: var(--au-action-accent-start); color: var(--au-action-foreground); font-size: 17px; }
.package-download span { font-size: 13px; opacity: .74; font-weight: 450; margin-left: auto; }
.package-download:hover { background: color-mix(in srgb, var(--au-action-accent-start) 87%, var(--au-accent)); }
.alternate { font-size: 15px; border: 1px solid var(--au-control-border); }
.alternate:hover { background: var(--au-surface); }
.guide, .all-files { border-top: 1px solid var(--au-control-border); scroll-margin-top: 76px; }
.guide { padding: 36px 0 48px; }
.section-heading { display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap; }
h2 { font-size: 26px; font-weight: 650; letter-spacing: -.035em; }
h2 span { color: var(--au-text-tertiary); font-weight: 450; }
.install-steps { display: grid; grid-template-columns: repeat(3, 1fr); list-style: none; padding: 0; margin: 30px 0 0; gap: 5%; }
.install-steps li { display: grid; grid-template-columns: auto 1fr; align-content: start; gap: 7px 14px; }
.install-steps span { color: var(--au-accent); font: 500 15px/26px var(--font-mono); }
h3 { font-size: 17px; font-weight: 600; }
.install-steps p { grid-column: 2; font-size: 14px; line-height: 1.7; color: var(--au-text-secondary); }
.all-files summary { display: flex; align-items: center; gap: 12px; cursor: pointer; font-weight: 570; padding: 22px 0; }
.all-files summary::-webkit-details-marker { display: none; }
.all-files summary span { color: var(--au-text-secondary); font: 13px var(--font-mono); }
.all-files summary svg:last-child { margin-left: auto; }
.all-files[open] summary svg:last-child { transform: rotate(180deg); }
.files-scroll { border: 1px solid var(--au-line); border-radius: 14px; background: var(--au-surface); }
.files-table { width: 100%; border-collapse: collapse; text-align: left; white-space: nowrap; font-size: 14px; }
.files-table th { padding: 13px 18px; color: var(--au-text-secondary); background: var(--au-surface-muted); font-weight: 500; }
.files-table td { padding: 13px 18px; border-top: 1px solid var(--au-line); color: var(--au-text-secondary); }
.files-table tbody tr:hover { background: var(--au-accent-subtle); }
.file-system { display: inline-flex; align-items: center; gap: 9px; color: var(--au-text); font-weight: 550; }
.files-table .filename { font: 13px var(--font-mono); }
.files-table a { display: inline-flex; align-items: center; gap: 5px; color: var(--au-text); text-decoration: none; font-weight: 550; }
.files-table a:hover { color: var(--au-accent); }
.files-links { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 12px 20px; margin-top: 16px; }
.files-links a { display: inline-flex; align-items: center; gap: 6px; color: var(--au-text-secondary); font-size: 12px; text-decoration: none; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
@media (max-width: 960px) {
  .showcase { padding: 46px 0 56px; grid-template-columns: .9fr 1.1fr; gap: 24px; }
  .platform-switch .au-button { gap: 6px; font-size: 14px; }
  .architecture-options .au-button { padding: 12px; }
  .download-actions a { padding: 0 14px; }
}
@media (max-width: 760px) {
  .page-wrap { max-width: 548px; padding-bottom: 45px; }
  .showcase { display: flex; flex-direction: column; padding: 18px 0 38px; gap: 24px; }
  .showcase .exhibit { width: min(62vw, 265px); }
  .configuration { width: 100%; }
  h1 { font-size: 36px; text-align: center; }
  .release-meta { margin: 9px 0 22px; justify-content: center; }
  .release-meta, .release-meta a { font-size: 13px; }
  .platform-switch, .architecture-options { gap: 6px; }
  .platform-switch .au-button { height: 48px; }
  .architecture-options { margin-top: 8px; }
  .platform-help { margin-top: 12px; min-height: 0; }
  .download-actions { margin-top: 16px; gap: 7px; }
  .download-actions a { height: 50px; font-size: 15px; gap: 7px; }
  .guide { padding: 26px 0 32px; }
  .install-steps { grid-template-columns: 1fr; gap: 22px; margin-top: 20px; }
  h2 { font-size: 20px; }
  .section-heading a { font-size: 13px; }
  .files-table thead { display: none; }
  .files-table tbody { display: block; }
  .files-table tr {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    gap: 5px 10px;
    padding: 14px;
  }
  .files-table tr + tr { border-top: 1px solid var(--au-line); }
  .files-table td { padding: 0; border: 0; font-size: 12px; }
  .files-table .filename { grid-area: 2 / 1 / 3 / 3; font-size: 11px; white-space: normal; overflow-wrap: anywhere; }
  .files-table td:nth-child(4) { grid-area: 3 / 1 / 4 / 3; }
  .files-table td:last-child { grid-area: 1 / 3 / 4 / 4; }
  .files-table a { min-height: 44px; }
  .files-links { justify-content: flex-start; }
}
@media (max-width: 380px) {
  .architecture-options .au-button { padding: 10px 8px; gap: 4px 6px; font-size: 14px; }
  .platform-switch .au-button, .download-actions a { font-size: 13px; gap: 5px; }
  .download-actions a { padding: 0 10px; }
  .architecture-options small, .package-download span { font-size: 11px; }
}
</style>
