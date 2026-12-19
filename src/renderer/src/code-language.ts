import type { LanguageSupport, StreamParser } from '@codemirror/language'

const LANGUAGE_LABELS: Record<string, string> = {
  js: 'JavaScript', javascript: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript',
  jsx: 'JSX', ts: 'TypeScript', typescript: 'TypeScript', mts: 'TypeScript', cts: 'TypeScript', tsx: 'TSX',
  json: 'JSON', jsonc: 'JSONC', json5: 'JSON5', jsonl: 'JSONL', ndjson: 'NDJSON',
  html: 'HTML', htm: 'HTML', xhtml: 'HTML', xml: 'XML', xsl: 'XML', xsd: 'XML', plist: 'XML', svg: 'SVG', vue: 'Vue',
  css: 'CSS', scss: 'SCSS', sass: 'Sass', less: 'Less', styl: 'Stylus', stylus: 'Stylus',
  md: 'Markdown', markdown: 'Markdown', mdx: 'MDX',
  py: 'Python', pyw: 'Python', pyi: 'Python', python: 'Python',
  rs: 'Rust', rust: 'Rust',
  yaml: 'YAML', yml: 'YAML', toml: 'TOML',
  sh: 'Shell', bash: 'Bash', zsh: 'Zsh', ksh: 'Shell', fish: 'Shell', shell: 'Shell', shellscript: 'Shell',
  ps1: 'PowerShell', psm1: 'PowerShell', psd1: 'PowerShell', powershell: 'PowerShell', pwsh: 'PowerShell',
  sql: 'SQL', mysql: 'MySQL', pgsql: 'PostgreSQL', postgres: 'PostgreSQL', postgresql: 'PostgreSQL', sqlite: 'SQLite',
  go: 'Go', golang: 'Go', java: 'Java', kt: 'Kotlin', kts: 'Kotlin', kotlin: 'Kotlin', scala: 'Scala', groovy: 'Groovy', gradle: 'Gradle',
  c: 'C', cpp: 'C++', 'c++': 'C++', cc: 'C++', cxx: 'C++', h: 'C/C++', hpp: 'C++', hh: 'C++', hxx: 'C++',
  m: 'Objective-C', mm: 'Objective-C++', objc: 'Objective-C',
  cs: 'C#', csharp: 'C#', dart: 'Dart',
  swift: 'Swift', rb: 'Ruby', ruby: 'Ruby', php: 'PHP', lua: 'Lua', pl: 'Perl', pm: 'Perl', perl: 'Perl',
  hs: 'Haskell', haskell: 'Haskell', erl: 'Erlang', erlang: 'Erlang', clj: 'Clojure', cljs: 'Clojure', clojure: 'Clojure',
  r: 'R', jl: 'Julia', julia: 'Julia', elm: 'Elm', scm: 'Scheme', lisp: 'Common Lisp',
  d: 'D', coffee: 'CoffeeScript', cr: 'Crystal', hx: 'Haxe', tcl: 'Tcl',
  f: 'Fortran', f90: 'Fortran', fortran: 'Fortran', pas: 'Pascal', pascal: 'Pascal',
  v: 'Verilog', sv: 'SystemVerilog', verilog: 'Verilog', vhd: 'VHDL', vhdl: 'VHDL',
  glsl: 'GLSL', hlsl: 'HLSL', wgsl: 'WGSL', frag: 'GLSL', vert: 'GLSL',
  tex: 'LaTeX', latex: 'LaTeX',
  diff: 'Diff', patch: 'Diff',
  dockerfile: 'Dockerfile', docker: 'Dockerfile', containerfile: 'Dockerfile',
  cmake: 'CMake', makefile: 'Makefile', make: 'Makefile', mk: 'Makefile',
  nginx: 'Nginx', proto: 'Protobuf', protobuf: 'Protobuf',
  ini: 'INI', env: 'Env', properties: 'Properties', conf: 'Config', cfg: 'Config', editorconfig: 'EditorConfig', gitignore: 'Git Ignore',
  pug: 'Pug', jade: 'Pug', jinja: 'Jinja', jinja2: 'Jinja', j2: 'Jinja',
  http: 'HTTP', rest: 'HTTP',
  graphql: 'GraphQL', gql: 'GraphQL',
  text: 'Plain Text', txt: 'Plain Text', plaintext: 'Plain Text',
}

