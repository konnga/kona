<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { BProvider, BSegmentedControl } from '@buddy-ui/vue'
import type { Locale, WorkbenchShotId, WorkbenchTab } from '../../i18n/content'
import './buddy-theme.css'
import BuddySidebar from './BuddySidebar.vue'
import BuddyStatusBar, { type PresetId } from './BuddyStatusBar.vue'
import BuddyViewWorkbench from './BuddyViewWorkbench.vue'
import BuddyViewDiff from './BuddyViewDiff.vue'
import BuddyViewOverview from './BuddyViewOverview.vue'
import BuddyViewProviders from './BuddyViewProviders.vue'
import BuddyViewUsage from './BuddyViewUsage.vue'
import BuddyViewTerminal from './BuddyViewTerminal.vue'

const props = defineProps<{
  lang: Locale
  tabs: WorkbenchTab[]
}>()

const activeTab = ref<WorkbenchShotId>('orchestrate')
const siteTheme = ref<'light' | 'dark'>('light')
const preset = ref<PresetId>('')
const approvalState = ref<'pending' | 'approved' | 'denied'>('pending')
const isNarrow = ref(false)

const pendingCount = computed(() => (approvalState.value === 'pending' ? 1 : 0))

const effectiveTheme = computed<'light' | 'dark'>(() => {
  if (preset.value === 'warm' || preset.value === 'midnight') return 'dark'
  if (preset.value === 'paper' || preset.value === 'mist' || preset.value === 'sage') return 'light'
  return siteTheme.value
})

const tabOptions = computed(() =>
  props.tabs.map((t) => ({
    value: t.id,
    label: isNarrow.value ? t.shortLabel : t.label,
  })),
)

const activeTabModel = computed({
  get: () => activeTab.value,
  set: (v: string) => {
    activeTab.value = v as WorkbenchShotId
  },
})

function togglePreset(p: Exclude<PresetId, ''>) {
  preset.value = preset.value === p ? '' : p
}

function openPalette() {
  document.dispatchEvent(new CustomEvent('kona:open-palette'))
}

function readSiteTheme(): 'light' | 'dark' {
  const attr = document.documentElement.getAttribute('data-theme')
  if (attr === 'dark') return 'dark'
  if (attr === 'light') return 'light'
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

let themeObserver: MutationObserver | null = null
let onSelectTabEvent: ((e: Event) => void) | null = null
let onResize: (() => void) | null = null

onMounted(() => {
  siteTheme.value = readSiteTheme()
  isNarrow.value = window.innerWidth <= 720

  themeObserver = new MutationObserver(() => {
    siteTheme.value = readSiteTheme()
  })
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })

  onSelectTabEvent = (e: Event) => {
    const tab = (e as CustomEvent<{ tab?: WorkbenchShotId }>).detail?.tab
    if (tab) activeTab.value = tab
  }
  document.addEventListener('kona:select-tab', onSelectTabEvent)

  onResize = () => {
    isNarrow.value = window.innerWidth <= 720
  }
  window.addEventListener('resize', onResize)
})

onBeforeUnmount(() => {
  themeObserver?.disconnect()
  if (onSelectTabEvent) document.removeEventListener('kona:select-tab', onSelectTabEvent)
  if (onResize) window.removeEventListener('resize', onResize)
})
</script>

<template>
  <div class="kona-au-scope" :data-theme="effectiveTheme" :data-preset="preset || undefined" data-hero-workbench>
    <BProvider :theme="effectiveTheme" layout="desktop" material="glass" :locale="lang === 'zh' ? 'zh-CN' : 'en-US'">
      <!-- Real Buddy UI Tactile Segmented Tab Switcher -->
      <div class="kw-tabs-wrap">
        <BSegmentedControl
          v-model="activeTabModel"
          :options="tabOptions"
          :label="lang === 'zh' ? '切换 Kona 视图' : 'Switch Kona view'"
          class="kw-seg"
        />
      </div>

      <!-- Buddy UI Desktop Application Window -->
      <div class="kw-frame-shell">
        <div class="kw-frame">
          <div class="kw-main">
            <BuddySidebar
              :lang="lang"
              :active-tab="activeTab"
              :pending-count="pendingCount"
              @select-tab="activeTab = $event"
              @open-search="openPalette"
            />

            <div class="kw-stage">
              <BuddyViewWorkbench v-if="activeTab === 'orchestrate'" :lang="lang" @select-tab="activeTab = $event" />
              <BuddyViewDiff v-else-if="activeTab === 'diff'" :lang="lang" />
              <BuddyViewOverview
                v-else-if="activeTab === 'worktrees'"
                :lang="lang"
                :approval-state="approvalState"
                @select-tab="activeTab = $event"
                @decide="approvalState = $event ? 'approved' : 'denied'"
                @reset-approval="approvalState = 'pending'"
              />
              <BuddyViewProviders v-else-if="activeTab === 'routing'" :lang="lang" />
              <BuddyViewUsage v-else-if="activeTab === 'usage'" :lang="lang" />
              <BuddyViewTerminal v-else :lang="lang" @select-tab="activeTab = $event" />
            </div>
          </div>

          <BuddyStatusBar
            :lang="lang"
            :pending-count="pendingCount"
            :preset="preset"
            @select-tab="activeTab = $event"
            @toggle-preset="togglePreset"
          />
        </div>
      </div>
    </BProvider>
  </div>
</template>

<style scoped>
.kona-au-scope {
  margin-top: 44px;
  text-align: left;
}

.kw-tabs-wrap {
  display: flex;
  justify-content: center;
  margin-bottom: 18px;
}

.kw-seg {
  max-width: 100%;
}

.kw-frame-shell {
  padding: 1px;
  border-radius: calc(var(--radius-lg) + 1px);
  background: linear-gradient(
    180deg,
    color-mix(in srgb, var(--accent) 28%, var(--line-strong)),
    var(--line) 42%,
    var(--line-strong)
  );
  box-shadow: var(--shadow-window);
}

.kw-frame {
  border-radius: var(--radius-lg);
  background: var(--au-bg);
  color: var(--au-text);
  overflow: hidden;
  display: flex;
  flex-direction: column;
  height: 644px;
  transition: background-color 200ms ease, color 200ms ease;
}

.kw-main {
  flex: 1;
  display: grid;
  grid-template-columns: 218px minmax(0, 1fr);
  min-height: 0;
}

.kw-stage {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

@media (max-width: 960px) {
  .kw-frame { height: auto; min-height: 540px; }
  .kw-main { grid-template-columns: minmax(0, 1fr); }
}

@media (max-width: 720px) {
  .kw-tabs-wrap :deep(.au-segmented) {
    flex-wrap: wrap;
    justify-content: center;
  }
}
</style>
