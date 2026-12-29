import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

export type ThemePreference = 'system' | 'light' | 'dark'

export function useSiteTheme() {
  const themeMode = ref<ThemePreference>('system')
  const systemDark = ref(false)
  const resolvedTheme = computed<'light' | 'dark'>(() => themeMode.value === 'system' ? (systemDark.value ? 'dark' : 'light') : themeMode.value)
  let media: MediaQueryList | undefined

  function applyTheme() {
    if (themeMode.value === 'system') document.documentElement.removeAttribute('data-theme')
    else document.documentElement.setAttribute('data-theme', themeMode.value)
    try {
      if (themeMode.value === 'system') localStorage.removeItem('kona-site-theme')
      else localStorage.setItem('kona-site-theme', themeMode.value)
    } catch {}
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (meta) meta.content = resolvedTheme.value === 'dark' ? '#110f0d' : '#f6f2ea'
  }

  function cycleTheme() {
    const order: Record<ThemePreference, ThemePreference> = { system: 'light', light: 'dark', dark: 'system' }
    themeMode.value = order[themeMode.value]
    applyTheme()
  }

  function onMediaChange(event: MediaQueryListEvent) {
    systemDark.value = event.matches
    if (themeMode.value === 'system') applyTheme()
  }

  onMounted(() => {
    media = window.matchMedia('(prefers-color-scheme: dark)')
    systemDark.value = media.matches
    try {
      const saved = localStorage.getItem('kona-site-theme')
      themeMode.value = saved === 'light' || saved === 'dark' ? saved : 'system'
    } catch {}
    applyTheme()
    media.addEventListener('change', onMediaChange)
  })
  onBeforeUnmount(() => media?.removeEventListener('change', onMediaChange))
  return { themeMode, resolvedTheme, cycleTheme }
}