export function formatCodeLanguage(language: string): string {
  const trimmed = language.trim()
  if (!trimmed) return ''
  const token = trimmed.split(/\s+/)[0] ?? ''
  return LANGUAGE_LABELS[token.toLowerCase()] ?? trimmed.slice(0, 60)
}

export type CodeLanguageKey =
  | 'js' | 'jsx' | 'ts' | 'tsx'
  | 'json' | 'vue' | 'html' | 'xml' | 'css' | 'scss' | 'sass' | 'less' | 'stylus' | 'pug' | 'jinja2'
  | 'markdown' | 'yaml' | 'toml' | 'properties'
  | 'shell' | 'powershell' | 'python' | 'ruby' | 'php' | 'lua' | 'perl' | 'tcl'
  | 'rust' | 'go' | 'c' | 'cpp' | 'objc' | 'objcpp' | 'java' | 'csharp' | 'kotlin' | 'scala' | 'groovy' | 'swift' | 'dart' | 'd' | 'shader'
  | 'sql' | 'mysql' | 'pgsql' | 'sqlite' | 'mssql' | 'plsql' | 'gql'
  | 'dockerfile' | 'cmake' | 'nginx' | 'protobuf' | 'diff' | 'http'
  | 'haskell' | 'erlang' | 'clojure' | 'r' | 'julia' | 'elm' | 'scheme' | 'commonlisp' | 'coffeescript' | 'crystal' | 'haxe' | 'fortran' | 'pascal' | 'verilog' | 'vhdl' | 'stex'

async function wrapLegacy(load: () => Promise<StreamParser<unknown>>): Promise<LanguageSupport> {
  const [{ LanguageSupport, StreamLanguage }, parser] = await Promise.all([
    import('@codemirror/language'),
    load(),
  ])
  return new LanguageSupport(StreamLanguage.define(parser))
}

