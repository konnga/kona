import { computed, ref } from 'vue'
import {
  DEFAULT_APP_UPDATE_PREFERENCES,
  type AppUpdatePreferences,
  type AppUpdateState,
} from '../../../shared/app-update'

declare const __KONA_APP_VERSION__: string

const DISMISSED_VERSION_KEY = 'kona.appUpdate.dismissedVersion'

function readDismissedVersion(): string {
  try {
    return localStorage.getItem(DISMISSED_VERSION_KEY) ?? ''
  } catch {
    return ''
  }
}

function writeDismissedVersion(version: string): void {
  try {
    if (version) localStorage.setItem(DISMISSED_VERSION_KEY, version)
    else localStorage.removeItem(DISMISSED_VERSION_KEY)
  } catch {
    // Ignore storage errors in restricted contexts.
  }
}

const state = ref<AppUpdateState>({
  currentVersion: typeof __KONA_APP_VERSION__ === 'string' ? __KONA_APP_VERSION__ : '0.0.0',
  mode: 'manual',
  phase: 'idle',
  silentDownload: false,
  availableVersion: null,
  releaseName: null,
  releaseNotes: null,
  releaseDate: null,
  releaseUrl: null,
  downloadUrl: null,
  assetName: null,
  downloadedFilePath: null,
  progress: null,
  checkedAt: null,
  error: null,
  preferences: { ...DEFAULT_APP_UPDATE_PREFERENCES },
})

const dismissedVersion = ref(readDismissedVersion())
let subscribed = false

function applyState(next: AppUpdateState): void {
  state.value = next
}

function ensureSubscribed(): void {
  if (subscribed) return
  subscribed = true
  const bridge = window.desktop
  if (!bridge?.appUpdateState) return
  void bridge.appUpdateState().then(applyState).catch(() => {})
  bridge.onAppUpdateChange?.(applyState)
}

export function useAppUpdate() {
  ensureSubscribed()

  const hasUpdate = computed(() =>
    Boolean(state.value.availableVersion) && ['available', 'downloading', 'downloaded'].includes(state.value.phase),
  )

  const bannerVisible = computed(() => {
    if (!hasUpdate.value) return false
    if (state.value.phase === 'downloading') return !state.value.silentDownload
    if (state.value.phase === 'downloaded') return state.value.availableVersion !== dismissedVersion.value
    return Boolean(state.value.availableVersion && state.value.availableVersion !== dismissedVersion.value)
  })

  function dismissBanner(): void {
    if (state.value.availableVersion) {
      dismissedVersion.value = state.value.availableVersion
      writeDismissedVersion(state.value.availableVersion)
    }
  }

  async function checkForUpdate(manual = true): Promise<AppUpdateState | null> {
    const bridge = window.desktop
    if (!bridge?.checkForAppUpdate) return null
    const next = await bridge.checkForAppUpdate({ manual })
    applyState(next)
    if (manual && next.availableVersion && dismissedVersion.value === next.availableVersion) {
      dismissedVersion.value = ''
      writeDismissedVersion('')
    }
    return next
  }

  async function downloadUpdate(): Promise<AppUpdateState | null> {
    const bridge = window.desktop
    if (!bridge?.downloadAppUpdate) return null
    const next = await bridge.downloadAppUpdate()
    applyState(next)
    return next
  }

  async function installUpdate(): Promise<void> {
    await window.desktop?.installAppUpdate?.()
  }

  async function openRelease(): Promise<void> {
    await window.desktop?.openAppUpdateRelease?.()
  }

  async function setPreferences(patch: Partial<AppUpdatePreferences>): Promise<AppUpdateState | null> {
    const bridge = window.desktop
    if (!bridge?.setAppUpdatePreferences) return null
    const next = await bridge.setAppUpdatePreferences(patch)
    applyState(next)
    return next
  }

  return {
    state,
    hasUpdate,
    bannerVisible,
    dismissBanner,
    checkForUpdate,
    downloadUpdate,
    installUpdate,
    openRelease,
    setPreferences,
  }
}
