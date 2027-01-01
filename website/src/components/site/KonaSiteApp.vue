<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  BAccordion,
  BButton,
  BCommandPalette,
  BProvider,
  BSegmentedControl,
} from '@buddy-ui/vue'
import type { AccordionItem, CommandItem } from '@buddy-ui/vue'
import {
  CONTENT,
  GITHUB_REPO_URL,
  type Locale,
  type WorkbenchShotId,
} from '../../i18n/content'
import '../buddy/buddy-theme.css'
import { setupScrollChoreography, setupScrollReveals } from '../../lib/motion'
import { pageUrl, withBase } from '../../utils/url'
import BrandSvg from '../buddy/BrandSvg.vue'
import KonaWorkbenchApp from '../buddy/KonaWorkbenchApp.vue'
import BlueprintCarousel from './BlueprintCarousel.vue'
import SiteFooter from './SiteFooter.vue'
import SiteDownload from './SiteDownload.vue'
import HiveControlRoom from './HiveControlRoom.vue'
import ScrollManifesto from './ScrollManifesto.vue'
import SiteNav from './SiteNav.vue'
import { useSiteTheme } from '../../lib/site-theme'
import StickyWorkflowStage from './StickyWorkflowStage.vue'

const props = defineProps<{
  lang: Locale
}>()

const t = computed(() => CONTENT[props.lang])

const shellRef = ref<HTMLElement | null>(null)
const stageWrapRef = ref<HTMLElement | null>(null)
const stageScale = ref(0.96)
const stageShift = ref(18)

const { themeMode, resolvedTheme, cycleTheme } = useSiteTheme()
const paletteOpen = ref(false)
const faqOpen = ref<string[]>(['account'])

// Runtime matrix filter
const agentFilter = ref<'all' | 'native' | 'provider' | 'acp'>('all')
const agentFilterModel = computed({
  get: () => agentFilter.value,
  set: (v: string) => {
    agentFilter.value = v as 'all' | 'native' | 'provider' | 'acp'
  },
})

const agentFilterOptions = computed(() =>
  t.value.ecosystem.filters.map((f) => ({ value: f.id, label: f.label })),
)

const filteredNativeAgents = computed(() => {
  const list = t.value.ecosystem.items.filter((a) => a.tier === 'native')
  if (agentFilter.value === 'acp') return []
  if (agentFilter.value === 'provider') return list.filter((a) => a.customProvider)
  return list
})

const filteredAcpAgents = computed(() => {
  if (agentFilter.value === 'native' || agentFilter.value === 'provider') return []
  return t.value.ecosystem.items.filter((a) => a.tier === 'acp')
})

const faqItems = computed<AccordionItem[]>(() =>
  t.value.faq.items.map((item) => ({
    value: item.id,
    title: item.q,
    description: item.a,
  })),
)

const commandItems = computed<CommandItem[]>(() => {
  const c = t.value
  return [
    { id: 'sec:workbench', label: c.nav.workbench, group: c.palette.groups.sections },
    { id: 'sec:agents', label: c.nav.agents, group: c.palette.groups.sections },
    { id: 'sec:hive', label: c.nav.hive, group: c.palette.groups.sections },
    { id: 'sec:workflow', label: c.nav.workflow, group: c.palette.groups.sections },
    { id: 'sec:faq', label: c.nav.faq, group: c.palette.groups.sections },
    ...c.workbench.tabs.map((tab) => ({
      id: `wb:${tab.id}`,
      label: tab.label,
      group: c.palette.groups.workbench,
    })),
    { id: 'act:sim-close', label: c.palette.actions.simulateClose, group: c.palette.groups.actions },
    { id: 'act:theme', label: c.palette.actions.cycleTheme, group: c.palette.groups.actions },
    { id: 'act:lang', label: c.palette.actions.switchLang, group: c.palette.groups.actions },
    { id: 'act:docs', label: c.nav.docs, group: c.palette.groups.actions },
    { id: 'act:download', label: c.palette.actions.download, group: c.palette.groups.actions },
    { id: 'act:github', label: c.palette.actions.github, group: c.palette.groups.actions },
  ]
})

