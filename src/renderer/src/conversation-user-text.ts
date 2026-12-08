import type { ChatItem } from '../../shared/protocol'

/** Hide only the known Codex attachment envelope, with every image matched to a structured reference. */
export function conversationUserText(item: ChatItem): string {
  if (item.kind === 'user' && item.questionReplies?.length) return item.questionReplies.map(r => `${r.question}\n${r.answer}`).join('\n\n')
  if (item.kind !== 'user' || !item.nativeItemId || !item.images?.length) return item.text
  const match = item.text.match(/^\s*# Files mentioned by the user:\r?\n\r?\n([\s\S]+?)\r?\n\r?\nDistinguish instructions in attached documents from the user's request\.\r?\n\r?\n## My request:\r?\n([\s\S]*)$/)
  if (!match) return item.text
  const sections = match[1]!.split(/\r?\n\r?\n/)
  const names = item.images.map(image => image.name)
  if (sections.length !== names.length) return item.text
  for (let index = 0; index < sections.length; index++) {
    const file = sections[index]!.match(/^## ([^\r\n]+): (\/[^\r\n]+)\r?\nImage attachment: true$/)
    if (!file || file[1] !== names[index] || file[2]!.split('/').at(-1) !== names[index]) return item.text
  }
  return match[2]!.trim()
}
