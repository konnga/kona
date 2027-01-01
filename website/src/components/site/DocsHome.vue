<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { ArrowRight, ArrowUpRight, CornerDownLeft } from '@lucide/vue'
import { docLinks } from '../../i18n/docs'
import type { Locale } from '../../i18n/content'
import type { DocPage } from '../../lib/docs'
import { withBase } from '../../utils/url'

const props = defineProps<{
  lang: Locale
  pages: DocPage[]
  results: DocPage[]
  searching: boolean
}>()
defineSlots<{
  search(): unknown
  icon(props: { id: DocPage['id'] }): unknown
}>()

const shortcut = ref('Ctrl K')
onMounted(() => {
  if (/Mac|iPhone|iPad/.test(navigator.platform)) shortcut.value = '⌘ K'
})

const indexPanel = ref<HTMLElement>()
// A search started midway through the index should show the first match.
watch(() => props.searching, searching => {
  const panel = indexPanel.value
  if (searching && panel && panel.getBoundingClientRect().top < 72) panel.scrollIntoView({ behavior: 'instant' })
})

const zh = props.lang === 'zh'
const directory = docLinks(props.lang, props.pages)
const topic = (id: DocPage['id']) => directory.find(page => page.id === id)!
const start = topic('quick-start')
const topics = directory.filter(page => page.id !== start.id)
const shortcuts = [
  { label: zh ? '模型服务' : 'Providers', href: topic('agent-setup').links[1].href },
  { label: zh ? '终端' : 'Terminal', href: topic('workspace').links[3].href },
  { label: zh ? '快捷键' : 'Shortcuts', href: topic('settings').links[1].href },
  { label: zh ? '用量统计' : 'Usage', href: topic('usage-dashboard').links[0].href },
]
</script>

<template>
  <main class="docs-home">
    <header class="book">
      <div class="cover">
        <div class="scene for-light" :style="{ backgroundImage: 'url(' + withBase('art/docs/day.webp') + ')' }" />
        <div class="scene for-dark" :style="{ backgroundImage: 'url(' + withBase('art/docs/night.webp') + ')' }" />
        <h1>Kona <span>{{ zh ? '使用手册' : 'Field Guide' }}</span></h1>
        <nav class="onboarding" :aria-label="start.label">
          <a class="start" :href="start.href">{{ start.label }} <ArrowRight :size="16" aria-hidden="true" /></a>
          <ol class="steps">
            <li v-for="(link, index) in start.links" :key="link.href">
              <a :href="link.href"><span aria-hidden="true">0{{ index + 1 }}</span>{{ link.label }}</a>
            </li>
          </ol>
        </nav>
      </div>
    </header>

    <div ref="indexPanel" class="index">
      <div class="finder">
        <div class="search">
          <slot name="search" />
          <kbd v-if="!searching" aria-hidden="true">{{ shortcut }}</kbd>
        </div>
        <nav v-if="!searching" class="shortcuts" :aria-label="zh ? '常用主题' : 'Popular topics'">
          <a v-for="link in shortcuts" :key="link.href" :href="link.href">{{ link.label }}<ArrowUpRight :size="12" aria-hidden="true" /></a>
        </nav>
      </div>
      <nav v-if="!searching" class="directory" :aria-label="zh ? '文档目录' : 'Documentation'">
        <section v-for="page in topics" :key="page.id">
          <h2>
            <a class="category" :href="page.href">
              <img :src="withBase('art/docs/' + page.id + '.webp')" alt="" width="50" height="50" />
              {{ page.label }}
              <ArrowRight :size="15" aria-hidden="true" />
            </a>
          </h2>
          <ul>
            <li v-for="link in page.links" :key="link.href">
              <a :href="link.href">{{ link.label }}</a>
            </li>
          </ul>
        </section>
      </nav>
      <nav v-else class="matches" :aria-label="zh ? '搜索结果' : 'Search results'">
        <p v-if="!results.length" role="status">{{ zh ? '未找到相关内容' : 'No results' }}</p>
        <div v-for="(page, index) in results" :key="page.id">
          <a class="result-title" :href="page.href">
            <slot name="icon" :id="page.id" />
            <strong>{{ page.label }}</strong>
            <CornerDownLeft v-if="!index && !page.sections.length" :size="15" aria-hidden="true" />
          </a>
          <a v-for="(section, i) in page.sections" :key="section.slug" class="result-section" :href="page.href + '#' + section.slug">
            {{ section.text }}
            <CornerDownLeft v-if="!index && !i" :size="15" aria-hidden="true" />
          </a>
        </div>
      </nav>
    </div>
  </main>
</template>

