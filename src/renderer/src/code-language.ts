import { LanguageSupport, StreamLanguage, type StreamParser } from '@codemirror/language'
import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import { html } from '@codemirror/lang-html'
import { css } from '@codemirror/lang-css'
import { markdown } from '@codemirror/lang-markdown'
import { python } from '@codemirror/lang-python'
import { rust } from '@codemirror/lang-rust'
import { yaml } from '@codemirror/lang-yaml'
import { php } from '@codemirror/lang-php'
import { vue } from '@codemirror/lang-vue'
import { shell } from '@codemirror/legacy-modes/mode/shell'
import { toml } from '@codemirror/legacy-modes/mode/toml'
import { go } from '@codemirror/legacy-modes/mode/go'
import { c, cpp, java, csharp, scala, kotlin, objectiveC, objectiveCpp, dart, shader } from '@codemirror/legacy-modes/mode/clike'
import { standardSQL, mySQL, pgSQL, sqlite, msSQL, plSQL, gql } from '@codemirror/legacy-modes/mode/sql'
import { swift } from '@codemirror/legacy-modes/mode/swift'
import { ruby } from '@codemirror/legacy-modes/mode/ruby'
import { lua } from '@codemirror/legacy-modes/mode/lua'
import { perl } from '@codemirror/legacy-modes/mode/perl'
import { groovy } from '@codemirror/legacy-modes/mode/groovy'
import { haskell } from '@codemirror/legacy-modes/mode/haskell'
import { erlang } from '@codemirror/legacy-modes/mode/erlang'
import { clojure } from '@codemirror/legacy-modes/mode/clojure'
import { r } from '@codemirror/legacy-modes/mode/r'
import { julia } from '@codemirror/legacy-modes/mode/julia'
import { powerShell } from '@codemirror/legacy-modes/mode/powershell'
import { dockerFile } from '@codemirror/legacy-modes/mode/dockerfile'
import { properties } from '@codemirror/legacy-modes/mode/properties'
import { diff } from '@codemirror/legacy-modes/mode/diff'
import { cmake } from '@codemirror/legacy-modes/mode/cmake'
import { nginx } from '@codemirror/legacy-modes/mode/nginx'
import { protobuf } from '@codemirror/legacy-modes/mode/protobuf'
import { xml } from '@codemirror/legacy-modes/mode/xml'
import { sCSS, less } from '@codemirror/legacy-modes/mode/css'
import { sass } from '@codemirror/legacy-modes/mode/sass'
import { stylus } from '@codemirror/legacy-modes/mode/stylus'
import { pug } from '@codemirror/legacy-modes/mode/pug'
import { jinja2 } from '@codemirror/legacy-modes/mode/jinja2'
import { http } from '@codemirror/legacy-modes/mode/http'
import { verilog } from '@codemirror/legacy-modes/mode/verilog'
import { vhdl } from '@codemirror/legacy-modes/mode/vhdl'
import { fortran } from '@codemirror/legacy-modes/mode/fortran'
import { pascal } from '@codemirror/legacy-modes/mode/pascal'
import { elm } from '@codemirror/legacy-modes/mode/elm'
import { scheme } from '@codemirror/legacy-modes/mode/scheme'
import { commonLisp } from '@codemirror/legacy-modes/mode/commonlisp'
import { d } from '@codemirror/legacy-modes/mode/d'
import { coffeeScript } from '@codemirror/legacy-modes/mode/coffeescript'
import { crystal } from '@codemirror/legacy-modes/mode/crystal'
import { haxe } from '@codemirror/legacy-modes/mode/haxe'
import { tcl } from '@codemirror/legacy-modes/mode/tcl'
import { stex } from '@codemirror/legacy-modes/mode/stex'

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

const legacyCache = new WeakMap<StreamParser<unknown>, LanguageSupport>()
function legacy(parser: StreamParser<unknown>): LanguageSupport {
  let cached = legacyCache.get(parser)
  if (!cached) {
    cached = new LanguageSupport(StreamLanguage.define(parser))
    legacyCache.set(parser, cached)
  }
  return cached
}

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

