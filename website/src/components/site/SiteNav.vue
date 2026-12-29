<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { BButton, BMenu } from '@buddy-ui/vue'
import type { MenuEntry } from '@buddy-ui/vue'
import { Globe, Menu, Monitor, Moon, Search, Sun, X } from '@lucide/vue'
import { GITHUB_REPO_URL, type Locale, type SiteContent } from '../../i18n/content'
import { withBase } from '../../utils/url'
import BrandSvg from '../buddy/BrandSvg.vue'
import type { ThemePreference } from '../../lib/site-theme'

export type { ThemePreference } from '../../lib/site-theme'

const props = defineProps<{
  lang: Locale
  nav: SiteContent['nav']
  themeMode: ThemePreference
  page?: 'home' | 'download'
}>()

const emit = defineEmits<{
  cycleTheme: []
  openPalette: []
}>()

const scrolled = ref(false)
const menuOpen = ref(false)
const scrollProgress = ref(0)
const activeSection = ref('workbench')

const SECTION_IDS = ['workbench', 'agents', 'hive', 'workflow', 'faq'] as const

const langMenuItems = computed<MenuEntry[]>(() => [
  { id: 'zh', label: props.lang === 'zh' ? '简体中文 ✓' : '简体中文' },
  { id: 'en', label: props.lang === 'en' ? 'English ✓' : 'English' },
])

const themeTitle = computed(() => props.nav.themeTitles[props.themeMode])

function handleLangSelect(id: string) {
  const suffix = (props.page === 'download' ? window.location.search : '') + window.location.hash
  const pagePath = props.page === 'download' ? 'download/' : ''
  if (id === 'zh' && props.lang !== 'zh') {
    window.location.href = `${withBase(pagePath)}${suffix}`
  } else if (id === 'en' && props.lang !== 'en') {
    window.location.href = `${withBase(`en/${pagePath}`)}${suffix}`
  }
}

const downloadHref = computed(() => props.page === 'download'
  ? '#packages'
  : withBase(props.lang === 'zh' ? 'download/' : 'en/download/'))

function sectionHref(id: string) {
  return props.page === 'download' ? `${withBase(props.lang === 'zh' ? '' : 'en/')}#${id}` : `#${id}`
}

function openGithub() {
  window.open(GITHUB_REPO_URL, '_blank', 'noopener,noreferrer')
}

function closeMenu() {
  menuOpen.value = false
}

let raf = 0
function syncNavScroll() {
  raf = 0
  const y = window.scrollY
  scrolled.value = y > 8
  const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight)
  scrollProgress.value = Math.max(0, Math.min(1, y / maxScroll))

  const probeY = y + window.innerHeight * 0.34
  let current: string = SECTION_IDS[0]
  for (const id of SECTION_IDS) {
    const el = document.getElementById(id)
    if (el && el.offsetTop <= probeY) {
      current = id
    }
  }
  activeSection.value = current
}

function onScroll() {
  if (!raf) raf = requestAnimationFrame(syncNavScroll)
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && menuOpen.value) {
    menuOpen.value = false
  }
}