const LANGUAGE_LOADERS: Record<CodeLanguageKey, () => Promise<LanguageSupport>> = {
  js: () => import('@codemirror/lang-javascript').then(m => m.javascript()),
  jsx: () => import('@codemirror/lang-javascript').then(m => m.javascript({ jsx: true })),
  ts: () => import('@codemirror/lang-javascript').then(m => m.javascript({ typescript: true })),
  tsx: () => import('@codemirror/lang-javascript').then(m => m.javascript({ typescript: true, jsx: true })),
  json: () => import('@codemirror/lang-json').then(m => m.json()),
  vue: () => import('@codemirror/lang-vue').then(m => m.vue()),
  html: () => import('@codemirror/lang-html').then(m => m.html()),
  xml: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/xml').then(m => m.xml)),
  css: () => import('@codemirror/lang-css').then(m => m.css()),
  scss: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/css').then(m => m.sCSS)),
  sass: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/sass').then(m => m.sass)),
  less: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/css').then(m => m.less)),
  stylus: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/stylus').then(m => m.stylus)),
  pug: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/pug').then(m => m.pug)),
  jinja2: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/jinja2').then(m => m.jinja2)),
  markdown: () => import('@codemirror/lang-markdown').then(m => m.markdown()),
  yaml: () => import('@codemirror/lang-yaml').then(m => m.yaml()),
  toml: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/toml').then(m => m.toml)),
  properties: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/properties').then(m => m.properties)),
  shell: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/shell').then(m => m.shell)),
  powershell: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/powershell').then(m => m.powerShell)),
  python: () => import('@codemirror/lang-python').then(m => m.python()),
  ruby: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/ruby').then(m => m.ruby)),
  php: () => import('@codemirror/lang-php').then(m => m.php()),
  lua: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/lua').then(m => m.lua)),
  perl: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/perl').then(m => m.perl)),
  tcl: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/tcl').then(m => m.tcl)),
  rust: () => import('@codemirror/lang-rust').then(m => m.rust()),
  go: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/go').then(m => m.go)),
  c: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/clike').then(m => m.c)),
  cpp: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/clike').then(m => m.cpp)),
  objc: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/clike').then(m => m.objectiveC)),
  objcpp: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/clike').then(m => m.objectiveCpp)),
  java: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/clike').then(m => m.java)),
  csharp: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/clike').then(m => m.csharp)),
  kotlin: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/clike').then(m => m.kotlin)),
  scala: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/clike').then(m => m.scala)),
  groovy: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/groovy').then(m => m.groovy)),
  swift: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/swift').then(m => m.swift)),
  dart: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/clike').then(m => m.dart)),
  d: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/d').then(m => m.d)),
  shader: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/clike').then(m => m.shader)),
  sql: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/sql').then(m => m.standardSQL)),
  mysql: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/sql').then(m => m.mySQL)),
  pgsql: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/sql').then(m => m.pgSQL)),
  sqlite: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/sql').then(m => m.sqlite)),
  mssql: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/sql').then(m => m.msSQL)),
  plsql: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/sql').then(m => m.plSQL)),
  gql: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/sql').then(m => m.gql)),
  dockerfile: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/dockerfile').then(m => m.dockerFile)),
  cmake: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/cmake').then(m => m.cmake)),
  nginx: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/nginx').then(m => m.nginx)),
  protobuf: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/protobuf').then(m => m.protobuf)),
  diff: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/diff').then(m => m.diff)),
  http: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/http').then(m => m.http)),
  haskell: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/haskell').then(m => m.haskell)),
  erlang: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/erlang').then(m => m.erlang)),
  clojure: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/clojure').then(m => m.clojure)),
  r: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/r').then(m => m.r)),
  julia: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/julia').then(m => m.julia)),
  elm: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/elm').then(m => m.elm)),
  scheme: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/scheme').then(m => m.scheme)),
  commonlisp: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/commonlisp').then(m => m.commonLisp)),
  coffeescript: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/coffeescript').then(m => m.coffeeScript)),
  crystal: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/crystal').then(m => m.crystal)),
  haxe: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/haxe').then(m => m.haxe)),
  fortran: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/fortran').then(m => m.fortran)),
  pascal: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/pascal').then(m => m.pascal)),
  verilog: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/verilog').then(m => m.verilog)),
  vhdl: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/vhdl').then(m => m.vhdl)),
  stex: () => wrapLegacy(() => import('@codemirror/legacy-modes/mode/stex').then(m => m.stex)),
}

const loadedLanguages = new Map<CodeLanguageKey, LanguageSupport>()
const loadingLanguages = new Map<CodeLanguageKey, Promise<LanguageSupport | undefined>>()

const SHELL_BASENAMES = new Set([
  '.bashrc', '.bash_profile', '.bash_login', '.bash_logout', '.bash_aliases',
  '.zshrc', '.zprofile', '.zshenv', '.zlogin', '.zlogout',
  '.profile', '.shrc', '.kshrc',
  'bashrc', 'zshrc', 'profile', 'pkgbuild', 'apkbuild',
])

const PROPERTIES_BASENAMES = new Set([
  '.env', '.gitignore', '.gitattributes', '.gitmodules', '.gitconfig',
  '.dockerignore', '.npmignore', '.eslintignore', '.prettierignore',
  '.editorconfig', '.npmrc', '.yarnrc', '.nvmrc', '.flake8', '.pylintrc',
  'procfile', 'hosts',
])

const RUBY_BASENAMES = new Set([
  'gemfile', 'rakefile', 'podfile', 'fastfile', 'appfile', 'matchfile',
  'deliverfile', 'gymfile', 'scanfile', 'snapfile', 'vagrantfile', 'brewfile', 'guardfile',
])

const GROOVY_BASENAMES = new Set(['jenkinsfile'])

