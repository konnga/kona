import { isAbsolute, resolve } from 'node:path'

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Absolute path of a linked local image. Other schemes and control characters never name a file. */
export function linkedImageTarget(cwd: string, href: string): string | null {
  if (!href || href.length > 4096 || href.startsWith('//') || /[\x00-\x1f\x7f\\]/.test(href) || /^[a-z][a-z\d+.-]*:/i.test(href)) return null
  return resolve(cwd, href)
}

/** The Markdown source must link to exactly this path as a link, image, reference definition or image tag; prose mentions do not count. */
export function linksToImage(text: string, href: string): boolean {
  if (typeof text !== 'string' || !href || href.length > 4096) return false
  let encoded: string
  try { encoded = encodeURI(href) } catch { return false }
  const forms = [href, encoded, ...(isAbsolute(href) ? [`file://${href}`, `file://${encoded}`] : [])]
  return [...new Set(forms)].some(form => {
    const target = escapeRegExp(form)
    return new RegExp(`\\]\\(\\s*<?${target}(?=$|[\\s)>#"])`).test(text)
      || new RegExp(`^\\s{0,3}\\[[^\\]\\n]+\\]:\\s*<?${target}(?=$|[\\s>])`, 'm').test(text)
      || new RegExp(`<[iI][mM][gG]\\s[^>]*?\\b[sS][rR][cC]\\s*=\\s*["']${target}(?=$|["'\\s>])`).test(text)
  })
}
