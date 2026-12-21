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
import { Download } from '@lucide/vue'
import {
  CONTENT,
  GITHUB_RELEASES_URL,
  GITHUB_REPO_URL,
  type Locale,
  type WorkbenchShotId,
} from '../../i18n/content'
import '../buddy/buddy-theme.css'
import { setupScrollChoreography, setupScrollReveals } from '../../lib/motion'
import { withBase } from '../../utils/url'
import BrandSvg from '../buddy/BrandSvg.vue'
import KonaWorkbenchApp from '../buddy/KonaWorkbenchApp.vue'
import BlueprintCarousel from './BlueprintCarousel.vue'
import HiveControlRoom from './HiveControlRoom.vue'
import ScrollManifesto from './ScrollManifesto.vue'
import SiteNav, { type ThemePreference } from './SiteNav.vue'
import StickyWorkflowStage from './StickyWorkflowStage.vue'

const props = defineProps<{
  lang: Locale
}>()

const t = computed(() => CONTENT[props.lang])

const shellRef = ref<HTMLElement | null>(null)
const stageWrapRef = ref<HTMLElement | null>(null)
const stageScale = ref(0.96)
const stageShift = ref(18)

// Three-state theme: system → light → dark
const themeMode = ref<ThemePreference>('system')
const systemDark = ref(false)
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

const resolvedTheme = computed<'light' | 'dark'>(() => {
  if (themeMode.value === 'light') return 'light'
  if (themeMode.value === 'dark') return 'dark'
  return systemDark.value ? 'dark' : 'light'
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
    { id: 'act:download', label: c.palette.actions.download, group: c.palette.groups.actions },
    { id: 'act:github', label: c.palette.actions.github, group: c.palette.groups.actions },
  ]
})

function applyThemeToDocument(mode: ThemePreference) {
  if (typeof document === 'undefined') return
  const resolved = mode === 'system' ? (systemDark.value ? 'dark' : 'light') : mode
  if (mode === 'system') {
    document.documentElement.removeAttribute('data-theme')
    try {
      localStorage.removeItem('kona-site-theme')
    } catch {}
  } else {
    document.documentElement.setAttribute('data-theme', mode)
    try {
      localStorage.setItem('kona-site-theme', mode)
    } catch {}
  }
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (meta) meta.content = resolved === 'dark' ? '#110f0d' : '#f6f2ea'
}

function cycleTheme() {
  const order: Record<ThemePreference, ThemePreference> = {
    system: 'light',
    light: 'dark',
    dark: 'system',
  }
  themeMode.value = order[themeMode.value]
  applyThemeToDocument(themeMode.value)
}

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
  } else if (id === 'act:download') {
    scrollToId('download')
  } else if (id === 'act:github') {
    openExternal(GITHUB_REPO_URL)
  }
}

let mql: MediaQueryList | null = null
let onMediaChange: ((e: MediaQueryListEvent) => void) | null = null
let onKeydown: ((e: KeyboardEvent) => void) | null = null
let onOpenPaletteEvent: (() => void) | null = null
let onScrollTilt: (() => void) | null = null
let cleanupReveals: (() => void) | null = null
let cleanupChoreography: (() => void) | null = null

