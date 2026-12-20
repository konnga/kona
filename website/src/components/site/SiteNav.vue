<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { BButton, BMenu } from '@buddy-ui/vue'
import type { MenuEntry } from '@buddy-ui/vue'
import { Globe, Menu, Monitor, Moon, Search, Sun, X } from '@lucide/vue'
import { GITHUB_REPO_URL, type Locale, type SiteContent } from '../../i18n/content'
import BrandSvg from '../buddy/BrandSvg.vue'

export type ThemePreference = 'system' | 'light' | 'dark'

const props = defineProps<{
  lang: Locale
  nav: SiteContent['nav']
  themeMode: ThemePreference
}>()

const emit = defineEmits<{
  cycleTheme: []
  openPalette: []
}>()

const scrolled = ref(false)
const menuOpen = ref(false)

const langMenuItems = computed<MenuEntry[]>(() => [
  { id: 'zh', label: props.lang === 'zh' ? '简体中文 ✓' : '简体中文' },
  { id: 'en', label: props.lang === 'en' ? 'English ✓' : 'English' },
])

const themeTitle = computed(() => props.nav.themeTitles[props.themeMode])

function handleLangSelect(id: string) {
  const hash = typeof window !== 'undefined' ? window.location.hash : ''
  if (id === 'zh' && props.lang !== 'zh') {
    window.location.href = `/${hash}`
  } else if (id === 'en' && props.lang !== 'en') {
    window.location.href = `/en/${hash}`
  }
}

function goDownload() {
  menuOpen.value = false
  const el = document.getElementById('download')
  if (el) el.scrollIntoView({ behavior: 'smooth' })
  else window.location.href = '#download'
}

function openGithub() {
  window.open(GITHUB_REPO_URL, '_blank', 'noopener,noreferrer')
}

function closeMenu() {
  menuOpen.value = false
}

function onScroll() {
  scrolled.value = window.scrollY > 8
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && menuOpen.value) {
    menuOpen.value = false
  }
}

onMounted(() => {
  onScroll()
  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('scroll', onScroll)
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <header class="snav" :class="{ scrolled, open: menuOpen }">
    <div class="snav-wrap">
      <a class="snav-brand" :href="lang === 'zh' ? '/' : '/en/'">
        <img src="/kona-logo.png" alt="" width="34" height="34" />
        <span>Kona</span>
      </a>

      <nav class="snav-links" aria-label="Primary">
        <a href="#workbench" @click="closeMenu">{{ nav.workbench }}</a>
        <a href="#agents" @click="closeMenu">{{ nav.agents }}</a>
        <a href="#hive" @click="closeMenu">{{ nav.hive }}</a>
        <a href="#workflow" @click="closeMenu">{{ nav.workflow }}</a>
        <a href="#faq" @click="closeMenu">{{ nav.faq }}</a>
        <a
          class="hide-md"
          :href="`${GITHUB_REPO_URL}#三分钟上手`"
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

        <BButton variant="primary" size="sm" class="snav-dl" @click="goDownload">
          {{ nav.download }}
        </BButton>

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
  </header>
</template>

<style scoped>
.snav {
  position: sticky;
  top: 0;
  z-index: 40;
  backdrop-filter: saturate(1.4) blur(16px);
  -webkit-backdrop-filter: saturate(1.4) blur(16px);
  background: color-mix(in srgb, var(--bg) 82%, transparent);
  border-bottom: 1px solid transparent;
  transition: border-color 200ms ease;
}

.snav.scrolled,
.snav.open {
  border-bottom-color: var(--line);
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
  text-decoration: none;
  white-space: nowrap;
  transition: color 140ms ease;
}

.snav-links a:hover {
  color: var(--ink);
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
  min-height: 34px;
  height: 34px;
  padding: 0 14px;
  border-radius: 8px;
  font-size: 13.5px;
  font-weight: 580;
}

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
  .snav-dl { display: none; }
}
</style>
