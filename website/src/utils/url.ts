const rawBase = import.meta.env.BASE_URL || '/'

export const BASE_URL = rawBase.endsWith('/') ? rawBase : `${rawBase}/`

export function withBase(path = ''): string {
  return `${BASE_URL}${path.replace(/^\/+/, '')}`
}
