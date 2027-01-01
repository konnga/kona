<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { BProvider, BScrollArea, BSearchField } from '@buddy-ui/vue'
import {
  ArrowLeft, ArrowRight, Blocks, Bot, ChartNoAxesColumn, ChevronDown,
  CircleCheck, ChevronRight, GitBranch, List, PanelsTopLeft, Rocket, Settings, Workflow,
} from '@lucide/vue'
import { CONTENT, type Locale } from '../../i18n/content'
import type { DocPage } from '../../lib/docs'
import { useSiteTheme } from '../../lib/site-theme'
import { pageUrl, type SitePage } from '../../utils/url'
import DocsHome from './DocsHome.vue'
import SiteNav from './SiteNav.vue'
import SiteFooter from './SiteFooter.vue'

const props = defineProps<{
  lang: Locale
  page: SitePage
  pages: DocPage[]
  index?: number
  translations?: Record<string, string>
}>()

const { themeMode, resolvedTheme, cycleTheme } = useSiteTheme()
const t = CONTENT[props.lang]
const labels = props.lang === 'zh'
  ? { search: '搜索文档', empty: '未找到相关内容', toc: '本页内容', previous: '上一篇', next: '下一篇', menu: '文档目录' }
  : { search: 'Search docs', empty: 'No results', toc: 'On this page', previous: 'Previous', next: 'Next', menu: 'Documentation' }
const icons = {
  'quick-start': Rocket, 'agent-setup': Bot, workspace: PanelsTopLeft, 'git-workspace': GitBranch,
  'work-overview': Workflow, 'agent-capabilities': Blocks, 'usage-dashboard': ChartNoAxesColumn,
  settings: Settings, readiness: CircleCheck,
}
const current = props.index === undefined ? undefined : props.pages[props.index]
const previous = props.index === undefined ? undefined : props.pages[props.index - 1]
const next = props.index === undefined ? undefined : props.pages[props.index + 1]
const home = pageUrl(props.lang, 'docs')
const menu = ref<HTMLDetailsElement>()
const query = ref('')
const term = computed(() => query.value.trim().toLowerCase())
const results = computed(() => {
  if (!term.value) return props.pages
  const matches = props.pages.map(page => {
    const titleMatch = [page.label, page.title].some(text => text.toLowerCase().includes(term.value))
    const headingMatches = page.sections.filter(s => s.text.toLowerCase().includes(term.value))
    const bodyMatches = page.sections.filter(s => !headingMatches.includes(s) && s.keywords.includes(term.value))
    const sections = [...headingMatches, ...bodyMatches]
    const rank = titleMatch ? 3 : headingMatches.length ? 2 : bodyMatches.length || page.intro.includes(term.value) ? 1 : 0
    return { ...page, sections, rank }
  })
  return matches.filter(page => page.rank > 0).sort((a, b) => b.rank - a.rank)
})
const active = ref(current?.sections[0]?.slug)
const search = ref<InstanceType<typeof BSearchField>>()
let compact: MediaQueryList | undefined

function openFirstResult() {
  const first = results.value[0]
  if (!term.value || !first) return
  closeMenu()
  const section = first.sections[0]
  window.location.href = first.href + (section ? '#' + section.slug : '')
}

function handleKeys(event: KeyboardEvent) {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    if (menu.value) menu.value.open = true
    search.value?.focus()
  } else if (event.key === 'Escape') {
    if (query.value) query.value = ''
    else if (!current && event.target instanceof HTMLInputElement) event.target.blur()
    else closeMenu()
  }
}

function closeMenu() {
  if (compact?.matches && menu.value) menu.value.open = false
}

function syncMenu() {
  if (menu.value && compact) menu.value.open = !compact.matches
}

let headings: HTMLElement[] = []
function trackSection() {
  active.value = (headings.filter(heading => heading.getBoundingClientRect().top < 150).at(-1) ?? headings[0])?.id
}