onMounted(() => {
  mql = window.matchMedia('(prefers-color-scheme: dark)')
  systemDark.value = mql.matches
  try {
    const saved = localStorage.getItem('kona-site-theme')
    themeMode.value = saved === 'light' || saved === 'dark' ? saved : 'system'
  } catch {
    themeMode.value = 'system'
  }
  applyThemeToDocument(themeMode.value)

  onMediaChange = (e: MediaQueryListEvent) => {
    systemDark.value = e.matches
    if (themeMode.value === 'system') applyThemeToDocument('system')
  }
  mql.addEventListener('change', onMediaChange)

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
  if (mql && onMediaChange) mql.removeEventListener('change', onMediaChange)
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
          <svg class="hero-hex left" viewBox="0 0 260 220" fill="none" aria-hidden="true">
            <path
              d="M40 20 L85 46 L85 98 L40 124 L-5 98 L-5 46 Z
                 M130 20 L175 46 L175 98 L130 124 L85 98 L85 46 Z
                 M85 98 L130 124 L130 176 L85 202 L40 176 L40 124 Z"
              stroke="currentColor"
              stroke-width="1"
            />
          </svg>
          <svg class="hero-hex right" viewBox="0 0 260 220" fill="none" aria-hidden="true">
            <path
              d="M85 20 L130 46 L130 98 L85 124 L40 98 L40 46 Z
                 M175 20 L220 46 L220 98 L175 124 L130 98 L130 46 Z
                 M130 98 L175 124 L175 176 L130 202 L85 176 L85 124 Z"
              stroke="currentColor"
              stroke-width="1"
            />
          </svg>

          <div class="wrap-stage">
            <header class="hero-copy">
              <h1>
                {{ t.hero.titleLine1 }} {{ t.hero.titleLine2Before }}<span>{{ t.hero.titleLine2Accent }}</span>{{ t.hero.titleLine2After }}
              </h1>

              <p class="hero-sub">{{ t.hero.subtitle }}</p>

              <div class="hero-actions">
                <BButton
                  variant="primary"
                  size="md"
                  class="hero-btn"
                  @click="openExternal(GITHUB_RELEASES_URL)"
                >
                  <Download :size="15" />
                  <span>{{ t.hero.primaryCta }}</span>
                </BButton>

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

        <!-- ================================================================
             ACT 7: WARM ATELIER DOWNLOAD BOOKEND
             ================================================================ -->
        <section id="download" class="final-band">
          <svg class="final-hex" viewBox="0 0 640 200" fill="none" aria-hidden="true">
            <path
              d="M40 160 L80 136 L120 160 L120 200 M120 160 L160 136 L200 160 L200 200
                 M80 136 L80 90 L120 66 L160 90 L160 136
                 M440 160 L480 136 L520 160 L520 200 M520 160 L560 136 L600 160 L600 200
                 M480 136 L480 90 L520 66 L560 90 L560 136"
              stroke="currentColor"
              stroke-width="1"
            />
          </svg>

          <div class="wrap final-inner" data-reveal>
            <img class="final-icon" :src="withBase('kona-logo.png')" alt="Kona" width="88" height="88" />
            <h2>{{ t.final.title }}</h2>
            <p class="final-sub">{{ t.final.sub }}</p>

            <div class="final-cta">
              <BButton
                variant="primary"
                size="md"
                class="hero-btn"
                @click="openExternal(GITHUB_RELEASES_URL)"
              >
                <Download :size="15" />
                <span>{{ t.final.primaryCta }}</span>
              </BButton>

              <BButton
                variant="secondary"
                size="md"
                class="hero-btn"
                @click="openExternal(GITHUB_REPO_URL)"
              >
                <span>{{ t.final.secondaryCta }}</span>
              </BButton>
            </div>
          </div>
        </section>
      </main>

      <!-- Minimal Atelier Footer -->
      <footer class="site-footer">
        <div class="wrap footer-inner">
          <div class="footer-links">
            <a
              v-for="link in t.footer.links"
              :key="link.label"
              :href="link.href"
              :target="link.external ? '_blank' : undefined"
              :rel="link.external ? 'noopener noreferrer' : undefined"
            >
              {{ link.label }}
            </a>
          </div>
          <div class="footer-legal">
            <span>{{ t.footer.legal }}</span>
            <span>{{ t.footer.licenseNote }}</span>
          </div>
        </div>
      </footer>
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

.hero-hex {
  position: absolute;
  top: 24px;
  width: 260px;
  height: 220px;
  color: var(--accent);
  opacity: 0.055;
  pointer-events: none;
}

.hero-hex.left { left: -24px; }
.hero-hex.right { right: -24px; }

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
  padding: 0 26px;
  border-radius: 999px;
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
   Act 7: Warm Atelier Download Bookend + Footer
   ============================================================================ */
.final-band {
  position: relative;
  overflow: hidden;
  padding: 136px 0 140px;
  background: var(--bg2);
  border-top: 1px solid var(--line);
  scroll-margin-top: 64px;
}

.final-hex {
  position: absolute;
  left: 50%;
  bottom: 0;
  transform: translateX(-50%);
  width: 640px;
  height: 200px;
  color: var(--accent);
  opacity: 0.08;
  pointer-events: none;
}

.final-inner {
  position: relative;
  z-index: 1;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.final-icon {
  display: block;
  width: 88px;
  height: 88px;
  object-fit: contain;
  margin-bottom: 24px;
}

.final-inner h2 {
  margin: 0;
  font-size: clamp(34px, 5vw, 56px);
  line-height: 1.07;
  letter-spacing: -0.034em;
  font-weight: 720;
  color: var(--ink);
  max-width: 16em;
  text-wrap: balance;
}

.final-sub {
  margin: 18px 0 36px;
  font-size: 19px;
  line-height: 1.5;
  color: var(--ink2);
  max-width: 46ch;
  text-wrap: balance;
}

.final-cta {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
}

.site-footer {
  border-top: 1px solid var(--line);
  padding: 26px 0 38px;
  font-size: 13px;
  color: var(--ink3);
}

.footer-inner {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.footer-links {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 20px;
}

.footer-links a {
  text-decoration: none;
  transition: color 140ms ease;
}

.footer-links a:hover {
  color: var(--ink);
}

.footer-legal {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  font-size: 12px;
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
  .hero-hex {
    display: none;
  }
}

@media (max-width: 580px) {
  .sec-pad { padding: 68px 0; }
  .native-grid {
    grid-template-columns: 1fr;
  }
  .final-band { padding: 80px 0 84px; }
}
</style>