function scrollToId(id: string) {
  const el = document.getElementById(id)
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function jumpWorkbench(tab?: WorkbenchShotId) {
  if (tab) {
    document.dispatchEvent(new CustomEvent('kona:select-tab', { detail: { tab } }))
  }
  scrollToId('workbench')
}

function openExternal(url: string) {
  window.open(url, '_blank', 'noopener,noreferrer')
}

function handleCommandSelect(id: string) {
  paletteOpen.value = false
  if (id.startsWith('sec:')) {
    scrollToId(id.slice(4))
    return
  }
  if (id.startsWith('wb:')) {
    jumpWorkbench(id.slice(3) as WorkbenchShotId)
    return
  }
  if (id === 'act:sim-close') {
    scrollToId('hive')
    document.dispatchEvent(new CustomEvent('kona:sim-close-window'))
  } else if (id === 'act:theme') {
    cycleTheme()
  } else if (id === 'act:lang') {
    window.location.href = props.lang === 'zh' ? withBase('en/') : withBase('')
  } else if (id === 'act:docs' || id === 'act:download') {
    window.location.href = pageUrl(props.lang, id === 'act:docs' ? 'docs' : 'download')
  } else if (id === 'act:github') {
    openExternal(GITHUB_REPO_URL)
  }
}

let onKeydown: ((e: KeyboardEvent) => void) | null = null
let onOpenPaletteEvent: (() => void) | null = null
let onScrollTilt: (() => void) | null = null
let cleanupReveals: (() => void) | null = null
let cleanupChoreography: (() => void) | null = null

onMounted(() => {
  onKeydown = (e: KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault()
      paletteOpen.value = !paletteOpen.value
    }
  }
  window.addEventListener('keydown', onKeydown)

  onOpenPaletteEvent = () => {
    paletteOpen.value = true
  }
  document.addEventListener('kona:open-palette', onOpenPaletteEvent)

  if (shellRef.value) {
    cleanupReveals = setupScrollReveals(shellRef.value)
    cleanupChoreography = setupScrollChoreography(shellRef.value)
  }

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduced) {
    stageScale.value = 1
    stageShift.value = 0
  } else {
    onScrollTilt = () => {
      const y = window.scrollY
      // Apple-style scroll-linked stage expansion: smoothly scales 0.96 → 1.0 as user scrolls into the showcase
      const t = Math.max(0, Math.min(1, y / 280))
      const eased = 1 - (1 - t) ** 3
      stageScale.value = 0.96 + eased * 0.04
      stageShift.value = (1 - eased) * 18
    }
    onScrollTilt()
    window.addEventListener('scroll', onScrollTilt, { passive: true })
  }
})

onBeforeUnmount(() => {
  if (onKeydown) window.removeEventListener('keydown', onKeydown)
  if (onOpenPaletteEvent) document.removeEventListener('kona:open-palette', onOpenPaletteEvent)
  if (onScrollTilt) window.removeEventListener('scroll', onScrollTilt)
  cleanupReveals?.()
  cleanupChoreography?.()
})
</script>