onMounted(() => {
  window.addEventListener('keydown', handleKeys)
  if (!current) {
    // Quick start used to live at /docs/. Keep its section bookmarks working.
    const { hash } = window.location
    const guide = props.pages.find(page => page.id === 'quick-start')
    if (hash && guide?.sections.some(section => '#' + encodeURIComponent(section.slug) === hash)) {
      window.location.replace(guide.href + window.location.search + hash)
    }
    return
  }
  compact = window.matchMedia('(max-width: 900px)')
  syncMenu()
  headings = Array.from(document.querySelectorAll('.doc-body h2'))
  trackSection()
  window.addEventListener('scroll', trackSection, { passive: true })
  compact.addEventListener('change', syncMenu)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeys)
  window.removeEventListener('scroll', trackSection)
  compact?.removeEventListener('change', syncMenu)
})
</script>

<template>
  <div class="kona-site-shell" :class="{ 'docs-index': !current }" :data-site-theme="resolvedTheme">
    <BProvider :theme="resolvedTheme" layout="auto" material="glass" :locale="lang === 'zh' ? 'zh-CN' : 'en-US'">
      <SiteNav :lang="lang" :nav="t.nav" :theme-mode="themeMode" :page="page" :section-translations="translations" @cycle-theme="cycleTheme" />
      <DocsHome v-if="!current" :lang="lang" :pages="pages" :searching="!!term" :results="results">
        <template #search>
          <BSearchField
            ref="search" v-model="query" hidden-label clearable
            :label="labels.search" :placeholder="lang === 'zh' ? '搜索文档，例如「模型服务」' : 'Search docs, e.g. “Git”'"
            @search="openFirstResult"
          />
        </template>
        <template #icon="{ id }">
          <component :is="icons[id]" :size="21" aria-hidden="true" />
        </template>
      </DocsHome>
      <main v-else class="docs-grid">
        <details ref="menu" class="doc-menu" open>
          <summary>
            <List :size="17" aria-hidden="true" />{{ labels.menu }}
            <ChevronDown :size="16" aria-hidden="true" />
          </summary>
          <BScrollArea class="nav-scroll" :label="labels.menu">
            <BSearchField
              ref="search" v-model="query" hidden-label clearable
              :label="labels.search" :placeholder="labels.search"
              @search="openFirstResult"
            />
            <nav class="topics" :aria-label="labels.menu">
              <div v-for="topic in results" :key="topic.id">
                <a :href="topic.href" :aria-current="topic.id === current.id ? 'page' : undefined" @click="closeMenu">
                  <component :is="icons[topic.id]" :size="16" aria-hidden="true" />
                  {{ topic.label }}
                </a>
                <template v-if="term">
                  <a
                    v-for="section in topic.sections" :key="section.slug" class="match"
                    :href="topic.href + '#' + section.slug" @click="closeMenu"
                  >{{ section.text }}</a>
                </template>
              </div>
              <p v-if="!results.length" role="status">{{ labels.empty }}</p>
            </nav>
          </BScrollArea>
        </details>
        <div class="reading">
          <details class="mobile-toc">
            <summary>{{ labels.toc }}<ChevronDown :size="16" aria-hidden="true" /></summary>
            <nav :aria-label="labels.toc">
              <a v-for="section in current.sections" :key="section.slug" :href="'#' + section.slug">{{ section.text }}</a>
            </nav>
          </details>
          <nav class="doc-path" :aria-label="lang === 'zh' ? '当前位置' : 'Breadcrumb'">
            <a :href="home">{{ t.nav.docs }}</a>
            <ChevronRight :size="13" aria-hidden="true" />
            <span>{{ current.label }}</span>
          </nav>
          <article class="doc-body"><slot /></article>
          <nav class="pager" :aria-label="labels.menu">
            <a v-if="previous" :href="previous.href" rel="prev">
              <ArrowLeft :size="17" aria-hidden="true" />
              <span><small>{{ labels.previous }}</small>{{ previous.label }}</span>
            </a>
            <a v-if="next" :href="next.href" rel="next">
              <span><small>{{ labels.next }}</small>{{ next.label }}</span>
              <ArrowRight :size="17" aria-hidden="true" />
            </a>
          </nav>
        </div>
        <nav class="doc-toc" :aria-label="labels.toc">
          <strong>{{ labels.toc }}</strong>
          <a
            v-for="section in current.sections" :key="section.slug"
            :href="'#' + section.slug" :aria-current="section.slug === active ? 'location' : undefined"
          >{{ section.text }}</a>
        </nav>
      </main>
      <SiteFooter :lang="lang" compact />
    </BProvider>
  </div>
