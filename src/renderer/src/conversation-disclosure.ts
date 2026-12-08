import { computed, inject, reactive, ref, watch, type InjectionKey, type Ref } from 'vue'

export const conversationDisclosureKey: InjectionKey<Ref<string>> = Symbol('conversation-disclosure')
export const conversationExpandedKey: InjectionKey<Ref<boolean>> = Symbol('conversation-expanded')
const scopes = reactive(new Map<string, Set<string>>())

/** Window-only view preferences; search and record view never overwrite the user's choices. */
export function useConversationDisclosure(key: () => string) {
  const scope = inject(conversationDisclosureKey, undefined)
  const forced = inject(conversationExpandedKey, undefined)
  const temporary = ref(true)
  watch(() => forced?.value, () => { temporary.value = true })
  return computed({
    get: () => forced?.value ? temporary.value : scopes.get(scope?.value ?? '')?.has(key()) || false,
    set: (open: boolean) => {
      if (forced?.value) { temporary.value = open; return }
      const id = scope?.value ?? ''
      let entries = scopes.get(id)
      if (!entries) {
        if (scopes.size >= 100) scopes.delete(scopes.keys().next().value!)
        scopes.set(id, new Set()); entries = scopes.get(id)!
      }
      if (open) entries.add(key()); else entries.delete(key())
    },
  })
}