<template>
  <div ref="shellRef" class="kona-site-shell" :data-site-theme="resolvedTheme">
    <BProvider
      :theme="resolvedTheme"
      layout="auto"
      material="glass"
      :locale="lang === 'zh' ? 'zh-CN' : 'en-US'"
    >
      <BCommandPalette
        v-model:open="paletteOpen"
        :items="commandItems"
        :title="t.palette.title"
        :placeholder="t.palette.placeholder"
        :empty-label="t.palette.empty"
        :close-label="t.palette.close"
        @select="handleCommandSelect"
      />

      <SiteNav
        :lang="lang"
        :nav="t.nav"
        :theme-mode="themeMode"
        @cycle-theme="cycleTheme"
        @open-palette="paletteOpen = true"
      />

      <main>
        <!-- ================================================================
             ACT 1: CENTERED EDITORIAL HERO + LIVE MACOS WORKBENCH STAGE
             ================================================================ -->
        <section class="hero-band">
          <div class="hero-landscape" aria-hidden="true">
            <img :src="withBase('art/mountain-valley.webp')" alt="" width="1536" height="1024" fetchpriority="low" decoding="async" />
          </div>

          <div class="wrap-stage">
            <header class="hero-copy">
              <h1>
                {{ t.hero.titleLine1 }} {{ t.hero.titleLine2Before }}<span>{{ t.hero.titleLine2Accent }}</span>{{ t.hero.titleLine2After }}
              </h1>

              <p class="hero-sub">{{ t.hero.subtitle }}</p>

              <div class="hero-actions">
                <SiteDownload :lang="lang" />

                <BButton
                  variant="secondary"
                  size="md"
                  class="hero-btn"
                  @click="openExternal(GITHUB_REPO_URL)"
                >
                  <BrandSvg brand="github" :size="15" />
                  <span>{{ t.hero.secondaryCta }}</span>
                </BButton>
              </div>
            </header>

            <!-- Auto-Playing Desktop Workbench Showcase (Apple Highlights Style) -->
            <div
              id="workbench"
              ref="stageWrapRef"
              class="hero-stage"
            >
              <KonaWorkbenchApp
                :lang="lang"
                :tabs="t.workbench.tabs"
                :embedded="true"
                :frame-scale="stageScale"
                :frame-shift="stageShift"
              />
            </div>
          </div>
        </section>

        <!-- ================================================================
             ACT 2: FILTERABLE LOCAL RUNTIME MATRIX (Buddy UI Segmented)
             ================================================================ -->
        <section id="agents" class="sec-pad">
          <div class="wrap" data-reveal>
            <div class="eco-head">
              <h2>{{ t.ecosystem.title }}</h2>
              <BSegmentedControl
                v-model="agentFilterModel"
                :options="agentFilterOptions"
                :label="t.ecosystem.title"
                class="site-seg"
              />
            </div>

            <div v-if="filteredNativeAgents.length" class="native-grid">
              <div v-for="ag in filteredNativeAgents" :key="ag.id" class="native-row">
                <BrandSvg :brand="ag.brand" :size="20" />
                <b>{{ ag.name }}</b>
                <span v-if="ag.protocol" class="ag-proto">{{ ag.protocol }}</span>
              </div>
            </div>

            <div v-if="filteredAcpAgents.length" class="acp-strip">
              <div v-for="ag in filteredAcpAgents" :key="ag.id" class="acp-pill">
                <BrandSvg :brand="ag.brand" :size="17" />
                <span>{{ ag.name }}</span>
                <i>ACP</i>
              </div>
            </div>
          </div>
        </section>

        <!-- ================================================================
             ACT 2.5: APPLE SCROLL-SCRUBBED TYPOGRAPHIC MANIFESTO
             ================================================================ -->
        <ScrollManifesto :manifesto="t.manifesto" />

        <!-- ================================================================
             ACT 3: DARK ESPRESSO CONTRAST ATELIER — THE KONA HIVE
             ================================================================ -->
        <HiveControlRoom :lang="lang" :content="t.hive" />

        <!-- ================================================================
             ACT 4: APPLE STICKY SCROLL-DRIVEN WORKFLOW STORYTELLING
             ================================================================ -->
        <StickyWorkflowStage :lang="lang" :chapters="t.chapters" />

        <!-- ================================================================
             ACT 5: APPLE EDGE-TO-EDGE PEEK GALLERY WITH BELOW-CARD CAPTIONS
             ================================================================ -->
        <BlueprintCarousel :blueprint="t.blueprint" />

        <!-- ================================================================
             ACT 6: CENTERED EDITORIAL FAQ (Buddy UI BAccordion)
             ================================================================ -->
        <section id="faq" class="sec-pad">
          <div class="wrap faq-wrap" data-reveal>
            <div class="faq-head">
              <h2 class="sec-title">{{ t.faq.title }}</h2>
              <p class="faq-sub">{{ t.faq.sub }}</p>
            </div>
            <BAccordion
              v-model="faqOpen"
              :items="faqItems"
              :label="t.faq.title"
              :multiple="true"
              class="site-faq"
            />
          </div>
        </section>

      </main>

      <SiteFooter :lang="lang" />
    </BProvider>
  </div>
</template>

<style scoped>
.wrap {
  max-width: var(--wrap);
  margin: 0 auto;
  padding: 0 var(--gutter);
}

.wrap-stage {
  max-width: var(--wrap-stage);
  margin: 0 auto;
  padding: 0 var(--gutter);
}

.sec-pad {
  padding: 120px 0;
  scroll-margin-top: 64px;
}

.sec-tinted {
  background: var(--bg2);
  border-block: 1px solid var(--line);
}

.sec-title {
  margin: 0 0 40px;
  font-size: clamp(32px, 4.4vw, 52px);
  line-height: 1.07;
  letter-spacing: -0.032em;
  font-weight: 700;
  color: var(--ink);
  text-wrap: balance;
}

/* ============================================================================
   Act 1: Apple-Caliber Centered Editorial Hero + Auto-Playing Showcase
   ============================================================================ */
.hero-band {
  position: relative;
  overflow-x: clip;
  padding: 120px 0 64px;
  background: radial-gradient(ellipse 68% 360px at 50% -60px, var(--accent-soft), transparent 72%);
}

