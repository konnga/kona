import { computed, inject, reactive, ref, watch, type InjectionKey, type Ref } from 'vue'

export const conversationDisclosureKey: InjectionKey<Ref<string>> = Symbol('conversation-disclosure')
export const conversationExpandedKey: InjectionKey<Ref<boolean>> = Symbol('conversation-expanded')
const scopes = reactive(new Map<string, Map<string, boolean>>())

export function hasExpandedConversationDisclosure(scope: string, keys: readonly string[]): boolean {
  const entries = scopes.get(scope)
  if (!entries?.size) return false
  return keys.some(key => entries.get(key) === true)
}

/** Window-only view preferences; search and record view never overwrite the user's choices. */
export function useConversationDisclosure(key: () => string, defaultOpen?: () => boolean) {
  const scope = inject(conversationDisclosureKey, undefined)
  const forced = inject(conversationExpandedKey, undefined)
  const temporary = ref(true)
  watch(() => forced?.value, () => { temporary.value = true })
  return computed({
    get: () => {
      if (forced?.value) return temporary.value
      const saved = scopes.get(scope?.value ?? '')?.get(key())
      return saved !== undefined ? saved : defaultOpen?.() ?? false
    },
    set: (open: boolean) => {
      if (forced?.value) { temporary.value = open; return }
      const id = scope?.value ?? ''
      let entries = scopes.get(id)
      if (!entries) {
        if (scopes.size >= 100) scopes.delete(scopes.keys().next().value!)
        scopes.set(id, new Map()); entries = scopes.get(id)!
      }
      entries.set(key(), open)
    },
  })
}
