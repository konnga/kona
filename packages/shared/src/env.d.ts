// Minimal standard runtime globals shared by both Node 22+ and modern browsers (WHATWG / WinterCG).
// Keeps @kona/shared strictly isomorphic without exposing DOM (window/document) or Node (fs/process) APIs.
interface URLSearchParams {
  get(name: string): string | null
  has(name: string): boolean
  forEach(callbackfn: (value: string, key: string, parent: URLSearchParams) => void): void
  entries(): IterableIterator<[string, string]>
  keys(): IterableIterator<string>
  values(): IterableIterator<string>
  [Symbol.iterator](): IterableIterator<[string, string]>
  toString(): string
}

interface URL {
  hash: string
  host: string
  hostname: string
  href: string
  readonly origin: string
  password: string
  pathname: string
  port: string
  protocol: string
  search: string
  readonly searchParams: URLSearchParams
  username: string
  toString(): string
  toJSON(): string
}

declare var URL: {
  prototype: URL
  new (url: string | URL, base?: string | URL): URL
  canParse?(url: string | URL, base?: string): boolean
}

declare function structuredClone<T>(value: T): T