.hero-landscape {
  position: absolute;
  inset: 0 0 auto;
  height: min(680px, 75%);
  mask-image: linear-gradient(#000 52%, transparent);
  pointer-events: none;
}

.hero-landscape img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center 54%;
  opacity: 0.68;
}

.hero-landscape::after {
  content: '';
  position: absolute;
  inset: 0;
  background: radial-gradient(ellipse 57% 78% at 50% 33%, var(--bg) 19%, transparent 100%);
}

[data-site-theme='dark'] .hero-landscape img {
  opacity: 0.43;
  filter: brightness(0.47) saturate(1.12);
}

.hero-copy {
  position: relative;
  z-index: 1;
  max-width: 1180px;
  margin: 0 auto 56px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.hero-copy h1 {
  margin: 0;
  max-width: 100%;
  font-size: clamp(32px, 4.6vw, 66px);
  line-height: 1.08;
  letter-spacing: -0.034em;
  font-weight: 720;
  color: var(--ink);
  text-wrap: balance;
  animation: heroRise 720ms var(--ease-spring) both;
}

.hero-copy h1 span {
  color: var(--accent);
  white-space: nowrap;
}

.hero-sub {
  margin: 22px 0 0;
  max-width: 920px;
  font-size: clamp(18px, 1.8vw, 21px);
  line-height: 1.6;
  letter-spacing: -0.012em;
  font-weight: 450;
  color: var(--ink2);
  text-wrap: pretty;
  animation: heroRise 720ms var(--ease-spring) 80ms both;
}

.hero-actions {
  margin-top: 32px;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 12px;
  animation: heroRise 720ms var(--ease-spring) 140ms both;
}

.hero-btn {
  height: 48px;
  padding: 0 21px;
  border-radius: 13px;
  font-size: 16px;
  font-weight: 560;
}

.hero-stage {
  position: relative;
  z-index: 1;
  scroll-margin-top: 70px;
}

@keyframes heroRise {
  from {
    opacity: 0;
    transform: translateY(16px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@keyframes heroStageRise {
  from {
    opacity: 0;
    transform: translateY(26px) scale(0.98);
  }
  to {
    opacity: 1;
  }
}

/* ============================================================================
   Act 2: Filterable Local Runtime Matrix
   ============================================================================ */
.eco-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 20px;
  flex-wrap: wrap;
  margin-bottom: 36px;
}

.eco-head h2 {
  margin: 0;
  font-size: clamp(30px, 4vw, 44px);
  line-height: 1.09;
  letter-spacing: -0.03em;
  font-weight: 700;
  color: var(--ink);
  text-wrap: balance;
}

.native-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}

.native-row {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 11px 13px;
  border-radius: 11px;
  background: var(--card);
  border: 1px solid var(--line);
  min-width: 0;
  transition: border-color 160ms ease, transform 180ms var(--ease-spring);
}

.native-row:hover {
  border-color: var(--line-strong);
  transform: translateY(-1px);
}

.native-row b {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink);
  white-space: nowrap;
}

.native-row .ag-proto {
  margin-left: auto;
  font-size: 11.5px;
  color: var(--ink3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.acp-strip {
  margin-top: 12px;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.acp-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 7px 12px;
  border-radius: 9px;
  background: var(--bg2);
  border: 1px solid var(--line);
  font-size: 13px;
  color: var(--ink);
}

.acp-pill i {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--ink3);
}

/* ============================================================================
   Act 6: Centered FAQ
   ============================================================================ */
.faq-wrap {
  max-width: 820px;
}

.faq-head {
  text-align: center;
  margin-bottom: 42px;
}

.faq-head .sec-title {
  margin-bottom: 14px;
}

.faq-sub {
  margin: 0;
  font-size: 18px;
  line-height: 1.5;
  color: var(--ink2);
}

/* ============================================================================
   Responsive
   ============================================================================ */
@media (max-width: 1040px) {
  .native-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 880px) {
  .hero-landscape img { opacity: 0.45; }
  .hero-landscape::after {
    background: radial-gradient(ellipse 75% 72% at 50% 36%, var(--bg) 26%, transparent 100%);
  }
}

@media (max-width: 580px) {
  .sec-pad { padding: 68px 0; }
  .hero-band { padding-top: 84px; }
  .hero-landscape { height: 510px; }
  .hero-landscape img { object-position: left bottom; }
  .hero-copy h1 span { white-space: normal; }
  .native-grid {
    grid-template-columns: 1fr;
  }
}
</style>
