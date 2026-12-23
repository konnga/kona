import { ref } from 'vue'
import {
  DEFAULT_PLATFORM_SETTINGS,
  type BudgetStatus,
  type PlatformSettings,
} from '@kona/shared/platform-governance'

export const platformSettingsState = ref<PlatformSettings>(structuredClone(DEFAULT_PLATFORM_SETTINGS))
export const platformBudgetState = ref<BudgetStatus | null>(null)
export const platformSettingsLoaded = ref(false)
export const platformSettingsSaving = ref(false)

export async function refreshPlatformSettings(): Promise<PlatformSettings> {
  if (!window.desktop?.platformSettings) return platformSettingsState.value
  try {
    const next = await window.desktop.platformSettings()
    platformSettingsState.value = next
    platformSettingsLoaded.value = true
    return next
  } catch {
    return platformSettingsState.value
  }
}

export async function savePlatformSettings(next: PlatformSettings): Promise<PlatformSettings> {
  if (!window.desktop?.savePlatformSettings) return next
  platformSettingsSaving.value = true
  try {
    const saved = await window.desktop.savePlatformSettings(next)
    platformSettingsState.value = saved
    platformSettingsLoaded.value = true
    return saved
  } finally {
    platformSettingsSaving.value = false
  }
}

export async function refreshPlatformBudget(): Promise<BudgetStatus | null> {
  if (!window.desktop?.platformBudgetStatus) return null
  try {
    const status = await window.desktop.platformBudgetStatus()
    platformBudgetState.value = status
    return status
  } catch {
    return null
  }
}
