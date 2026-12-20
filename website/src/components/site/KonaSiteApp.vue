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
  Camera,
  Check,
  Download,
  FolderKanban,
  ListChecks,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  Sliders,
} from '@lucide/vue'
import {
  CONTENT,
  GITHUB_RELEASES_URL,
  GITHUB_REPO_URL,
  type Locale,
  type WorkbenchShotId,
} from '../../i18n/content'
import '../buddy/buddy-theme.css'
import { setupScrollChoreography, setupScrollReveals } from '../../lib/motion'
import BrandSvg from '../buddy/BrandSvg.vue'
import KonaWorkbenchApp from '../buddy/KonaWorkbenchApp.vue'
import HiveControlRoom from './HiveControlRoom.vue'
import SiteNav, { type ThemePreference } from './SiteNav.vue'

const props = defineProps<{
  lang: Locale
}>()

const t = computed(() => CONTENT[props.lang])
const zh = computed(() => props.lang === 'zh')

const shellRef = ref<HTMLElement | null>(null)
const stageWrapRef = ref<HTMLElement | null>(null)
const blueprintRef = ref<HTMLElement | null>(null)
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

// Chapter micro-interactions
const diffRevised = ref(false)
const diffRevising = ref(false)
const routingView = ref<'providers' | 'usage'>('providers')
const routingViewModel = computed({
  get: () => routingView.value,
  set: (v: string) => {
    routingView.value = v as 'providers' | 'usage'
  },
})
const routingViewOptions = computed(() => [
  { value: 'providers', label: t.value.chapters.routing.tabProviders },
  { value: 'usage', label: t.value.chapters.routing.tabUsage },
])

function triggerDiffComment() {
  if (diffRevising.value) return
  if (diffRevised.value) {
    diffRevised.value = false
    return
  }
  diffRevising.value = true
  setTimeout(() => {
    diffRevising.value = false
    diffRevised.value = true
  }, 420)
}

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
    window.location.href = props.lang === 'zh' ? '/en/' : '/'
  } else if (id === 'act:download') {
    scrollToId('download')
  } else if (id === 'act:github') {
    openExternal(GITHUB_REPO_URL)
  }
}

