<script setup lang="ts">
import { h, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { BProvider } from '@buddy-ui/vue'
import { ArrowUpRight } from '@lucide/vue'
import { CONTENT, GITHUB_RELEASES_URL, type Locale } from '../../i18n/content'
import { localizedReleases, refreshChangelog } from '../../lib/changelog'
import { useSiteTheme } from '../../lib/site-theme'
import SiteFooter from './SiteFooter.vue'
import SiteNav from './SiteNav.vue'

const props = defineProps<{ lang: Locale }>()
const t = CONTENT[props.lang]
const { themeMode, resolvedTheme, cycleTheme } = useSiteTheme()
const releases = shallowRef(localizedReleases(props.lang))
const selectedVersion = ref('')
const dates = new Intl.DateTimeFormat(t.langAttr, { dateStyle: 'long', timeZone: 'UTC' })
const controller = new AbortController()

function syncVersion() {
  selectedVersion.value = window.location.hash.slice(1)
}

function NoteText({ text }: { text: string }) {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).map((part, i) => {
    if (i % 2 === 0) return part
    return part.startsWith('`') ? h('code', part.slice(1, -1)) : h('strong', part.slice(2, -2))
  })
}

onMounted(async () => {
  syncVersion()
  window.addEventListener('hashchange', syncVersion)
  const timeout = setTimeout(() => controller.abort(), 6000)
  try {
    const updated = await refreshChangelog(props.lang, controller.signal)
    if (!updated) return
    const version = selectedVersion.value
    const missingTarget = version && !document.getElementById(version)
    releases.value = updated
    if (missingTarget) {
      await nextTick()
      if (selectedVersion.value === version) document.getElementById(version)?.scrollIntoView({ behavior: 'instant' })
    }
  } catch {
    // The pre-rendered history stays available offline and when GitHub rate-limits requests.
  } finally {
    clearTimeout(timeout)
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('hashchange', syncVersion)
  controller.abort()
})
</script>

<template>
  <div class="kona-site-shell" :data-site-theme="resolvedTheme">
    <BProvider :theme="resolvedTheme" layout="auto" material="glass" :locale="lang === 'zh' ? 'zh-CN' : 'en-US'">
      <SiteNav :lang="lang" :nav="t.nav" :theme-mode="themeMode" page="changelog" @cycle-theme="cycleTheme" />
      <main>
        <header class="log-heading">
          <h1>{{ t.nav.changelog }}</h1>
          <svg viewBox="0 0 204 54" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
            <path d="M0 38H191M25 38C48 38 42 12 66 12H124C147 12 141 38 164 38" />
            <g fill="var(--au-bg)">
              <circle cx="25" cy="38" r="4" /><circle cx="67" cy="12" r="4" /><circle cx="124" cy="12" r="4" />
              <circle cx="98" cy="38" r="4" /><circle cx="164" cy="38" r="4" />
            </g>
            <circle cx="191" cy="38" r="7" fill="var(--atelier-accent)" stroke="var(--au-accent)" />
          </svg>
        </header>
        <article v-for="release in releases" :id="release.version" :key="release.version" :class="{ 'is-target': selectedVersion === release.version }">
          <header class="version">
            <h2><a :href="'#' + release.version">{{ release.version }}</a></h2>
            <time :datetime="release.publishedAt">{{ dates.format(new Date(release.publishedAt)) }}</time>
            <a class="source" :href="GITHUB_RELEASES_URL + '/tag/' + release.version" target="_blank" rel="noopener noreferrer">
              GitHub <ArrowUpRight :size="14" aria-hidden="true" />
            </a>
          </header>
          <div class="notes">
            <section v-for="section in release.sections" :key="section.title">
              <h3>{{ section.title }}</h3>
              <ul>
                <li v-for="note in section.notes" :key="note.text">
                  <NoteText :text="note.text" />
                  <ul v-if="note.children.length">
                    <li v-for="child in note.children" :key="child"><NoteText :text="child" /></li>
                  </ul>
                </li>
              </ul>
            </section>
          </div>
        </article>
      </main>
      <SiteFooter :lang="lang" compact />
    </BProvider>
  </div>
</template>

<style scoped>
main {
  max-width: 1024px;
  margin: 0 auto;
  padding: 0 var(--gutter) 72px;
}

h1, h2, h3, ul { margin: 0; }
a { text-decoration: none; }
a:hover { color: var(--au-accent); }

.log-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: clamp(54px, 7vw, 96px) 0 48px;
}

h1 { font-size: clamp(38px, 5vw, 60px); line-height: 1.15; letter-spacing: -.046em; }
.log-heading svg { width: min(24%, 204px); color: var(--au-text-tertiary); }

article {
  display: grid;
  grid-template-columns: 24% minmax(0, 1fr);
  gap: 32px;
  padding: 48px 0 56px;
  border-top: 1px solid var(--au-line);
  scroll-margin-top: 64px;
}

.version {
  position: sticky;
  top: 96px;
  align-self: start;
  display: grid;
  justify-items: start;
  gap: 10px;
}

h2 { font-size: 30px; line-height: 1.04; letter-spacing: -.04em; }
article:first-of-type h2, article:target h2, article.is-target h2 { color: var(--au-accent); }
time, .source { font-size: 14px; color: var(--au-text-secondary); }
.source { display: inline-flex; align-items: center; gap: 4px; font-weight: 520; }
.notes { overflow-wrap: anywhere; }
section + section { margin-top: 30px; }
h3 { font-size: 19px; font-weight: 650; line-height: 1.5; }
ul { margin-top: 10px; padding-left: 1.15em; font-size: 16px; line-height: 1.8; color: var(--au-text-secondary); }
li + li { margin-top: 6px; }
li::marker { color: var(--au-accent); font-size: 0.8em; }
li :deep(strong) { color: var(--au-text); font-weight: 600; }
li :deep(code) { background: var(--au-surface-code); border-radius: 4px; padding: 2px 4px; font-size: .89em; }

@media (max-width: 720px) {
  main { padding-bottom: 32px; }
  .log-heading { padding: 42px 0 30px; }
  article { grid-template-columns: minmax(0, 1fr); padding: 30px 0 40px; gap: 24px; }
  .version { position: static; display: flex; flex-wrap: wrap; align-items: center; }
  h2 { font-size: 24px; }
  time, .source { font-size: 12px; }
  .source { margin-left: auto; }
  section + section { margin-top: 22px; }
  h3 { font-size: 17px; }
  ul { font-size: 15px; }
}
</style>
