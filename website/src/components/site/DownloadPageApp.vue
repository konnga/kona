<script setup lang="ts">
import { computed, ref } from 'vue'
import { BButton, BProvider, BScrollArea } from '@buddy-ui/vue'
import { ArrowDown, ArrowUpRight, ChevronRight, Download, ExternalLink } from '@lucide/vue'
import { CONTENT, GITHUB_RELEASES_URL, GITHUB_REPO_URL, type Locale } from '../../i18n/content'
import { architectureLabel, DOWNLOAD_CONTENT } from '../../i18n/downloads'
import { systemNames, formatDownloadSize, useDownloads, type DownloadSystem } from '../../lib/downloads'
import { useSiteTheme } from '../../lib/site-theme'
import { withBase } from '../../utils/url'
import DownloadBackdrop from './DownloadBackdrop.vue'
import PlatformIcon from './PlatformIcon.vue'
import SiteFooter from './SiteFooter.vue'
import SiteNav from './SiteNav.vue'

const props = defineProps<{ lang: Locale }>()
const t = computed(() => DOWNLOAD_CONTENT[props.lang])
const { themeMode, resolvedTheme, cycleTheme } = useSiteTheme()
const { release, primaryDownload, target, groups } = useDownloads()
const selection = ref<DownloadSystem>()
const selectedGroup = computed(() => {
  const preferred = selection.value ?? target.value.system
  return groups.value.find(group => group.system === preferred) ?? groups.value[0]!
})
const system = computed(() => selectedGroup.value.system)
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
        <header class="download-hero">
          <DownloadBackdrop />
          <div class="page-wrap hero-inner">
            <div>
              <h1>{{ t.title }}</h1>
              <div class="release-meta">
                <span>{{ release.version }}</span>
                <time v-if="releaseDate" :datetime="release.publishedAt">{{ releaseDate }}</time>
                <a :href="releaseUrl" target="_blank" rel="noopener noreferrer">{{ t.releaseNotes }}<ArrowUpRight :size="13" aria-hidden="true" /></a>
              </div>
            </div>
            <div class="hero-bee" aria-hidden="true">
              <div class="bee-ring" />
              <img :src="withBase('kona-logo.png')" width="114" height="114" alt="" />
            </div>
          </div>
        </header>

        <div class="page-wrap page-content">
          <section id="packages" class="packages" :aria-label="t.platformLabel">
            <div class="platform-switch" role="group" :aria-label="t.platformLabel">
              <BButton
                v-for="group in groups"
                :key="group.system"
                variant="ghost"
                :aria-pressed="system === group.system"
                @click="selection = group.system"
              >
                <PlatformIcon :system="group.system" :size="18" />
                {{ group.name }}
              </BButton>
            </div>
            <div class="platform-panel">
              <div class="platform-packages">
                <h2>{{ lang === 'zh' ? '下载' : 'Download for' }} {{ selectedGroup.name }}</h2>
                <div class="architecture-options">
                  <div v-for="row in selectedGroup.rows" :key="row.arch" class="architecture-option">
                    <a
                      class="package-download"
                      :class="{ recommended: primaryDownload?.system === system && primaryDownload.arch === row.arch }"
                      :href="row.primary.url"
                      :aria-label="`${t.download} ${selectedGroup.name} ${architectureLabel(lang, system, row.arch)} ${row.primary.format}`"
                      :download="row.primary.name"
                    >
                      <span>
                        <strong>{{ architectureLabel(lang, system, row.arch) }}</strong>
                        <small>{{ row.primary.format === 'AppImage' ? 'AppImage' : row.primary.format.toUpperCase() }}<template v-if="row.primary.size"> · {{ formatDownloadSize(row.primary.size) }}</template></small>
                      </span>
                      <ArrowDown :size="17" class="package-arrow" aria-hidden="true" />
                    </a>
                    <div class="alternate-formats">
                      <a
                        v-for="asset in row.alternates"
                        :key="asset.name"
                        :href="asset.url"
                        :download="asset.name"
                        :aria-label="`${t.download} ${asset.name}`"
                      >
                        {{ asset.format.toUpperCase() }}<ArrowDown :size="12" aria-hidden="true" />
                      </a>
                    </div>
                  </div>
                </div>
                <p class="platform-help">{{ platformHelp }}</p>
              </div>
              <div class="install-guide">
                <h2>{{ t.install }}</h2>
                <ol class="install-steps">
                  <li v-for="(step, index) in steps" :key="step.title">
                    <span>{{ index + 1 }}</span>
                    <div><h3>{{ step.title }}</h3><p>{{ step.text }}</p></div>
                  </li>
                </ol>
              </div>
            </div>
          </section>

          <section class="first-run">
            <div><h2>{{ t.firstRun }}</h2><p>{{ t.firstRunText }}</p></div>
            <a :href="setupUrl" target="_blank" rel="noopener noreferrer">{{ t.setupDocs }}<ChevronRight :size="16" aria-hidden="true" /></a>
          </section>

          <section id="all-files" class="all-files" aria-labelledby="all-files-title">
            <div class="section-heading"><h2 id="all-files-title">{{ t.allFiles }}</h2><span>{{ release.version }}</span></div>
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
            <div class="files-links">
              <a v-if="release.checksumUrl" :href="release.checksumUrl" download="SHA256SUMS.txt">{{ t.checksums }}<Download :size="13" aria-hidden="true" /></a>
              <a :href="GITHUB_RELEASES_URL" target="_blank" rel="noopener noreferrer">{{ t.otherVersions }}<ExternalLink :size="12" aria-hidden="true" /></a>
              <a :href="`${GITHUB_REPO_URL}/blob/main/${lang === 'zh' ? 'README.zh-CN.md#安装' : 'README.md#installation'}`" target="_blank" rel="noopener noreferrer">{{ t.source }}<ExternalLink :size="12" aria-hidden="true" /></a>
            </div>
          </section>
        </div>
      </main>
      <SiteFooter :lang="lang" compact />
    </BProvider>
  </div>
