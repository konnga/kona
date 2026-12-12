import { inject, provide, type InjectionKey } from 'vue'
import { useToast, type ToastInput } from '@buddy-ui/vue'

export interface AppToastInput extends ToastInput {
  onAction?: () => void
}

export interface AppToastController {
  notify: (input: AppToastInput) => string
  dismiss: (id: string) => void
  clear: () => void
}

const appToastKey: InjectionKey<AppToastController> = Symbol('kona-app-toast')

export function provideAppToast() {
  const toast = useToast()
  const actions = new Map<string, () => void>()

  function notify(input: AppToastInput): string {
    const { onAction, ...rest } = input
    const id = toast.notify(rest)
    if (onAction) actions.set(id, onAction)
    else actions.delete(id)
    return id
  }

  function dismiss(id: string) {
    actions.delete(id)
    toast.dismiss(id)
  }

  function clear() {
    actions.clear()
    toast.clear()
  }

  function triggerAction(id: string) {
    const fn = actions.get(id)
    actions.delete(id)
    toast.dismiss(id)
    fn?.()
  }

  const controller: AppToastController = { notify, dismiss, clear }
  provide(appToastKey, controller)
  return {
    items: toast.items,
    notify,
    dismiss,
    clear,
    triggerAction,
  }
}

export function useAppToast(): AppToastController {
  return inject(appToastKey, {
    notify: () => '',
    dismiss: () => {},
    clear: () => {},
  })
}
