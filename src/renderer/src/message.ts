import { inject, provide, type InjectionKey } from 'vue'
import { useMessage, type MessageInput, type MessageOptions } from '@buddy-ui/vue'

export interface AppMessageInput extends MessageInput {
  onAction?: () => void
}

export interface AppMessageOptions extends MessageOptions {
  onAction?: () => void
}

export interface AppMessageController {
  open: (input: AppMessageInput) => string
  info: (content: string, options?: AppMessageOptions) => string
  success: (content: string, options?: AppMessageOptions) => string
  warning: (content: string, options?: AppMessageOptions) => string
  error: (content: string, options?: AppMessageOptions) => string
  loading: (content: string, options?: AppMessageOptions) => string
  dismiss: (id: string) => void
  clear: () => void
}

const appMessageKey: InjectionKey<AppMessageController> = Symbol('kona-app-message')

export function provideAppMessage() {
  const message = useMessage({ maxCount: 4 })
  const actions = new Map<string, () => void>()

  function open(input: AppMessageInput): string {
    const { onAction, ...rest } = input
    const id = message.open(rest)
    if (onAction) actions.set(id, onAction)
    else actions.delete(id)
    return id
  }

  function toneMethod(tone: 'info' | 'success' | 'warning' | 'error' | 'loading') {
    return (content: string, options?: AppMessageOptions): string =>
      open({ ...options, content, tone })
  }

  function dismiss(id: string) {
    actions.delete(id)
    message.dismiss(id)
  }

  function clear() {
    actions.clear()
    message.clear()
  }

  function triggerAction(id: string) {
    const fn = actions.get(id)
    actions.delete(id)
    message.dismiss(id)
    fn?.()
  }

  const controller: AppMessageController = {
    open,
    info: toneMethod('info'),
    success: toneMethod('success'),
    warning: toneMethod('warning'),
    error: toneMethod('error'),
    loading: toneMethod('loading'),
    dismiss,
    clear,
  }
  provide(appMessageKey, controller)
  return {
    items: message.items,
    ...controller,
    triggerAction,
  }
}

export function useAppMessage(): AppMessageController {
  return inject(appMessageKey, {
    open: () => '',
    info: () => '',
    success: () => '',
    warning: () => '',
    error: () => '',
    loading: () => '',
    dismiss: () => {},
    clear: () => {},
  })
}