onMounted(() => {
  syncNavScroll()
  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('resize', onScroll, { passive: true })
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  if (raf) cancelAnimationFrame(raf)
  window.removeEventListener('scroll', onScroll)
  window.removeEventListener('resize', onScroll)
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <header class="snav" :class="{ scrolled, open: menuOpen }">
    <div class="snav-wrap">
      <a class="snav-brand" :href="lang === 'zh' ? withBase('') : withBase('en/')">
        <img :src="withBase('kona-logo.png')" alt="" width="34" height="34" />
        <span>Kona</span>
      </a>

      <nav class="snav-links" aria-label="Primary">
        <a :href="sectionHref('workbench')" :class="{ active: page !== 'download' && activeSection === 'workbench' }" @click="closeMenu">{{ nav.workbench }}</a>
        <a :href="sectionHref('agents')" :class="{ active: page !== 'download' && activeSection === 'agents' }" @click="closeMenu">{{ nav.agents }}</a>
        <a :href="sectionHref('hive')" :class="{ active: page !== 'download' && activeSection === 'hive' }" @click="closeMenu">{{ nav.hive }}</a>
        <a :href="sectionHref('workflow')" :class="{ active: page !== 'download' && activeSection === 'workflow' }" @click="closeMenu">{{ nav.workflow }}</a>
        <a :href="sectionHref('faq')" :class="{ active: page !== 'download' && activeSection === 'faq' }" @click="closeMenu">{{ nav.faq }}</a>
        <a
          class="hide-md"
          :href="lang === 'zh' ? `${GITHUB_REPO_URL}/blob/main/README.zh-CN.md#安装` : `${GITHUB_REPO_URL}#installation`"
          target="_blank"
          rel="noopener noreferrer"
          @click="closeMenu"
        >
          {{ nav.docs }}
        </a>
        <a
          class="only-mobile"
          :href="GITHUB_REPO_URL"
          target="_blank"
          rel="noopener noreferrer"
          @click="closeMenu"
        >
          {{ nav.github }}
        </a>
      </nav>

      <div class="snav-actions">
        <BButton
          v-if="page !== 'download'"
          variant="secondary"
          size="sm"
          class="snav-cmd hide-sm"
          :aria-label="nav.paletteHint"
          :title="`${nav.paletteHint} (⌘K)`"
          @click="emit('openPalette')"
        >
          <Search :size="13" />
          <kbd>⌘K</kbd>
        </BButton>

        <BMenu :items="langMenuItems" align="end" @select="handleLangSelect">
          <BButton
            variant="secondary"
            size="sm"
            icon-only
            class="snav-icon-btn"
            :aria-label="nav.languageLabel"
            :title="nav.languageLabel"
          >
            <Globe :size="15" />
          </BButton>
        </BMenu>

        <BButton
          variant="secondary"
          size="sm"
          icon-only
          class="snav-icon-btn hide-xs"
          :aria-label="nav.github"
          :title="nav.github"
          @click="openGithub"
        >
          <BrandSvg brand="github" :size="15" />
        </BButton>

        <BButton
          variant="secondary"
          size="sm"
          icon-only
          class="snav-icon-btn"
          :aria-label="themeTitle"
          :title="themeTitle"
          @click="emit('cycleTheme')"
        >
          <Monitor v-if="themeMode === 'system'" :size="15" />
          <Sun v-else-if="themeMode === 'light'" :size="15" />
          <Moon v-else :size="15" />
        </BButton>

        <a class="snav-dl" :href="downloadHref" @click="closeMenu">{{ nav.download }}</a>

        <BButton
          variant="secondary"
          size="sm"
          icon-only
          class="snav-icon-btn snav-menu-btn"
          :aria-label="nav.menuLabel"
          :aria-expanded="menuOpen"
          @click="menuOpen = !menuOpen"
        >
          <X v-if="menuOpen" :size="15" />
          <Menu v-else :size="15" />
        </BButton>
      </div>
    </div>
    <span
      class="snav-progress"
      aria-hidden="true"
      :style="{ transform: `scaleX(${scrollProgress.toFixed(4)})` }"
    />
  </header>
</template>

<style scoped>
.snav {
  position: sticky;
  top: 0;
  z-index: 40;
  backdrop-filter: saturate(180%) blur(20px);
  -webkit-backdrop-filter: saturate(180%) blur(20px);
  background: color-mix(in srgb, var(--bg) 78%, transparent);
  border-bottom: 1px solid transparent;
  transition: border-color 200ms ease, background-color 200ms ease;
}

.snav.scrolled,
.snav.open {
  border-bottom-color: var(--line);
}

.snav-progress {
  position: absolute;
  left: 0;
  right: 0;
  bottom: -1px;
  height: 1.5px;
  background: var(--accent);
  transform-origin: left center;
  opacity: 0;
  transition: opacity 220ms ease;
  pointer-events: none;
}

.snav.scrolled .snav-progress {
  opacity: 0.88;
}

.snav-wrap {
  max-width: var(--wrap-stage);
  margin: 0 auto;
  padding: 0 var(--gutter);
  height: 58px;
  display: flex;
  align-items: center;
  gap: 24px;
}

.snav-brand {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-weight: 700;
  font-size: 17px;
  letter-spacing: -0.02em;
  text-decoration: none;
  flex: none;
}

.snav-brand img {
  display: block;
  width: 34px;
  height: 34px;
  object-fit: contain;
}

.snav-links {
  display: flex;
  align-items: center;
  gap: 22px;
  margin-left: auto;
  font-size: 13.5px;
  font-weight: 500;
  color: var(--ink2);
}

.snav-links a {
  position: relative;
  text-decoration: none;
  white-space: nowrap;
  padding: 6px 0;
  transition: color 140ms ease;
}

.snav-links a:hover,
.snav-links a.active {
  color: var(--ink);
}

.snav-links a.active::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: -1px;
  height: 1.5px;
  border-radius: 99px;
  background: var(--accent);
}

.only-mobile {
  display: none;
}

.snav-actions {
  display: flex;
  align-items: center;
  gap: 7px;
  flex: none;
}

.snav-cmd {
  min-height: 34px;
  height: 34px;
  padding: 0 11px;
  border-radius: 8px;
  color: var(--ink2);
  gap: 6px;
}

.snav-cmd kbd {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--ink3);
  letter-spacing: 0.02em;
}

.snav-icon-btn {
  min-height: 34px;
  min-width: 34px;
  width: 34px;
  height: 34px;
  padding: 0;
  border-radius: 8px;
  color: var(--ink2);
}

.snav-icon-btn:hover {
  color: var(--ink);
}

.snav-dl {
  display: inline-flex;
  align-items: center;
  text-decoration: none;
  color: var(--au-action-foreground);
  background: var(--au-action-accent-start);
  height: 34px;
  padding: 0 14px;
  border-radius: 8px;
  font-size: 13.5px;
  font-weight: 580;
}

.snav-dl:hover { background: color-mix(in srgb, var(--au-action-accent-start) 88%, var(--au-accent)); }

.snav-menu-btn {
  display: none;
}

@media (max-width: 960px) {
  .hide-md { display: none; }
}

@media (max-width: 860px) {
  .snav-wrap { gap: 10px; }
  .snav-brand { margin-right: auto; }
  .snav-menu-btn { display: inline-flex; }
  .snav-links {
    display: none;
    position: absolute;
    top: 100%;
    left: 0;
    right: 0;
    margin: 0;
    padding: 4px var(--gutter) 14px;
    flex-direction: column;
    align-items: stretch;
    gap: 0;
    font-size: 15px;
    color: var(--ink);
    background: var(--bg);
    border-bottom: 1px solid var(--line);
    box-shadow: 0 18px 34px -18px rgba(0, 0, 0, 0.28);
  }
  .snav.open .snav-links { display: flex; }
  .snav-links a,
  .only-mobile { display: block; padding: 13px 0; }
  .snav-links a + a { border-top: 1px solid var(--line); }
  .hide-sm { display: none; }
}

@media (max-width: 500px) {
  .hide-xs { display: none; }
}

@media (max-width: 360px) {
  .snav-brand { gap: 5px; }
  .snav-actions { gap: 4px; }
  .snav-dl { padding: 0 8px; font-size: 12px; }
}
</style>