function detectShebangLanguage(text?: string): LanguageSupport | undefined {
  if (!text) return undefined
  const firstLine = text.slice(0, 200).split(/\r?\n/, 1)[0]?.trim() ?? ''
  if (!firstLine.startsWith('#!')) return undefined
  const lower = firstLine.toLowerCase()
  if (/\b(?:ba|z|k|da|a|c|tc|fi)?sh\b/.test(lower)) return legacy(shell)
  if (/\bpython\d*(?:\.\d+)?\b/.test(lower)) return python()
  if (/\b(?:node|nodejs|deno|bun|tsx|ts-node)\b/.test(lower)) return javascript({ typescript: /\b(?:tsx|ts-node|deno|bun)\b/.test(lower) })
  if (/\bruby\b/.test(lower)) return legacy(ruby)
  if (/\bperl\b/.test(lower)) return legacy(perl)
  if (/\bphp\b/.test(lower)) return php()
  if (/\blua\b/.test(lower)) return legacy(lua)
  if (/\bpwsh\b|\bpowershell\b/.test(lower)) return legacy(powerShell)
  return undefined
}

export function codeLanguage(name: string, content?: string): LanguageSupport | undefined {
  const trimmed = name.trim()
  if (!trimmed) return detectShebangLanguage(content)

  const base = (trimmed.split(/[\\/]/).at(-1) ?? trimmed).toLowerCase()

  // Exact filename or prefix matches (extensionless / dotfile / special filenames)
  if (base === 'dockerfile' || base === 'containerfile' || base.startsWith('dockerfile.') || base.endsWith('.dockerfile')) {
    return legacy(dockerFile)
  }
  if (base === 'cmakelists.txt') return legacy(cmake)
  if (base === 'makefile' || base === 'gnumakefile' || base.startsWith('makefile.')) return legacy(shell)
  if (base === 'nginx.conf') return legacy(nginx)
  if (base.startsWith('.env.') || PROPERTIES_BASENAMES.has(base)) return legacy(properties)
  if (SHELL_BASENAMES.has(base)) return legacy(shell)
  if (RUBY_BASENAMES.has(base)) return legacy(ruby)
  if (GROOVY_BASENAMES.has(base)) return legacy(groovy)

  const dotIndex = base.lastIndexOf('.')
  // When called with a bare language token (e.g. "sh", "typescript", "bash"), dotIndex is -1.
  // When called with a dotfile (e.g. ".eslintrc"), dotIndex is 0.
  const extension = dotIndex > 0 ? base.slice(dotIndex + 1) : (dotIndex === -1 ? base : '')

  switch (extension) {
    // JavaScript / TypeScript
    case 'js': case 'javascript': case 'mjs': case 'cjs':
      return javascript()
    case 'jsx':
      return javascript({ jsx: true })
    case 'ts': case 'typescript': case 'mts': case 'cts':
      return javascript({ typescript: true })
    case 'tsx':
      return javascript({ typescript: true, jsx: true })

    // JSON / JSON-like
    case 'json': case 'jsonc': case 'json5': case 'jsonl': case 'ndjson': case 'webmanifest': case 'ipynb':
      return json()

    // Web / Templates
    case 'vue':
      return vue()
    case 'html': case 'htm': case 'xhtml': case 'svelte': case 'astro': case 'ejs': case 'hbs': case 'handlebars':
      return html()
    case 'xml': case 'svg': case 'xsl': case 'xslt': case 'xsd': case 'plist': case 'csproj': case 'fsproj': case 'vbproj': case 'vcxproj': case 'xaml': case 'pom': case 'rss': case 'atom':
      return legacy(xml)
    case 'css':
      return css()
    case 'scss':
      return legacy(sCSS)
    case 'sass':
      return legacy(sass)
    case 'less':
      return legacy(less)
    case 'styl': case 'stylus':
      return legacy(stylus)
    case 'pug': case 'jade':
      return legacy(pug)
    case 'jinja': case 'jinja2': case 'j2': case 'njk': case 'twig':
      return legacy(jinja2)

    // Docs & Data
    case 'md': case 'markdown': case 'mdx': case 'mkd':
      return markdown()
    case 'yaml': case 'yml':
      return yaml()
    case 'toml': case 'lock':
      return legacy(toml)
    case 'ini': case 'cfg': case 'conf': case 'properties': case 'prop': case 'env': case 'dotenv': case 'editorconfig': case 'gitignore': case 'gitattributes': case 'npmrc':
      return legacy(properties)

    // Shell & Scripting
    case 'sh': case 'bash': case 'zsh': case 'ksh': case 'csh': case 'tcsh': case 'fish': case 'shell': case 'shellscript': case 'command': case 'bats': case 'mk': case 'make': case 'makefile':
      return legacy(shell)
    case 'ps1': case 'psm1': case 'psd1': case 'powershell': case 'pwsh':
      return legacy(powerShell)
    case 'py': case 'pyw': case 'pyi': case 'python': case 'py3': case 'bzl': case 'bazel': case 'star':
      return python()
    case 'rb': case 'ruby': case 'gemspec': case 'rake': case 'podspec':
      return legacy(ruby)
    case 'php': case 'phtml':
      return php()
    case 'lua':
      return legacy(lua)
    case 'pl': case 'pm': case 'perl': case 't':
      return legacy(perl)
    case 'tcl':
      return legacy(tcl)

    // Systems & Compiled
    case 'rs': case 'rust':
      return rust()
    case 'go': case 'golang':
      return legacy(go)
    case 'c':
      return legacy(c)
    case 'cpp': case 'c++': case 'cc': case 'cxx': case 'h': case 'hpp': case 'hh': case 'hxx': case 'ino':
      return legacy(cpp)
    case 'm': case 'objc': case 'objective-c': case 'objectivec':
      return legacy(objectiveC)
    case 'mm': case 'objcpp': case 'objective-cpp':
      return legacy(objectiveCpp)
    case 'java':
      return legacy(java)
    case 'cs': case 'csharp': case 'c#':
      return legacy(csharp)
    case 'kt': case 'kts': case 'kotlin':
      return legacy(kotlin)
    case 'scala': case 'sc': case 'sbt':
      return legacy(scala)
    case 'groovy': case 'gradle': case 'gvy':
      return legacy(groovy)
    case 'swift':
      return legacy(swift)
    case 'dart':
      return legacy(dart)
    case 'd':
      return legacy(d)
    case 'glsl': case 'hlsl': case 'wgsl': case 'frag': case 'vert': case 'geom': case 'comp': case 'shader':
      return legacy(shader)

    // SQL & Query
    case 'sql': case 'ddl': case 'dml':
      return legacy(standardSQL)
    case 'mysql':
      return legacy(mySQL)
    case 'pgsql': case 'postgres': case 'postgresql':
      return legacy(pgSQL)
    case 'sqlite':
      return legacy(sqlite)
    case 'mssql': case 'tsql':
      return legacy(msSQL)
    case 'plsql':
      return legacy(plSQL)
    case 'gql': case 'graphql':
      return legacy(gql)

    // DevOps / Infra / Formats
    case 'dockerfile': case 'docker': case 'containerfile':
      return legacy(dockerFile)
    case 'cmake':
      return legacy(cmake)
    case 'nginx':
      return legacy(nginx)
    case 'proto': case 'protobuf':
      return legacy(protobuf)
    case 'diff': case 'patch':
      return legacy(diff)
    case 'http': case 'rest':
      return legacy(http)

    // Functional / Scientific / Other
    case 'hs': case 'lhs': case 'haskell':
      return legacy(haskell)
    case 'erl': case 'hrl': case 'erlang':
      return legacy(erlang)
    case 'clj': case 'cljs': case 'cljc': case 'edn': case 'clojure':
      return legacy(clojure)
    case 'r':
      return legacy(r)
    case 'jl': case 'julia':
      return legacy(julia)
    case 'elm':
      return legacy(elm)
    case 'scm': case 'ss': case 'rkt': case 'scheme':
      return legacy(scheme)
    case 'lisp': case 'lsp': case 'cl': case 'el': case 'commonlisp':
      return legacy(commonLisp)
    case 'coffee': case 'coffeescript':
      return legacy(coffeeScript)
    case 'cr': case 'crystal':
      return legacy(crystal)
    case 'hx': case 'haxe':
      return legacy(haxe)
    case 'f': case 'for': case 'f90': case 'f95': case 'fortran':
      return legacy(fortran)
    case 'pas': case 'pp': case 'pascal':
      return legacy(pascal)
    case 'v': case 'sv': case 'svh': case 'verilog':
      return legacy(verilog)
    case 'vhd': case 'vhdl':
      return legacy(vhdl)
    case 'tex': case 'sty': case 'cls': case 'latex':
      return legacy(stex)
  }

  return detectShebangLanguage(content)
}
