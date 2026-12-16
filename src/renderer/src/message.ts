import { inject, provide, type InjectionKey } from 'vue'
import { useMessage, type MessageInput, type MessageOptions } from '@buddy-ui/vue'

export interface AppMessageController {
  open: (input: MessageInput) => string
  info: (content: string, options?: MessageOptions) => string
  success: (content: string, options?: MessageOptions) => string
  warning: (content: string, options?: MessageOptions) => string
  error: (content: string, options?: MessageOptions) => string
  loading: (content: string, options?: MessageOptions) => string
  dismiss: (id: string) => void
  clear: () => void
}

const appMessageKey: InjectionKey<AppMessageController> = Symbol('kona-app-message')

export function provideAppMessage() {
  const message = useMessage({ maxCount: 4 })
  const controller: AppMessageController = {
    open: message.open,
    info: message.info,
    success: message.success,
    warning: message.warning,
    error: message.error,
    loading: message.loading,
    dismiss: message.dismiss,
    clear: message.clear,
  }
  provide(appMessageKey, controller)
  return {
    items: message.items,
    ...controller,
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
