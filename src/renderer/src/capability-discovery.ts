import { t } from './i18n'
import type { SkillMarketBundle, SkillMarketItem } from '../../shared/capability-market'

export function githubRepository(raw: string): SkillMarketItem | null {
  let url: URL
  try {
    url = new URL(/^github\.com\//i.test(raw) ? 'https://' + raw : raw)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.hostname !== 'github.com' || url.port || url.username || url.password)
    return null
  const match = /^\/([a-z\d](?:[a-z\d-]*[a-z\d])?)\/([a-z\d_.-]+)\/?$/i.exec(url.pathname)
  if (!match) return null
  const name = match[2]!.replace(/\.git$/i, '')
  if (!name || /^\.+$/.test(name)) return null
  const repository = match[1] + '/' + name
  return {
    key: 'github:' + repository,
    source: 'github',
    id: repository,
    name,
    repository,
    description: '',
    installs: 0,
    stars: null,
  }
}

export function previewSkillFile(bundle: SkillMarketBundle, choice: string) {
  const limit = 64 * 1024
  if (choice === 'body')
    return {
      path: 'SKILL.md',
      text: bundle.text.slice(0, limit),
      note: bundle.text.length > limit ? t('仅显示开头部分。') : '',
    }
  const file = bundle.files[Number(choice)]
  if (!file) return null
  try {
    const encodedLimit = Math.ceil(limit / 3) * 4
    const truncated = file.data.length > encodedLimit
    const bytes = Uint8Array.from(atob(file.data.slice(0, encodedLimit)), (char) => char.charCodeAt(0))
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: truncated })
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text))
      return { path: file.path, text: null, note: t('二进制文件') }
    return { path: file.path, text, note: truncated ? t('仅显示前 64 KiB。') : '' }
  } catch {
    return { path: file.path, text: null, note: t('此文件无法预览为 UTF-8 文本。') }
  }
}