</template>

<style scoped>

.page-wrap { position: relative; max-width: var(--wrap); margin: 0 auto; padding: 0 var(--gutter); }
.download-hero { position: relative; isolation: isolate; overflow: hidden; padding: 44px 0 78px; border-bottom: 1px solid var(--au-line); }
.hero-inner { display: flex; align-items: center; justify-content: space-between; gap: 32px; }
h1 { margin: 0; font-size: clamp(42px, 5vw, 64px); font-weight: 720; line-height: 1.12; letter-spacing: -0.045em; }
.release-meta { display: inline-flex; align-items: center; gap: 14px; font-size: 14px; margin-top: 20px; }
.release-meta > span { background: var(--au-accent-subtle); color: var(--au-accent); border: 1px solid var(--au-accent-border); border-radius: 999px; padding: 3px 10px; font-weight: 550; }
.release-meta a { display: inline-flex; align-items: center; gap: 4px; text-decoration: none; color: var(--au-text-secondary); }
.release-meta time { color: var(--au-text-secondary); }
.release-meta a:hover, .files-links a:hover { color: var(--au-accent); }
.hero-bee { position: relative; display: grid; place-items: center; width: 172px; height: 172px; flex: 0 0 auto; margin-right: 50px; }
.hero-bee img { position: relative; transform: rotate(-9deg); filter: drop-shadow(0 14px 20px var(--au-accent-subtle)); }
.bee-ring { position: absolute; inset: 0; border: 1px solid var(--au-accent-border); border-radius: 50%; opacity: 0.5; }
.bee-ring::before { content: ''; position: absolute; inset: 18px; border: 1px dashed var(--au-accent-border); border-radius: inherit; }
.page-content { padding-bottom: 80px; }
.packages { position: relative; margin-top: -38px; border: 1px solid var(--au-line); border-radius: 20px; background: var(--au-surface); box-shadow: var(--shadow); overflow: hidden; scroll-margin-top: 84px; }
.platform-switch {
  display: flex;
  gap: 16px;
  padding: 0 28px;
  border-bottom: 1px solid var(--au-line);
}
.platform-switch .au-button {
  position: relative;
  height: 60px;
  gap: 9px;
  padding: 0 10px;
  border-radius: 0;
  color: var(--au-text-secondary);
  font-size: 16px;
  background: transparent;
}
.platform-switch .au-button:is(:hover, [aria-pressed='true']) { color: var(--au-text); }
.platform-switch .au-button[aria-pressed='true']::after {
  content: '';
  position: absolute;
  inset: auto 4px -1px;
  border-bottom: 3px solid var(--au-accent);
  border-radius: 3px;
}
.platform-panel { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 36px; padding: 36px; }
.platform-panel h2 { margin: 0 0 22px; font-size: 22px; font-weight: 640; letter-spacing: -0.025em; }
.architecture-options { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.architecture-option { min-width: 0; }
.package-download { display: flex; align-items: center; gap: 11px; min-height: 70px; padding: 16px 18px; border: 1px solid var(--au-control-border); border-radius: 12px; color: var(--au-text); background: var(--au-bg); text-decoration: none; }
.package-download:hover { border-color: var(--au-accent-border); background: var(--au-accent-subtle); }
.package-download.recommended { color: var(--au-action-foreground); background: var(--au-action-accent-start); border-color: var(--au-action-accent-start); }
.package-download > span { min-width: 0; }
.package-download strong { display: block; font-size: 16px; font-weight: 600; line-height: 1.4; }
.package-download small { display: block; margin-top: 4px; font-size: 13px; opacity: 0.8; line-height: 1.5; }
.package-arrow { margin-left: auto; flex: 0 0 auto; }
.alternate-formats { display: flex; justify-content: center; gap: 12px; padding-top: 8px; }
.alternate-formats a { display: inline-flex; align-items: center; gap: 4px; padding: 6px 8px; color: var(--au-text-secondary); font-size: 13px; text-decoration: none; }
.alternate-formats a:hover { color: var(--au-accent); }
.platform-help { margin: 18px 0 0; color: var(--au-text-secondary); font-size: 14px; line-height: 1.8; }
.install-guide { padding-left: 36px; border-left: 1px solid var(--au-line); }
.install-steps { display: grid; gap: 16px; margin: 0; padding: 0; list-style: none; }
.install-steps li { display: flex; align-items: flex-start; gap: 12px; }
.install-steps li > span { display: grid; place-items: center; flex: 0 0 22px; height: 22px; border-radius: 7px; color: var(--au-text-secondary); background: var(--au-surface-muted); font-size: 12px; }
.install-steps h3 { margin: 0 0 3px; font-size: 15px; font-weight: 600; }
.install-steps p { margin: 0; color: var(--au-text-secondary); font-size: 14px; line-height: 1.55; }
.first-run { display: flex; align-items: center; justify-content: space-between; gap: 40px; padding: 36px 0; margin: 8px 0 20px; border-bottom: 1px solid var(--au-line); }
.first-run h2, .section-heading h2 { margin: 0; font-size: 22px; font-weight: 650; letter-spacing: -0.025em; }
.first-run p { max-width: 62em; margin: 10px 0 0; color: var(--au-text-secondary); font-size: 14px; line-height: 1.8; }
.first-run > a { display: inline-flex; align-items: center; gap: 6px; flex: 0 0 auto; font-size: 13px; text-decoration: none; }
.first-run > a:hover { color: var(--au-accent); }
.all-files { padding-top: 10px; scroll-margin-top: 90px; }
.section-heading { display: flex; align-items: baseline; gap: 14px; margin-bottom: 22px; }
.section-heading > span { color: var(--au-text-tertiary); font-size: 12px; }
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
@media (max-width: 980px) {
  .platform-panel { grid-template-columns: minmax(0, 1fr); gap: 26px; }
  .install-guide { padding: 24px 0 0; border-left: 0; border-top: 1px solid var(--au-line); }
  .install-steps { grid-template-columns: repeat(3, 1fr); }
}
@media (max-width: 760px) {
  .download-hero { padding: 34px 0 70px; }
  .hero-inner { gap: 12px; }
  .hero-bee { width: 92px; height: 92px; margin-right: 0; }
  .hero-bee img { width: 66px; height: 66px; }
  h1 { font-size: clamp(28px, 8.5vw, 42px); }
  .release-meta { margin-top: 12px; font-size: 12px; gap: 10px; }
  .platform-switch { padding: 0 4px; gap: 0; justify-content: space-evenly; }
  .platform-switch .au-button { height: 52px; padding: 0 4px; gap: 6px; font-size: 14px; }
  .platform-panel { padding: 22px 18px; }
  .platform-panel h2 { font-size: 20px; margin-bottom: 16px; }
  .install-steps { grid-template-columns: 1fr; }
  .first-run { flex-direction: column; align-items: flex-start; gap: 16px; padding: 28px 0; }
  .page-content { padding-bottom: 52px; }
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
@media (max-width: 520px) {
  .release-meta time { display: none; }
  .architecture-options { gap: 8px; }
  .package-download { padding: 12px; gap: 2px; }
  .package-download strong { font-size: 14px; }
  .package-download small { font-size: 11px; }
  .package-arrow { width: 14px; }
}
@media (max-width: 400px) {
  .architecture-options { grid-template-columns: 1fr; }
  .architecture-option { display: flex; align-items: center; gap: 6px; }
  .package-download { flex: 1; padding: 10px 16px; min-height: 62px; }
  .alternate-formats { padding: 0; }
  .alternate-formats a { min-height: 44px; }
  .hero-bee { width: 64px; height: 64px; }
  .hero-bee img { width: 50px; height: 50px; }
  .platform-switch .au-button { font-size: 13px; gap: 4px; }
}
</style>
