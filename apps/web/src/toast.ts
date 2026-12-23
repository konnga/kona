import { inject, provide, type InjectionKey } from 'vue'
import type { MessageTone, ToastInput } from '@buddy-ui/vue'
import type { AppMessageController } from './message'

export interface AppToastInput extends ToastInput {
  onAction?: () => void
}

export interface AppToastController {
  notify: (input: AppToastInput) => string
  dismiss: (id: string) => void
  clear: () => void
}

const appToastKey: InjectionKey<AppToastController> = Symbol('kona-app-toast')

function mapToastTone(tone: ToastInput['tone']): MessageTone {
  if (tone === 'success' || tone === 'error') return tone
  return 'info'
}

/** Routes all legacy toast notifications through the unified top-center BMessage bar. */
export function provideAppToast(message: AppMessageController) {
  function notify(input: AppToastInput): string {
    const title = input.title?.trim() ?? ''
    const description = input.description?.trim() ?? ''
    const content = title && description ? `${title}：${description}` : title || description
    if (!content) return ''
    return message.open({
      ...(input.id ? { id: input.id } : {}),
      content,
      tone: mapToastTone(input.tone),
      ...(input.duration !== undefined ? { duration: input.duration } : {}),
      ...(input.action?.label ? { action: input.action } : {}),
      ...(input.onAction ? { onAction: input.onAction } : {}),
      ...(input.tone === 'error' ? { closable: true } : {}),
    })
  }

  const controller: AppToastController = {
    notify,
    dismiss: message.dismiss,
    clear: message.clear,
  }
  provide(appToastKey, controller)
  return controller
}

export function useAppToast(): AppToastController {
  return inject(appToastKey, {
    notify: () => '',
    dismiss: () => {},
    clear: () => {},
  })
}