</template>

<style scoped>
.docs-index :deep(.snav-wrap) { max-width: var(--wrap); }
.doc-path { display: flex; align-items: center; gap: 7px; font-size: 13px; color: var(--au-text-secondary); margin-bottom: 12px; }
@media (max-width: 900px) {
  .doc-path { display: none; }
}
.docs-grid {
  display: grid;
  grid-template-columns: 222px minmax(0, 1fr) 192px;
  align-items: start;
  gap: clamp(32px, 4.5vw, 68px);
  max-width: 1320px;
  margin: auto;
  padding: 36px var(--gutter) 90px;
}
.doc-menu, .doc-toc { position: sticky; top: 100px; min-width: 0; }
.nav-scroll { height: min(540px, calc(100dvh - 125px)); }
.doc-menu :deep(.au-scroll-area-viewport) { padding: 2px 6px 4px 2px; }
.topics { display: grid; gap: 3px; padding-top: 20px; }
nav a { color: var(--au-text-secondary); text-decoration: none; }
.topics a {
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 10px 12px;
  font-size: 14px;
  font-weight: 500;
  border-radius: 9px;
}
.topics svg { flex: none; }
.topics a:hover { background: var(--au-control-hover); color: var(--au-text); }
.topics a[aria-current] { background: var(--au-accent-subtle); color: var(--au-accent); font-weight: 620; }
.topics .match { font-size: 13px; padding: 6px 8px 6px 40px; }
.topics p { color: var(--au-text-secondary); font-size: 14px; text-align: center; }
summary, .mobile-toc { display: none; }
.doc-toc { display: grid; font-size: 13px; padding-top: 6px; }
.doc-toc strong { font-weight: 620; margin-bottom: 12px; }
.doc-toc a { padding: 6px 0 6px 14px; border-left: 1px solid var(--au-line); }
.doc-toc a[aria-current] { border-color: var(--au-accent); color: var(--au-accent); }
nav a:hover { color: var(--au-accent); }
.reading { min-width: 0; }
.doc-body { font-size: 16px; line-height: 1.85; color: var(--au-text-secondary); overflow-wrap: anywhere; }
.doc-body :deep(h1), .doc-body :deep(h2), .doc-body :deep(h3) {
  font-weight: 680;
  letter-spacing: -.028em;
  line-height: 1.3;
  color: var(--au-text);
  scroll-margin-top: 95px;
}
.doc-body :deep(h1) { font-size: clamp(32px, 3.4vw, 44px); margin: 0 0 18px; }
.doc-body :deep(h1 + p) { font-size: 17px; line-height: 1.8; }
.doc-body :deep(h2) { font-size: 24px; margin: 42px 0 16px; }
.doc-body :deep(p) { margin: 12px 0; }
.doc-body :deep(figure) { margin: 28px 0 36px; }
.doc-body :deep(img) { width: 100%; height: auto; border: 1px solid var(--au-line); border-radius: 13px; box-shadow: var(--shadow); }
.doc-body :deep(a) { color: var(--au-accent); text-decoration-thickness: 1px; text-underline-offset: 4px; }
.doc-body :deep(strong) { font-weight: 610; color: var(--au-text); }
.doc-body :deep(ul), .doc-body :deep(ol) { padding-left: 1.35em; margin: 12px 0; }
.doc-body :deep(li + li) { margin-top: 10px; }
.doc-body :deep(li::marker) { color: var(--au-accent); }
.doc-body :deep(blockquote) { margin: 18px 0; padding: 4px 20px; background: var(--au-accent-subtle); border-left: 3px solid var(--au-accent); }
.doc-body :deep(code) { font-size: .88em; padding: .13em .3em; border-radius: 4px; color: var(--au-text); background: var(--au-surface-code); }
.doc-body :deep(pre) { white-space: pre-wrap; padding: 18px; border-radius: 10px; background: var(--au-surface-code); line-height: 1.7; }
.doc-body :deep(pre code) { padding: 0; }
.doc-body :deep(table) { width: 100%; margin: 18px 0 24px; border-spacing: 0; font-size: 14px; line-height: 1.65; text-align: left; }
.doc-body :deep(th), .doc-body :deep(td) { padding: 12px; vertical-align: top; border-bottom: 1px solid var(--au-line); }
.doc-body :deep(th) { color: var(--au-text); font-weight: 600; background: var(--au-surface-muted); }
.doc-body :deep(td:first-child) { width: 24%; font-weight: 540; color: var(--au-text); }
.pager { margin-top: 54px; padding-top: 24px; border-top: 1px solid var(--au-line); display: flex; gap: 20px; }
.pager a { display: flex; align-items: center; gap: 10px; font-size: 15px; font-weight: 550; }
.pager a[rel="next"] { text-align: right; margin-left: auto; }
.pager small { display: block; color: var(--au-text-secondary); font-size: 12px; margin-bottom: 4px; font-weight: 400; }

