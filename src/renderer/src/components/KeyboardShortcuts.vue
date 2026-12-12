<script setup lang="ts">
import { computed } from 'vue'
import { keyboardShortcuts, type Shortcut } from '../../../shared/keyboard-shortcuts'
import { shortcutText } from '../keyboard-shortcuts'
import { workbenchPreferences } from '../workbench-preferences'

const isMac = window.desktop?.isMac ?? navigator.platform.startsWith('Mac')

function displayKeys(id: Shortcut): string {
  if (workbenchPreferences.sendShortcut === 'mod-enter') {
    if (id === 'sendMessage') return isMac ? '⌘Enter' : 'Ctrl+Enter'
    if (id === 'lineBreak') return 'Enter'
  }
  return shortcutText(id)
}

const rows = computed(() => (Object.keys(keyboardShortcuts) as Shortcut[]).map(id => ({
  ...keyboardShortcuts[id], id, keys: displayKeys(id),
})))
const groups = computed(() => [...new Set(rows.value.map(row => row.group))].map(label => ({
  label, rows: rows.value.filter(row => row.group === label),
})))
</script>

<template>
  <section v-for="group in groups" :key="group.label" class="shortcut-group" :aria-label="group.label">
    <h2>{{ group.label }}</h2>
    <dl>
      <div v-for="row in group.rows" :key="row.id"><dt>{{ row.label }}</dt><dd><kbd>{{ row.keys }}</kbd></dd></div>
    </dl>
  </section>
</template>

<style scoped>
.shortcut-group + .shortcut-group { margin-top: 24px; }
h2 { margin: 0 0 10px; font-size: 13px; font-weight: 600; color: var(--au-text-secondary); }
dl, dd { margin: 0; }
dl { overflow: hidden; border: 1px solid var(--au-line); border-radius: 12px; background: var(--au-surface); }
dl > div { display: flex; justify-content: space-between; align-items: center; gap: 16px; min-height: 48px; padding: 10px 14px; border-bottom: 1px solid var(--au-line); }
dl > div:last-child { border-bottom: 0; }
kbd { display: inline-block; padding: 2px 7px; border: 1px solid var(--au-line); border-radius: var(--au-radius-small); background: var(--au-surface-muted); font: var(--au-type-caption)/1.5 var(--au-font); white-space: nowrap; }
@media (max-width: 767px) {
  dl > div { padding: 10px 12px; }
}
</style>