function detectShebangLanguageKey(text?: string): CodeLanguageKey | undefined {
  if (!text) return undefined
  const firstLine = text.slice(0, 200).split(/\r?\n/, 1)[0]?.trim() ?? ''
  if (!firstLine.startsWith('#!')) return undefined
  const lower = firstLine.toLowerCase()
  if (/\b(?:ba|z|k|da|a|c|tc|fi)?sh\b/.test(lower)) return 'shell'
  if (/\bpython\d*(?:\.\d+)?\b/.test(lower)) return 'python'
  if (/\b(?:node|nodejs|deno|bun|tsx|ts-node)\b/.test(lower)) return /\b(?:tsx|ts-node|deno|bun)\b/.test(lower) ? 'ts' : 'js'
  if (/\bruby\b/.test(lower)) return 'ruby'
  if (/\bperl\b/.test(lower)) return 'perl'
  if (/\bphp\b/.test(lower)) return 'php'
  if (/\blua\b/.test(lower)) return 'lua'
  if (/\bpwsh\b|\bpowershell\b/.test(lower)) return 'powershell'
  return undefined
}

export function resolveCodeLanguageKey(name: string, content?: string): CodeLanguageKey | undefined {
  const trimmed = name.trim()
  if (!trimmed) return detectShebangLanguageKey(content)

  const base = (trimmed.split(/[\\/]/).at(-1) ?? trimmed).toLowerCase()

  if (base === 'dockerfile' || base === 'containerfile' || base.startsWith('dockerfile.') || base.endsWith('.dockerfile')) {
    return 'dockerfile'
  }
  if (base === 'cmakelists.txt') return 'cmake'
  if (base === 'makefile' || base === 'gnumakefile' || base.startsWith('makefile.')) return 'shell'
  if (base === 'nginx.conf') return 'nginx'
  if (base.startsWith('.env.') || PROPERTIES_BASENAMES.has(base)) return 'properties'
  if (SHELL_BASENAMES.has(base)) return 'shell'
  if (RUBY_BASENAMES.has(base)) return 'ruby'
  if (GROOVY_BASENAMES.has(base)) return 'groovy'

  const dotIndex = base.lastIndexOf('.')
  const extension = dotIndex > 0 ? base.slice(dotIndex + 1) : (dotIndex === -1 ? base : '')

  switch (extension) {
    case 'js': case 'javascript': case 'mjs': case 'cjs': return 'js'
    case 'jsx': return 'jsx'
    case 'ts': case 'typescript': case 'mts': case 'cts': return 'ts'
    case 'tsx': return 'tsx'
    case 'json': case 'jsonc': case 'json5': case 'jsonl': case 'ndjson': case 'webmanifest': case 'ipynb': return 'json'
    case 'vue': return 'vue'
    case 'html': case 'htm': case 'xhtml': case 'svelte': case 'astro': case 'ejs': case 'hbs': case 'handlebars': return 'html'
    case 'xml': case 'svg': case 'xsl': case 'xslt': case 'xsd': case 'plist': case 'csproj': case 'fsproj': case 'vbproj': case 'vcxproj': case 'xaml': case 'pom': case 'rss': case 'atom': return 'xml'
    case 'css': return 'css'
    case 'scss': return 'scss'
    case 'sass': return 'sass'
    case 'less': return 'less'
    case 'styl': case 'stylus': return 'stylus'
    case 'pug': case 'jade': return 'pug'
    case 'jinja': case 'jinja2': case 'j2': case 'njk': case 'twig': return 'jinja2'
    case 'md': case 'markdown': case 'mdx': case 'mkd': return 'markdown'
    case 'yaml': case 'yml': return 'yaml'
    case 'toml': case 'lock': return 'toml'
    case 'ini': case 'cfg': case 'conf': case 'properties': case 'prop': case 'env': case 'dotenv': case 'editorconfig': case 'gitignore': case 'gitattributes': case 'npmrc': return 'properties'
    case 'sh': case 'bash': case 'zsh': case 'ksh': case 'csh': case 'tcsh': case 'fish': case 'shell': case 'shellscript': case 'command': case 'bats': case 'mk': case 'make': case 'makefile': return 'shell'
    case 'ps1': case 'psm1': case 'psd1': case 'powershell': case 'pwsh': return 'powershell'
    case 'py': case 'pyw': case 'pyi': case 'python': case 'py3': case 'bzl': case 'bazel': case 'star': return 'python'
    case 'rb': case 'ruby': case 'gemspec': case 'rake': case 'podspec': return 'ruby'
    case 'php': case 'phtml': return 'php'
    case 'lua': return 'lua'
    case 'pl': case 'pm': case 'perl': case 't': return 'perl'
    case 'tcl': return 'tcl'
    case 'rs': case 'rust': return 'rust'
    case 'go': case 'golang': return 'go'
    case 'c': return 'c'
    case 'cpp': case 'c++': case 'cc': case 'cxx': case 'h': case 'hpp': case 'hh': case 'hxx': case 'ino': return 'cpp'
    case 'm': case 'objc': case 'objective-c': case 'objectivec': return 'objc'
    case 'mm': case 'objcpp': case 'objective-cpp': return 'objcpp'
    case 'java': return 'java'
    case 'cs': case 'csharp': case 'c#': return 'csharp'
    case 'kt': case 'kts': case 'kotlin': return 'kotlin'
    case 'scala': case 'sc': case 'sbt': return 'scala'
    case 'groovy': case 'gradle': case 'gvy': return 'groovy'
    case 'swift': return 'swift'
    case 'dart': return 'dart'
    case 'd': return 'd'
    case 'glsl': case 'hlsl': case 'wgsl': case 'frag': case 'vert': case 'geom': case 'comp': case 'shader': return 'shader'
    case 'sql': case 'ddl': case 'dml': return 'sql'
    case 'mysql': return 'mysql'
    case 'pgsql': case 'postgres': case 'postgresql': return 'pgsql'
    case 'sqlite': return 'sqlite'
    case 'mssql': case 'tsql': return 'mssql'
    case 'plsql': return 'plsql'
    case 'gql': case 'graphql': return 'gql'
    case 'dockerfile': case 'docker': case 'containerfile': return 'dockerfile'
    case 'cmake': return 'cmake'
    case 'nginx': return 'nginx'
    case 'proto': case 'protobuf': return 'protobuf'
    case 'diff': case 'patch': return 'diff'
    case 'http': case 'rest': return 'http'
    case 'hs': case 'lhs': case 'haskell': return 'haskell'
    case 'erl': case 'hrl': case 'erlang': return 'erlang'
    case 'clj': case 'cljs': case 'cljc': case 'edn': case 'clojure': return 'clojure'
    case 'r': return 'r'
    case 'jl': case 'julia': return 'julia'
    case 'elm': return 'elm'
    case 'scm': case 'ss': case 'rkt': case 'scheme': return 'scheme'
    case 'lisp': case 'lsp': case 'cl': case 'el': case 'commonlisp': return 'commonlisp'
    case 'coffee': case 'coffeescript': return 'coffeescript'
    case 'cr': case 'crystal': return 'crystal'
    case 'hx': case 'haxe': return 'haxe'
    case 'f': case 'for': case 'f90': case 'f95': case 'fortran': return 'fortran'
    case 'pas': case 'pp': case 'pascal': return 'pascal'
    case 'v': case 'sv': case 'svh': case 'verilog': return 'verilog'
    case 'vhd': case 'vhdl': return 'vhdl'
    case 'tex': case 'sty': case 'cls': case 'latex': return 'stex'
  }

  return detectShebangLanguageKey(content)
}

export function getLoadedCodeLanguage(key: CodeLanguageKey): LanguageSupport | undefined {
  return loadedLanguages.get(key)
}

export function loadCodeLanguageByKey(key: CodeLanguageKey): Promise<LanguageSupport | undefined> {
  const cached = loadedLanguages.get(key)
  if (cached) return Promise.resolve(cached)
  const pending = loadingLanguages.get(key)
  if (pending) return pending
  const job = LANGUAGE_LOADERS[key]()
    .then(support => {
      loadedLanguages.set(key, support)
      loadingLanguages.delete(key)
      return support
    })
    .catch(() => {
      loadingLanguages.delete(key)
      return undefined
    })
  loadingLanguages.set(key, job)
  return job
}

export function codeLanguage(name: string, content?: string): LanguageSupport | undefined {
  const key = resolveCodeLanguageKey(name, content)
  return key ? loadedLanguages.get(key) : undefined
}

export function loadCodeLanguage(name: string, content?: string): Promise<LanguageSupport | undefined> {
  const key = resolveCodeLanguageKey(name, content)
  return key ? loadCodeLanguageByKey(key) : Promise.resolve(undefined)
}