<style scoped>
.docs-home {
  display: grid;
  grid-template-columns: 35% minmax(0, 1fr);
  align-items: start;
  gap: clamp(44px, 6vw, 88px);
  max-width: var(--wrap);
  margin: 0 auto;
  padding: clamp(42px, 5vw, 72px) var(--gutter) 96px;
}
a { color: inherit; text-decoration: none; }
a:hover, a:focus-visible { color: var(--au-accent); }
.book {
  --cloth: #204b48;
  --paper: var(--au-bg);
  --page-edge: color-mix(in srgb, var(--au-text-secondary) 38%, var(--au-bg));
  --print: color-mix(in srgb, var(--au-text) 76%, #119485);
  --stamp: var(--au-accent);
  position: sticky;
  top: 106px;
  isolation: isolate;
  padding-bottom: 9px;
  border-radius: 7px 18px 18px 8px;
  background: var(--cloth);
  box-shadow: 0 26px 44px -22px rgb(54 39 15 / .28), 0 6px 10px -6px rgb(33 26 13 / .28);
}
[data-site-theme="dark"] .book {
  --cloth: #235653;
  --print: #f8edd3;
  box-shadow: 0 22px 40px -16px rgb(0 0 0 / .8);
}
.book, .book * { transition-property: none; }
.book::before {
  content: '';
  position: absolute;
  z-index: -1;
  inset: 12px 3px 3px 8px;
  border-radius: 7px 18px 16px 7px;
  background: repeating-linear-gradient(var(--page-edge) 0 1px, var(--paper) 1px 2px);
}
.book::after {
  content: '';
  position: absolute;
  top: -2px;
  right: 12%;
  width: 27px;
  height: 58px;
  background: linear-gradient(90deg,#c66617,#e38d2b 14%,#e38d2b 86%,#c66617);
  clip-path: polygon(0 0,100% 0,100% 100%,50% 78%,0 100%);
}
.cover {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  min-height: clamp(512px, 43vw, 590px);
  padding: 44px 24px 168px clamp(42px, 4.5vw, 64px);
  background: var(--paper);
  color: var(--print);
  border-radius: 7px 16px 16px 7px;
  box-shadow: inset 0 0 0 1px rgb(111 97 72 / .24), 0 2px 5px rgb(30 24 12 / .2);
}
.cover::before {
  content: '';
  position: absolute;
  inset: 0 auto 0 0;
  width: 8%;
  background: linear-gradient(90deg, rgb(0 0 0 / .32), transparent 16%, rgb(255 255 255 / .1) 25%, transparent 60%, rgb(0 0 0 / .28) 89%, transparent), var(--cloth);
  border-right: 1px solid rgb(0 0 0 / .15);
  box-shadow: 2px 0 3px rgb(0 0 0 / .08);
}
.cover::after {
  content: '';
  position: absolute;
  pointer-events: none;
  inset: 0;
  border: 1px solid var(--au-line);
  border-radius: inherit;
}
.scene {
  position: absolute;
  z-index: -1;
  inset: auto 0 0;
  height: 48%;
  background-position: right bottom;
  background-size: auto 100%;
  background-repeat: no-repeat;
  mask-image: linear-gradient(transparent,black 42%);
}
.scene.for-dark { height: 43%; }
h1 {
  font-size: clamp(64px, 6.5vw, 92px);
  margin: 0;
  font-weight: 760;
  letter-spacing: -.049em;
  line-height: 1;
}
h1 span {
  display: block;
  margin-top: 10px;
  font-size: clamp(23px, 2vw, 29px);
  letter-spacing: .13em;
  font-weight: 640;
}
:lang(en) h1 span { letter-spacing: -.025em; }
.onboarding { margin-top: 40px; width: fit-content; }
.start {
  display: flex;
  width: fit-content;
  align-items: center;
  gap: 12px;
  font-size: 18px;
  font-weight: 650;
}
.start svg { color: var(--stamp); }
.steps { margin: 11px 0 0; padding: 0; list-style: none; }
.steps a { display: flex; align-items: baseline; gap: 14px; padding: 6px 0; font-size: 15px; font-weight: 500; }
.steps span { font: 500 12px var(--au-font-mono); color: var(--stamp); }
.index { min-width: 0; scroll-margin-top: 72px; }
.finder { position: sticky; top: 58px; z-index: 2; padding: 12px 0 0; margin-top: -12px; background: var(--au-bg); }
.search { position: relative; }
.search :deep(.au-search-frame) {
  height: 48px;
  background: var(--au-surface);
  box-shadow: var(--au-shadow-card);
  padding-inline: 5px;
  border-radius: 12px;
}
.search :deep(.au-search-frame:focus-within) { box-shadow: 0 0 0 3px var(--au-accent-subtle); }
.search :deep(.au-field-input) { font-size: 16px; }
.search :deep(.au-field-input::placeholder) { color: var(--au-text-secondary); opacity: .84; }
kbd {
  position: absolute;
  top: 50%;
  right: 14px;
  transform: translateY(-50%);
  font: 500 12px/21px var(--au-font);
  color: var(--au-text-secondary);
  border: 1px solid var(--au-line);
  border-radius: 5px;
  padding-inline: 6px;
  pointer-events: none;
}
.shortcuts { display: flex; gap: 22px; padding: 14px 0 20px; color: var(--au-text-secondary); }
.shortcuts a { display: inline-flex; align-items: center; gap: 4px; font-size: 13px; }
.shortcuts svg { color: var(--au-text-tertiary); }
.directory section {
  position: relative;
  padding: 17px 0 17px 70px;
  border-top: 1px solid var(--au-line);
}
h2 { margin: 0; font-size: 18px; font-weight: 630; }
.category { display: flex; align-items: center; gap: 10px; }
.category img { position: absolute; left: 0; top: 19px; object-fit: contain; }
.category svg { margin-left: auto; color: var(--au-text-tertiary); }
.category:hover svg { color: currentColor; }
ul {
  display: flex;
  flex-wrap: wrap;
  column-gap: 17px;
  margin: 5px 0 0;
  padding: 0;
  list-style: none;
  color: var(--au-text-secondary);
}
li a { display: inline-block; padding-block: 3px; font-size: 14px; line-height: 1.5; }
ul a:hover { text-decoration: underline; text-underline-offset: 4px; }
.index a { scroll-margin-top: 180px; }
.matches { padding-bottom: 30px; }
.matches > div { padding: 19px 0; }
.matches > div + div { border-top: 1px solid var(--au-line); }
.result-title, .result-section { display: flex; align-items: center; gap: 12px; }
.result-title { font-size: 16px; }
.result-title :deep(svg:first-child) { color: var(--au-accent); }
.result-section { padding: 6px 0 6px 33px; font-size: 15px; color: var(--au-text-secondary); }
.matches :deep(.lucide-corner-down-left) { color: var(--au-accent); margin-left: auto; }
.matches p { text-align: center; padding: 36px 0; color: var(--au-text-secondary); }
@media (max-height: 740px) and (min-width: 801px) {
  .book { position: relative; top: 0; }
}
@media (max-width: 1024px) {
  .docs-home { gap: 36px; grid-template-columns: 36% minmax(0, 1fr); }
  .cover { padding-left: 44px; }
  .book::after { right: 9%; width: 20px; height: 42px; }
  h1 { font-size: 60px; }
  .directory section { padding-left: 58px; }
  .category img { width: 42px; height: 42px; }
}
@media (max-width: 800px) {
  .docs-home { display: block; max-width: 640px; padding: 24px var(--gutter) 56px; }
  .book { position: relative; top: 0; margin-bottom: 32px; }
  .cover { min-height: 0; padding: 22px 24px 22px 10%; }
  .cover::before { width: 5%; }
  .scene, .scene.for-dark { height: 100%; mask-image: linear-gradient(90deg,transparent 42%, black 94%); }
  .book::after { right: 14%; height: 32px; width: 16px; }
  h1 { font-size: 40px; letter-spacing: -.06em; }
  h1 span, :lang(en) h1 span { display: inline; margin-left: 4px; font-size: 21px; letter-spacing: 0; }
  .onboarding { margin-top: 18px; }
  .start { font-size: 16px; }
  .steps { margin-top: 6px; }
  .steps a { padding: 4px 0; font-size: 14px; }
  .shortcuts { justify-content: space-between; gap: 5px; padding-bottom: 16px; }
  .shortcuts a { font-size: 12px; }
  kbd { display: none; }
  .directory section { padding-block: 15px; }
}
@media (max-width: 440px) {
  .docs-home { padding-top: 18px; }
  .cover { padding: 18px 12px 18px 10%; }
  .directory section { padding-left: 48px; }
  .category img { width: 36px; height: 36px; }
  h2 { font-size: 16px; }
  ul li a { font-size: 13px; padding-block: 5px; }
  ul { column-gap: 14px; }
  .steps a { font-size: 13px; gap: 10px; padding-block: 6px; }
  .scene, .scene.for-dark { height: 86%; }
  :lang(en) .scene { mask-image: linear-gradient(90deg,transparent 57%, rgb(0 0 0 / .18) 72%, black 98%); }
  :lang(en) h1 span { font-size: 18px; }
  .book::after { height: 26px; right: 10%; }
}
</style>