@media (max-width: 1120px) {
  .docs-grid { grid-template-columns: 216px minmax(0, 1fr); max-width: 1024px; }
  .doc-toc { display: none; }
  .mobile-toc { display: block; margin-bottom: 20px; }
  summary { list-style: none; cursor: pointer; align-items: center; gap: 9px; font-size: 14px; color: var(--au-text-secondary); }
  summary::-webkit-details-marker { display: none; }
  details[open] > summary svg:last-child { transform: rotate(180deg); }
  .mobile-toc summary { display: flex; }
  .mobile-toc a { display: block; padding: 7px 0; font-size: 14px; }
}
@media (max-width: 900px) {
  .docs-grid { display: block; max-width: 770px; padding-top: 0; padding-bottom: 56px; }
  .doc-menu { top: 59px; background: var(--au-bg); z-index: 2; border-bottom: 1px solid var(--au-line); }
  .doc-menu summary { display: flex; height: 48px; }
  .doc-menu summary svg:last-child { margin-left: auto; }
  .nav-scroll {
    position: absolute;
    inset: 100% 0 auto;
    height: min(490px, calc(100dvh - 145px));
    background: var(--au-bg);
    box-shadow: 0 18px 22px -20px rgb(0 0 0 / .32);
    border-bottom: 1px solid var(--au-line);
  }
  .mobile-toc { margin: 22px 0; }
  .doc-body :deep(h2) { scroll-margin-top: 125px; }
}
@media (max-width: 600px) {
  .doc-body, .doc-body :deep(h1 + p) { font-size: 15px; }
  .doc-body :deep(h2) { font-size: 21px; margin-top: 34px; }
  .doc-body :deep(table) { font-size: 13px; }
  .doc-body :deep(th), .doc-body :deep(td) { padding: 9px 5px; }
  .doc-body :deep(td:first-child) { width: 32%; }
  .doc-body :deep(.wide-table thead) { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .doc-body :deep(.wide-table tbody) { display: block; }
  .doc-body :deep(.wide-table tr) { display: grid; gap: 6px; padding: 14px 0; border-bottom: 1px solid var(--au-line); }
  .doc-body :deep(.wide-table td) { width: auto; padding: 0; border: 0; font-size: 14px; }
  .doc-body :deep(.wide-table td:first-child) { font-size: 16px; font-weight: 620; }
  .doc-body :deep(.wide-table td:nth-child(2)) { color: var(--au-accent); }
}
</style>
