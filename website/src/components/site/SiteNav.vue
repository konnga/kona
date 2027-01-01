<script setup lang="ts">
import { computed } from 'vue'
import { BButton, BMenu } from '@buddy-ui/vue'
import type { MenuEntry } from '@buddy-ui/vue'
import { BookOpen, Globe, History, Monitor, Moon, Search, Sun } from '@lucide/vue'
import { GITHUB_REPO_URL, type Locale, type SiteContent } from '../../i18n/content'
import { pageUrl, withBase, type SitePage } from '../../utils/url'
import BrandSvg from '../buddy/BrandSvg.vue'
import type { ThemePreference } from '../../lib/site-theme'

export type { ThemePreference } from '../../lib/site-theme'

const props = defineProps<{
  lang: Locale
  nav: SiteContent['nav']
  themeMode: ThemePreference
  page?: SitePage
  sectionTranslations?: Record<string, string>
}>()

const emit = defineEmits<{
  cycleTheme: []
  openPalette: []
}>()

const langMenuItems = computed<MenuEntry[]>(() => [
  { id: 'zh', label: props.lang === 'zh' ? '简体中文 ✓' : '简体中文' },
  { id: 'en', label: props.lang === 'en' ? 'English ✓' : 'English' },
])

const themeTitle = computed(() => props.nav.themeTitles[props.themeMode])

function handleLangSelect(id: string) {
  if ((id === 'zh' || id === 'en') && id !== props.lang) {
    const hash = props.sectionTranslations?.[window.location.hash.slice(1)]
    const fragment = props.sectionTranslations ? (hash ? '#' + hash : '') : window.location.hash
    window.location.href = pageUrl(id, props.page) + window.location.search + fragment
  }
}

const downloadHref = computed(() => props.page === 'download' ? '#packages' : pageUrl(props.lang, 'download'))
</script>

<template>
  <header class="snav">
    <div class="snav-wrap">
      <a class="snav-brand" aria-label="Kona" :href="pageUrl(lang)">
        <img :src="withBase('kona-logo.png')" alt="" width="34" height="34" />
        <span>Kona</span>
      </a>

      <nav class="snav-actions" :aria-label="nav.navigationLabel">
        <a
          class="snav-link"
          :href="pageUrl(lang, 'changelog')"
          :aria-current="page === 'changelog' ? 'page' : undefined"
          :title="nav.changelog"
        >
          <History :size="17" aria-hidden="true" />
          <span>{{ nav.changelog }}</span>
        </a>
        <a
          class="snav-link"
          :title="nav.docs"
          :href="pageUrl(lang, 'docs')"
          :aria-current="page === 'docs' || page?.startsWith('docs/') ? 'page' : undefined"
        >
          <BookOpen :size="15" aria-hidden="true" />
          <span>{{ nav.docs }}</span>
        </a>

        <BButton
          v-if="!page || page === 'home'"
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
            variant="ghost"
            size="sm"
            icon-only
            class="snav-icon-btn"
            :aria-label="nav.languageLabel"
            :title="nav.languageLabel"
          >
            <Globe :size="17" aria-hidden="true" />
          </BButton>
        </BMenu>

        <a
          class="snav-icon-btn"
          :href="GITHUB_REPO_URL"
          target="_blank"
          rel="noopener noreferrer"
          :aria-label="nav.github"
          :title="nav.github"
        >
          <BrandSvg brand="github" :size="17" />
        </a>

        <BButton
          variant="ghost"
          size="sm"
          icon-only
          class="snav-icon-btn"
          :aria-label="themeTitle"
          :title="themeTitle"
          @click="emit('cycleTheme')"
        >
          <Monitor v-if="themeMode === 'system'" :size="17" aria-hidden="true" />
          <Sun v-else-if="themeMode === 'light'" :size="17" aria-hidden="true" />
          <Moon v-else :size="17" aria-hidden="true" />
        </BButton>

        <a class="snav-dl" :href="downloadHref">{{ nav.download }}</a>
      </nav>
    </div>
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
  border-bottom: 1px solid var(--line);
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

.snav-actions {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-left: auto;
  flex: none;
}

.snav-link {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 34px;
  min-width: 34px;
  padding: 0 10px;
  border-radius: 8px;
  color: var(--ink2);
  font-size: 13.5px;
  font-weight: 500;
  text-decoration: none;
}

.snav-link:hover {
  color: var(--ink);
  background: var(--au-control-hover);
}

.snav-link svg { display: none; }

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
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 34px;
  min-width: 34px;
  width: 34px;
  height: 34px;
  padding: 0;
  border-radius: 8px;
  text-decoration: none;
}

.snav-actions .snav-icon-btn,
.snav-actions .snav-icon-btn:hover:not(:disabled),
.snav-actions .snav-icon-btn:active:not(:disabled) {
  background: transparent;
  border: 0;
  box-shadow: none;
  color: var(--au-text);
}

.snav-actions .snav-icon-btn:hover:not(:disabled),
.snav-link[aria-current='page'] { color: var(--au-accent); }

.snav-icon-btn:focus-visible {
  outline: 2px solid var(--au-focus);
  outline-offset: 1px;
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

@media (max-width: 680px) {
  .snav-wrap { gap: 10px; }
  .snav-link svg { display: block; }
  .snav-link span { position: absolute; width: 1px; height: 1px; clip-path: inset(50%); overflow: hidden; }
  .snav-link { padding: 0; }
  .hide-sm { display: none; }
}

@media (max-width: 440px) {
  .snav-actions { gap: 4px; }
  .snav-link, .snav-icon-btn { min-width: 32px; width: 32px; }
  .snav-dl { padding: 0 8px; font-size: 12px; }
}

@media (max-width: 380px) {
  .snav-brand span { display: none; }
}

@media (max-width: 360px) {
  .snav-wrap { gap: 6px; }
  .snav-link, .snav-icon-btn { min-width: 30px; width: 30px; }
}
</style>
