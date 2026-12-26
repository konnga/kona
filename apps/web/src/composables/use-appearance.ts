import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import type { Ref } from 'vue'
import type { Snapshot } from '@kona/shared/protocol'
import { appearanceRootStyle, appearanceStyle, readAppearance, type AppearanceMode } from '../appearance'
import { workbenchPreferences } from '../workbench-preferences'

export interface AppearanceHost {
  /** Workspace snapshot; a running session keeps the display awake in `running` mode. */
  snapshot: Ref<Snapshot>
  /** Rendered navigation width, exposed to the workspace as a CSS variable. */
  readonly navigationDisplayWidth: number
}

/**
 * Theme and appearance of the shell: persisted theme and appearance, root CSS
 * variables, pointer cursors, zoom factor and the keep-awake policy.
 */
export function useAppearance(host: AppearanceHost) {
  const savedTheme = localStorage.getItem('kona.theme')
  const theme = ref<'system' | 'light' | 'dark'>(savedTheme === 'dark' || savedTheme === 'light' ? savedTheme : 'system')
  watch(theme, value => localStorage.setItem('kona.theme', value))
  const appearance = ref(readAppearance())
  watch(appearance, value => localStorage.setItem('kona.appearance', JSON.stringify(value)), { deep: true })
  const systemColorScheme = window.matchMedia('(prefers-color-scheme: dark)')
  const systemDark = ref(systemColorScheme.matches)
  const effectiveAppearanceMode = computed<AppearanceMode>(() => theme.value === 'system' ? (systemDark.value ? 'dark' : 'light') : theme.value)
  const rootAppearanceStyle = computed(() => appearanceRootStyle(appearance.value))
  const workspaceStyle = computed(() => ({
    '--kona-navigation-width': host.navigationDisplayWidth + 'px',
    ...appearanceStyle(effectiveAppearanceMode.value, appearance.value),
  }))
  const updateSystemAppearance = (event: MediaQueryListEvent) => { systemDark.value = event.matches }
  watch(rootAppearanceStyle, style => {
    for (const [key, value] of Object.entries(style)) document.documentElement.style.setProperty(key, value)
  }, { immediate: true, deep: true })
  watch(() => appearance.value.pointerCursors, enabled => {
    document.documentElement.dataset.pointerCursors = enabled ? 'enabled' : 'disabled'
  }, { immediate: true })
  watch(() => workbenchPreferences.uiZoom, zoom => {
    window.desktop?.setZoomFactor?.(zoom)
  }, { immediate: true })
  watch([theme, effectiveAppearanceMode, () => appearance.value[effectiveAppearanceMode.value].background], ([source, , background]) => {
    document.documentElement.style.backgroundColor = background
    document.body.style.backgroundColor = background
    window.desktop?.setWindowAppearance?.(source, background)
  }, { immediate: true })
  const anySessionRunning = computed(() =>
    host.snapshot.value.sessions.some(s => ['starting', 'running', 'awaiting'].includes(s.state)),
  )
  watch([() => workbenchPreferences.keepAwake, anySessionRunning], ([mode, active]) => {
    window.desktop?.setKeepAwake?.(mode === 'always' || (mode === 'running' && active))
  }, { immediate: true })
  onMounted(() => {
    systemDark.value = systemColorScheme.matches
    systemColorScheme.addEventListener('change', updateSystemAppearance)
  })
  onUnmounted(() => {
    systemColorScheme.removeEventListener('change', updateSystemAppearance)
  })
  return { theme, appearance, effectiveAppearanceMode, workspaceStyle }
}
