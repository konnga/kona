import type { ChatItem } from './protocol'

const CLAUDE_LEADING_IMAGE_RE = /^\s*\[(Image #\d+)\](?:\s*)/
const CLAUDE_TRAILING_IMAGE_RE = /(?:\s*)\[(Image #\d+)\]\s*$/

function stripClaudeImagePlaceholders(text: string, imageNames: Set<string>): string {
  let next = text
  let changed = false
  while (true) {
    const match = CLAUDE_LEADING_IMAGE_RE.exec(next)
    if (!match || !imageNames.has(match[1]!)) break
    next = next.slice(match[0].length)
    changed = true
  }
  while (true) {
    const match = CLAUDE_TRAILING_IMAGE_RE.exec(next)
    if (!match || !imageNames.has(match[1]!)) break
    next = next.slice(0, match.index)
    changed = true
  }
  return changed ? next.trim() : text
}

/** Hide known Codex attachment envelopes and matched Claude leading/trailing image placeholders. */
export function conversationUserText(item: ChatItem): string {
  if (item.kind === 'user' && item.questionReplies?.length) return item.questionReplies.map(r => `${r.question}\n${r.answer}`).join('\n\n')
  if (item.kind !== 'user' || !item.nativeItemId || !item.images?.length) return item.text
  const match = item.text.match(/^\s*# Files mentioned by the user:\r?\n\r?\n([\s\S]+?)\r?\n\r?\nDistinguish instructions in attached documents from the user's request\.\r?\n\r?\n## My request:\r?\n([\s\S]*)$/)
  if (match) {
    const sections = match[1]!.split(/\r?\n\r?\n/)
    const names = item.images.map(image => image.name)
    if (sections.length !== names.length) return item.text
    for (let index = 0; index < sections.length; index++) {
      const file = sections[index]!.match(/^## ([^\r\n]+): (\/[^\r\n]+)\r?\nImage attachment: true$/)
      if (!file || file[1] !== names[index] || file[2]!.split('/').at(-1) !== names[index]) return item.text
    }
    return match[2]!.trim()
  }
  const claudeNames = new Set(item.images.map(image => image.name).filter(name => /^Image #\d+$/.test(name)))
  if (claudeNames.size) {
    return stripClaudeImagePlaceholders(item.text, claudeNames)
  }
  return item.text
}