function handleBlueprintPointer(e: PointerEvent) {
  const grid = blueprintRef.value
  if (!grid) return
  const cells = grid.querySelectorAll<HTMLElement>('.bp-cell')
  cells.forEach((cell) => {
    const r = cell.getBoundingClientRect()
    cell.style.setProperty('--mx', `${e.clientX - r.left}px`)
    cell.style.setProperty('--my', `${e.clientY - r.top}px`)
  })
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
                {{ t.hero.titleLine1 }}<br />
                {{ t.hero.titleLine2Before }}<span>{{ t.hero.titleLine2Accent }}</span>{{ t.hero.titleLine2After }}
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

              <div class="hero-meta">
                <template v-for="(item, idx) in t.hero.metaItems" :key="item">
                  <span>{{ item }}</span>
                  <i v-if="idx < t.hero.metaItems.length - 1" aria-hidden="true">·</i>
                </template>
              </div>
            </header>

            <!-- Auto-Playing Desktop Workbench Showcase (Apple Highlights Style) -->
            <div
              id="workbench"
              ref="stageWrapRef"
              class="hero-stage"
              :style="stageScale < 0.999 ? { transform: `translate3d(0, ${stageShift.toFixed(1)}px, 0) scale(${stageScale.toFixed(4)})` } : undefined"
            >
              <KonaWorkbenchApp
                :lang="lang"
                :tabs="t.workbench.tabs"
                :embedded="true"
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
             ACT 3: DARK ESPRESSO CONTRAST ATELIER — THE KONA HIVE
             ================================================================ -->
        <HiveControlRoom :lang="lang" :content="t.hive" />

        <!-- ================================================================
             ACT 4: ASYMMETRIC EDITORIAL WORKFLOW CHAPTERS
             ================================================================ -->
        <section id="workflow" class="sec-pad">
          <div class="wrap chapters-stack">
            <!-- Chapter A: Inline Diff Annotation + Live Micro-Demo -->
            <article class="chap-row ratio-5-7" data-reveal>
              <div class="chap-copy">
                <h2>{{ t.chapters.diff.title }}</h2>
                <p class="chap-sub">{{ t.chapters.diff.sub }}</p>

                <!-- Tactile interactive inline diff comment card -->
                <div class="diff-micro">
                  <div class="dm-file">
                    <code>{{ t.chapters.diff.demoFile }}</code>
                    <span v-if="diffRevised" class="dm-badge">{{ t.chapters.diff.demoDone }}</span>
                  </div>
                  <div class="dm-code" :class="{ revised: diffRevised }">
                    <span class="dm-ln">42</span>
                    <code>{{ diffRevised ? t.chapters.diff.demoLineNew : t.chapters.diff.demoLineOld }}</code>
                  </div>
                  <div class="dm-note">
                    <MessageSquare :size="13" />
                    <span>{{ t.chapters.diff.demoComment }}</span>
                  </div>
                  <div class="dm-act">
                    <BButton
                      :variant="diffRevised ? 'secondary' : 'primary'"
                      size="sm"
                      :loading="diffRevising"
                      class="dm-btn"
                      @click="triggerDiffComment"
                    >
                      <Check v-if="diffRevised" :size="13" />
                      <BrandSvg v-else brand="claude" :size="13" />
                      <span>
                        {{
                          diffRevised
                            ? (zh ? '撤销修订' : 'Undo revision')
                            : t.chapters.diff.demoBtn
                        }}
                      </span>
                    </BButton>
                  </div>
                </div>

                <ul class="chap-list">
                  <li v-for="b in t.chapters.diff.bullets" :key="b.bold">
                    <b>{{ b.bold }}</b> — {{ b.text }}
                  </li>
                </ul>
              </div>

              <div class="chap-shot" data-scroll-fx="media">
                <img
                  class="for-light"
                  loading="lazy"
                  src="/shots/diff-light.webp"
                  width="1920"
                  height="1173"
                  :alt="t.chapters.diff.alt"
                />
                <img
                  class="for-dark"
                  loading="lazy"
                  src="/shots/diff-dark.webp"
                  width="1920"
                  height="1173"
                  :alt="t.chapters.diff.alt"
                />
              </div>
            </article>

            <!-- Chapter B: Zero-Drift Routing & Token Usage (External Switcher + Clean Framed Shot) -->
            <article class="chap-row ratio-7-5 rev-mobile" data-reveal>
              <div class="chap-shot-col" data-scroll-fx="media">
                <div class="chap-shot">
                  <div class="shot-img-wrap">
                    <Transition name="shot-fade" mode="out-in">
                      <div v-if="routingView === 'providers'" key="providers">
                        <img
                          class="for-light"
                          loading="lazy"
                          src="/shots/providers-light.webp"
                          width="1920"
                          height="1173"
                          :alt="t.chapters.routing.altProviders"
                        />
                        <img
                          class="for-dark"
                          loading="lazy"
                          src="/shots/providers-dark.webp"
                          width="1920"
                          height="1173"
                          :alt="t.chapters.routing.altProviders"
                        />
                      </div>
                      <div v-else key="usage">
                        <img
                          class="for-light"
                          loading="lazy"
                          src="/shots/usage-light.webp"
                          width="1920"
                          height="1173"
                          :alt="t.chapters.routing.altUsage"
                        />
                        <img
                          class="for-dark"
                          loading="lazy"
                          src="/shots/usage-dark.webp"
                          width="1920"
                          height="1173"
                          :alt="t.chapters.routing.altUsage"
                        />
                      </div>
                    </Transition>
                  </div>
                </div>
                <div class="chap-ext-switch">
                  <BSegmentedControl
                    v-model="routingViewModel"
                    :options="routingViewOptions"
                    :label="t.chapters.routing.title"
                    class="site-seg"
                  />
                </div>
              </div>

              <div class="chap-copy">
                <h2>{{ t.chapters.routing.title }}</h2>
                <p class="chap-sub">{{ t.chapters.routing.sub }}</p>
                <ul class="chap-list">
                  <li v-for="b in t.chapters.routing.bullets" :key="b.bold">
                    <b>{{ b.bold }}</b> — {{ b.text }}
                  </li>
                </ul>
              </div>
            </article>

            <!-- Chapter C: Real PTY & Isolated Preview Browser -->
            <article class="chap-row ratio-5-7" data-reveal>
              <div class="chap-copy">
                <h2>{{ t.chapters.terminal.title }}</h2>
                <p class="chap-sub">{{ t.chapters.terminal.sub }}</p>
                <ul class="chap-list">
                  <li v-for="b in t.chapters.terminal.bullets" :key="b.bold">
                    <b>{{ b.bold }}</b> — {{ b.text }}
                  </li>
                </ul>
              </div>

              <div class="chap-shot" data-scroll-fx="media">
                <img
                  class="for-light"
                  loading="lazy"
                  src="/shots/terminal-light.webp"
                  width="1920"
                  height="1173"
                  :alt="t.chapters.terminal.alt"
                />
                <img
                  class="for-dark"
                  loading="lazy"
                  src="/shots/terminal-dark.webp"
                  width="1920"
                  height="1173"
                  :alt="t.chapters.terminal.alt"
                />
              </div>
            </article>
          </div>
        </section>

        <!-- ================================================================
             ACT 5: ARCHITECTURAL BLUEPRINT BOUNDARIES (6-Cell Warm Matrix)
             ================================================================ -->
        <section class="sec-pad sec-tinted">
          <div class="wrap" data-reveal>
            <h2 class="sec-title">{{ t.blueprint.title }}</h2>

            <div ref="blueprintRef" class="blueprint-grid" @pointermove="handleBlueprintPointer">
              <div v-for="item in t.blueprint.items" :key="item.title" class="bp-cell">
                <span class="bp-ic">
                  <Sliders v-if="item.icon === 'config'" :size="16" />
                  <ShieldCheck v-else-if="item.icon === 'shield'" :size="16" />
                  <Camera v-else-if="item.icon === 'snapshot'" :size="16" />
                  <ListChecks v-else-if="item.icon === 'queue'" :size="16" />
                  <RefreshCw v-else-if="item.icon === 'sync'" :size="16" />
                  <FolderKanban v-else :size="16" />
                </span>
                <h3>{{ item.title }}</h3>
                <p>{{ item.body }}</p>
              </div>
            </div>
          </div>
        </section>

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
            <img class="final-icon" src="/kona-logo.png" alt="Kona" width="88" height="88" />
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

            <p class="final-meta">{{ t.final.meta }}</p>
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
  overflow: hidden;
  padding: 80px 0 64px;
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
  max-width: 900px;
  margin: 0 auto 56px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.hero-copy h1 {
  margin: 0;
  font-size: clamp(32px, 5.8vw, 72px);
  line-height: 1.06;
  letter-spacing: -0.036em;
  font-weight: 720;
  color: var(--ink);
  text-wrap: balance;
  animation: heroRise 720ms var(--ease-spring) both;
}

.hero-copy h1 span {
  color: var(--accent);
}

.hero-sub {
  margin: 22px 0 0;
  max-width: 48ch;
  font-size: clamp(18px, 2vw, 22px);
  line-height: 1.48;
  letter-spacing: -0.015em;
  font-weight: 450;
  color: var(--ink2);
  text-wrap: balance;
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

.hero-meta {
  margin-top: 18px;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  align-items: center;
  font-size: 13.5px;
  color: var(--ink3);
  animation: heroRise 720ms var(--ease-spring) 200ms both;
}

.hero-meta i {
  font-style: normal;
  opacity: 0.5;
}

.hero-stage {
  position: relative;
  z-index: 1;
  scroll-margin-top: 70px;
  transform-origin: center top;
  will-change: transform;
  animation: heroStageRise 860ms var(--ease-spring) 180ms both;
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
   Act 4: Asymmetric Editorial Chapters (Apple Product Scale)
   ============================================================================ */
.chapters-stack {
  display: grid;
  gap: 140px;
}

.chap-row {
  display: grid;
  gap: 56px;
  align-items: center;
}

.ratio-5-7 {
  grid-template-columns: minmax(0, 0.85fr) minmax(0, 1.15fr);
}

.ratio-7-5 {
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
}

.chap-copy h2 {
  margin: 0 0 18px;
  font-size: clamp(28px, 3.3vw, 40px);
  line-height: 1.12;
  letter-spacing: -0.028em;
  font-weight: 700;
  color: var(--ink);
  text-wrap: pretty;
}

.chap-sub {
  margin: 0 0 28px;
  font-size: 18px;
  line-height: 1.56;
  letter-spacing: -0.012em;
  color: var(--ink2);
}

.chap-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.chap-list li {
  padding: 15px 0;
  border-top: 1px solid var(--line);
  font-size: 16px;
  line-height: 1.55;
  color: var(--ink2);
}

.chap-list b {
  color: var(--ink);
  font-weight: 620;
}

.chap-shot {
  border-radius: 20px;
  overflow: hidden;
  border: 1px solid var(--line-strong);
  box-shadow: var(--shadow-lg);
  background: var(--card);
}

.chap-shot img {
  width: 100%;
  height: auto;
  display: block;
}

.chap-shot-col {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.chap-ext-switch {
  display: flex;
  justify-content: center;
}

.shot-img-wrap {
  background: var(--card);
}

/* Inline Diff Interactive Micro-Card */
.diff-micro {
  margin-bottom: 22px;
  border-radius: 12px;
  border: 1px solid var(--line-strong);
  background: var(--card);
  overflow: hidden;
}

.dm-file {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  background: var(--bg2);
  border-bottom: 1px solid var(--line);
  font-size: 11.5px;
  color: var(--ink3);
}

.dm-badge {
  color: var(--green);
  font-weight: 600;
}

.dm-code {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  font-size: 12px;
  background: var(--red-soft);
  color: var(--ink);
  overflow-x: auto;
  transition: background-color 240ms ease;
}

.dm-code.revised {
  background: var(--green-soft);
}

.dm-ln {
  font-family: var(--font-mono);
  color: var(--ink3);
  user-select: none;
}

.dm-note {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  padding: 10px 12px 0;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--ink2);
}

.dm-note svg {
  margin-top: 3px;
  color: var(--accent);
  flex: none;
}

.dm-act {
  padding: 10px 12px 12px;
  display: flex;
  justify-content: flex-end;
}

.dm-btn {
  min-height: 30px;
  height: 30px;
  padding: 0 11px;
  border-radius: 7px;
  font-size: 12.5px;
}

/* ============================================================================
   Act 5: Architectural Blueprint Grid
   ============================================================================ */
.blueprint-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 1px;
  background: var(--line);
  border: 1px solid var(--line);
  border-radius: 16px;
  overflow: hidden;
}

.bp-cell {
  position: relative;
  overflow: hidden;
  background: var(--card);
  padding: 34px 30px 36px;
}

.bp-cell::before {
  content: '';
  position: absolute;
  inset: 0;
  background: radial-gradient(280px circle at var(--mx, 50%) var(--my, 0%), var(--accent-soft), transparent 68%);
  opacity: 0;
  transition: opacity 260ms ease;
  pointer-events: none;
}

.blueprint-grid:hover .bp-cell::before {
  opacity: 1;
}

.bp-ic,
.bp-cell h3,
.bp-cell p {
  position: relative;
  z-index: 1;
}

.bp-ic {
  display: inline-grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 8px;
  background: var(--bg2);
  border: 1px solid var(--line);
  color: var(--accent);
  margin-bottom: 14px;
}

.bp-cell h3 {
  margin: 0 0 10px;
  font-size: 18px;
  letter-spacing: -0.015em;
  font-weight: 630;
  color: var(--ink);
}

.bp-cell p {
  margin: 0;
  font-size: 15px;
  line-height: 1.6;
  color: var(--ink2);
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
  max-width: 42ch;
}

.final-cta {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
}

.final-meta {
  margin: 16px 0 0;
  font-size: 12.5px;
  color: var(--ink3);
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
  .ratio-5-7,
  .ratio-7-5,
  .duo-grid {
    grid-template-columns: 1fr;
    gap: 32px;
  }
  .rev-mobile > :first-child {
    order: 2;
  }
  .blueprint-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 580px) {
  .sec-pad { padding: 60px 0; }
  .chapters-stack { gap: 64px; }
  .native-grid,
  .blueprint-grid {
    grid-template-columns: 1fr;
  }
  .final-band { padding: 72px 0 76px; }
}
</style>
