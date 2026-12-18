import type { LocaleId } from '../types'
import { messages as en } from './en'
import { messages as zhTW } from './zh-TW'
import { messages as ja } from './ja'
import { messages as ko } from './ko'

export const MESSAGE_CATALOGS: Record<Exclude<LocaleId, 'zh-CN'>, Record<string, string>> = {
  en,
  'zh-TW': zhTW,
  ja,
  ko,
}
