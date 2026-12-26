import { inject, provide, type InjectionKey } from 'vue'
import { useMessage, type MessageInput, type MessageOptions } from '@buddy-ui/vue'

export type AppMessageActionTone = 'default' | 'primary' | 'danger'

export interface AppMessageAction {
  id: string
  label: string
  altText?: string
  tone?: AppMessageActionTone
  disabled?: boolean
  keepOpen?: boolean
  onClick?: () => void
}

export interface AppMessageInput extends MessageInput {
  description?: string
  actions?: readonly AppMessageAction[]
  onAction?: () => void
  onDismiss?: () => void
}

export interface AppMessageOptions extends MessageOptions {
  description?: string
  actions?: readonly AppMessageAction[]
  onAction?: () => void
  onDismiss?: () => void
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
  const actionHandlers = new Map<string, Map<string, { onClick?: (() => void) | undefined; keepOpen?: boolean | undefined }>>()
  const dismissHandlers = new Map<string, () => void>()

  function cleanupHandlers(id: string) {
    actions.delete(id)
    actionHandlers.delete(id)
    dismissHandlers.delete(id)
  }

  function open(input: AppMessageInput): string {
    const { onAction, onDismiss, actions: actionList, ...rest } = input
    const normalizedActions = actionList?.map(({ onClick: _onClick, ...action }) => action)
    const id = message.open({
      ...rest,
      ...(normalizedActions?.length ? { actions: normalizedActions } : {}),
    } as MessageInput)
    if (onAction) actions.set(id, onAction)
    else actions.delete(id)
    if (onDismiss) dismissHandlers.set(id, onDismiss)
    else dismissHandlers.delete(id)
    if (actionList?.length) {
      actionHandlers.set(
        id,
        new Map(actionList.map(entry => [entry.id, { onClick: entry.onClick, keepOpen: entry.keepOpen }])),
      )
    } else {
      actionHandlers.delete(id)
    }
    return id
  }

  function toneMethod(tone: 'info' | 'success' | 'warning' | 'error' | 'loading') {
    return (content: string, options?: AppMessageOptions): string =>
      open({ ...options, content, tone })
  }

  function dismiss(id: string) {
    cleanupHandlers(id)
    message.dismiss(id)
  }

  function handleDismiss(id: string) {
    const onDismiss = dismissHandlers.get(id)
    cleanupHandlers(id)
    message.dismiss(id)
    onDismiss?.()
  }

  function clear() {
    actions.clear()
    actionHandlers.clear()
    dismissHandlers.clear()
    message.clear()
  }

  function triggerAction(id: string, actionId?: string) {
    if (actionId !== undefined) {
      const handler = actionHandlers.get(id)?.get(actionId)
      if (!handler?.keepOpen) {
        cleanupHandlers(id)
        message.dismiss(id)
      }
      handler?.onClick?.()
      return
    }
    const fn = actions.get(id)
    cleanupHandlers(id)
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
    handleDismiss,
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
