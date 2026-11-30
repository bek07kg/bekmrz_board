/**
 * Определение вида файла для просмотра: по расширению, MIME и (если не помогло) первым байтам.
 * Чистый модуль — без React и DOM.
 */

export type ViewKind =
  | 'image'
  | 'video'
  | 'audio'
  | 'pdf'
  | 'schema'
  | 'markdown'
  | 'json'
  | 'csv'
  | 'html'
  | 'text'
  | 'docx'
  | 'sheet'
  | 'pptx'
  | 'psd'
  | 'design'
  | 'model'
  | 'zip'
  | 'unknown'

const EXT: Record<string, ViewKind> = {}
const add = (kind: ViewKind, list: string) => list.split(' ').forEach((e) => (EXT[e] = kind))

add('image', 'png jpg jpeg jfif pjpeg gif webp svg avif bmp ico cur apng')
add('video', 'mp4 m4v webm mov mkv ogv avi 3gp')
add('audio', 'mp3 wav ogg oga opus m4a aac flac weba')
add('pdf', 'pdf ai')
add('schema', 'sql ddl dbml prisma psql pgsql mysql')
add('markdown', 'md markdown mdx mkd')
add('json', 'json jsonc json5 geojson webmanifest har ipynb')
add('csv', 'csv tsv tab')
add('html', 'html htm xhtml')
add('docx', 'docx docm dotx')
add('sheet', 'xlsx xlsm xlsb xls ods fods numbers')
add('pptx', 'pptx pptm potx ppsx')
add('psd', 'psd psb')
add('design', 'fig sketch xd')
add('model', 'glb gltf obj stl fbx ply 3mf')
add('zip', 'zip jar apk xpi epub nupkg vsix')
add(
  'text',
  'txt text log out nfo rtf env ini cfg conf config properties toml yaml yml xml xsd xsl plist ' +
    'js mjs cjs jsx ts mts cts tsx vue svelte astro css scss sass less styl ' +
    'py pyw rb php pl pm lua r jl dart go rs java kt kts scala groovy gradle swift m mm c h cc cpp cxx hpp hh cs fs fsx vb ' +
    'sh bash zsh fish ps1 psm1 bat cmd make mk cmake dockerfile tf hcl nix ' +
    'graphql gql proto thrift avsc sol zig ex exs erl hrl elm clj cljs edn hs ml mli tex bib ' +
    'gitignore gitattributes editorconfig npmrc nvmrc prettierrc eslintrc babelrc lock srt vtt sub ass po ' +
    'svelte liquid hbs mustache ejs pug twig jinja j2 diff patch rst adoc org csproj sln vcxproj',
)

/** Имена файлов без расширения, которые точно текст. */
const TEXT_NAMES = new Set([
  'dockerfile',
  'makefile',
  'readme',
  'license',
  'licence',
  'changelog',
  'procfile',
  'gemfile',
  'rakefile',
  'jenkinsfile',
  'vagrantfile',
  'brewfile',
  'caddyfile',
  '.env',
  '.gitignore',
  '.dockerignore',
  '.editorconfig',
  '.npmrc',
])

export function extOf(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name
  const i = base.lastIndexOf('.')
  if (i < 0) return ''
  return base.slice(i + 1).toLowerCase()
}

const MIME_KIND: [RegExp, ViewKind][] = [
  [/^image\/vnd\.adobe\.photoshop$/, 'psd'],
  [/^image\//, 'image'],
  [/^video\//, 'video'],
  [/^audio\//, 'audio'],
  [/^application\/pdf$/, 'pdf'],
  [/^application\/postscript$/, 'pdf'],
  [/^text\/markdown$/, 'markdown'],
  [/^text\/(csv|tab-separated-values)$/, 'csv'],
  [/^text\/html$/, 'html'],
  [/json$/, 'json'],
  [/^application\/sql$/, 'schema'],
  [/wordprocessingml/, 'docx'],
  [/spreadsheetml|ms-excel|opendocument\.spreadsheet/, 'sheet'],
  [/presentationml/, 'pptx'],
  [/^application\/(zip|x-zip-compressed)$/, 'zip'],
  [/^model\/gltf/, 'model'],
  [/^model\/(stl|obj)/, 'model'],
  [/^text\//, 'text'],
  [/^application\/(xml|javascript|x-sh|x-yaml|toml)/, 'text'],
]

/** Вид по имени и MIME (без чтения файла). 'unknown' — стоит понюхать первые байты. */
export function kindOf(name: string, mime = ''): ViewKind {
  const ext = extOf(name)
  if (ext && EXT[ext]) return EXT[ext]
  const base = (name.split(/[\\/]/).pop() ?? '').toLowerCase()
  if (TEXT_NAMES.has(base) || base.startsWith('.env')) return 'text'
  const m = mime.toLowerCase()
  if (m && m !== 'application/octet-stream') for (const [re, k] of MIME_KIND) if (re.test(m)) return k
  return 'unknown'
}

const startsWith = (b: Uint8Array, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v)
const ascii = (b: Uint8Array, at: number, len: number) => String.fromCharCode(...b.subarray(at, at + len))

/** Вид по первым байтам (нужно ~512 байт). */
export function sniffKind(b: Uint8Array): ViewKind {
  if (b.length === 0) return 'text'
  if (ascii(b, 0, 5) === '%PDF-') return 'pdf'
  if (ascii(b, 0, 4) === '%!PS') return 'unknown'
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47])) return 'image'
  if (startsWith(b, [0xff, 0xd8, 0xff])) return 'image'
  if (ascii(b, 0, 4) === 'GIF8') return 'image'
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'image'
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WAVE') return 'audio'
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'AVI ') return 'video'
  if (ascii(b, 0, 2) === 'BM') return 'image'
  if (ascii(b, 4, 4) === 'ftyp') {
    const brand = ascii(b, 8, 4)
    if (/^(avif|avis|heic|heix|mif1)/.test(brand)) return 'image'
    if (/^M4A/.test(brand)) return 'audio'
    return 'video'
  }
  if (startsWith(b, [0x1a, 0x45, 0xdf, 0xa3])) return 'video' // webm / mkv
  if (ascii(b, 0, 3) === 'ID3' || startsWith(b, [0xff, 0xfb])) return 'audio'
  if (ascii(b, 0, 4) === 'OggS') return 'audio'
  if (ascii(b, 0, 4) === 'fLaC') return 'audio'
  if (ascii(b, 0, 4) === '8BPS') return 'psd'
  if (ascii(b, 0, 4) === 'glTF') return 'model'
  if (ascii(b, 0, 8) === 'fig-kiwi') return 'design'
  if (ascii(b, 0, 18) === 'Kaydara FBX Binary') return 'model'
  if (startsWith(b, [0x50, 0x4b, 0x03, 0x04]) || startsWith(b, [0x50, 0x4b, 0x05, 0x06])) return 'zip'
  if (looksLikeText(b)) {
    const head = new TextDecoder('utf-8', { fatal: false }).decode(b.subarray(0, 4096)).trimStart()
    if (/^<svg[\s>]/i.test(head) || (/^<\?xml/i.test(head) && /<svg[\s>]/i.test(head))) return 'image'
    if (/^<!doctype html|^<html[\s>]/i.test(head)) return 'html'
    if (/^[{[]/.test(head)) return 'json'
    if (/\bcreate\s+(?:\w+\s+)*table\b/i.test(head)) return 'schema'
    if (/^solid\s/i.test(head) && /facet\s+normal/i.test(head)) return 'model'
    return 'text'
  }
  return 'unknown'
}

/** Похоже ли на текст: нет нулевых байтов и мало управляющих символов. */
export function looksLikeText(b: Uint8Array): boolean {
  const n = Math.min(b.length, 4096)
  if (startsWith(b, [0xef, 0xbb, 0xbf]) || startsWith(b, [0xff, 0xfe]) || startsWith(b, [0xfe, 0xff])) return true
  let bad = 0
  for (let i = 0; i < n; i++) {
    const c = b[i]
    if (c === 0) return false
    if (c < 9 || (c > 13 && c < 32 && c !== 27)) bad++
  }
  return bad / Math.max(1, n) < 0.02
}

/** Язык подсветки по имени файла. */
export function langOf(name: string): string {
  const ext = extOf(name)
  const base = (name.split(/[\\/]/).pop() ?? '').toLowerCase()
  if (base === 'dockerfile') return 'docker'
  if (base === 'makefile') return 'make'
  if (base.startsWith('.env')) return 'ini'
  const map: Record<string, string> = {
    js: 'js', mjs: 'js', cjs: 'js', jsx: 'js', ts: 'js', mts: 'js', cts: 'js', tsx: 'js', vue: 'markup', svelte: 'markup', astro: 'markup',
    json: 'json', jsonc: 'json', json5: 'json', geojson: 'json', webmanifest: 'json', har: 'json', ipynb: 'json',
    py: 'py', pyw: 'py', rb: 'rb', php: 'php', pl: 'sh', pm: 'sh', lua: 'lua', r: 'py', jl: 'py',
    go: 'c', rs: 'c', java: 'c', kt: 'c', kts: 'c', scala: 'c', groovy: 'c', gradle: 'c', swift: 'c', dart: 'c',
    c: 'c', h: 'c', cc: 'c', cpp: 'c', cxx: 'c', hpp: 'c', hh: 'c', m: 'c', mm: 'c', cs: 'c', fs: 'c', fsx: 'c', vb: 'vb',
    sol: 'c', zig: 'c', proto: 'c', thrift: 'c', graphql: 'gql', gql: 'gql', prisma: 'prisma', dbml: 'dbml',
    sh: 'sh', bash: 'sh', zsh: 'sh', fish: 'sh', ps1: 'ps', psm1: 'ps', bat: 'bat', cmd: 'bat', make: 'make', mk: 'make', cmake: 'sh',
    dockerfile: 'docker', tf: 'c', hcl: 'c', nix: 'sh',
    sql: 'sql', ddl: 'sql', psql: 'sql', pgsql: 'sql', mysql: 'sql',
    html: 'markup', htm: 'markup', xhtml: 'markup', xml: 'markup', xsd: 'markup', xsl: 'markup', svg: 'markup', plist: 'markup',
    csproj: 'markup', vcxproj: 'markup', liquid: 'markup', hbs: 'markup', ejs: 'markup', twig: 'markup', jinja: 'markup', j2: 'markup',
    css: 'css', scss: 'css', sass: 'css', less: 'css', styl: 'css',
    yaml: 'yaml', yml: 'yaml', toml: 'ini', ini: 'ini', cfg: 'ini', conf: 'ini', config: 'ini', properties: 'ini', env: 'ini',
    editorconfig: 'ini', npmrc: 'ini', gitignore: 'sh', dockerignore: 'sh',
    md: 'md', markdown: 'md', mdx: 'md', diff: 'diff', patch: 'diff', ex: 'rb', exs: 'rb', erl: 'c', elm: 'c', hs: 'c', ml: 'c',
    clj: 'lisp', cljs: 'lisp', edn: 'lisp', tex: 'tex', log: 'log', out: 'log',
  }
  return map[ext] ?? 'plain'
}

/** Подпись типа для интерфейса. */
export function kindLabel(kind: ViewKind, name: string): string {
  const ext = extOf(name)
  const up = ext.toUpperCase()
  switch (kind) {
    case 'image':
      return ext === 'svg' ? 'SVG-графика' : `Изображение${up ? ` ${up}` : ''}`
    case 'video':
      return `Видео${up ? ` ${up}` : ''}`
    case 'audio':
      return `Аудио${up ? ` ${up}` : ''}`
    case 'pdf':
      return ext === 'ai' ? 'Adobe Illustrator' : 'PDF-документ'
    case 'schema':
      return ext === 'dbml' ? 'Схема DBML' : ext === 'prisma' ? 'Схема Prisma' : 'SQL-схема'
    case 'markdown':
      return 'Markdown'
    case 'json':
      return 'JSON'
    case 'csv':
      return ext === 'tsv' ? 'Таблица TSV' : 'Таблица CSV'
    case 'html':
      return 'HTML'
    case 'text':
      return up ? `Текст ${up}` : 'Текст'
    case 'docx':
      return 'Документ Word'
    case 'sheet':
      return ext === 'ods' ? 'Таблица OpenDocument' : ext === 'numbers' ? 'Таблица Numbers' : 'Таблица Excel'
    case 'pptx':
      return 'Презентация PowerPoint'
    case 'psd':
      return 'Photoshop'
    case 'design':
      return ext === 'fig' ? 'Макет Figma' : ext === 'sketch' ? 'Макет Sketch' : ext === 'xd' ? 'Макет Adobe XD' : 'Макет'
    case 'model':
      return `3D-модель${up ? ` ${up}` : ''}`
    case 'zip':
      return `Архив${up ? ` ${up}` : ''}`
    default:
      return up ? `Файл ${up}` : 'Файл'
  }
}

/** Виды, для которых нужно читать содержимое файла (а не отдавать URL элементу). */
export const needsBytes = (k: ViewKind) => !(k === 'image' || k === 'video' || k === 'audio')

/** «1 таблица», «3 таблицы», «7 таблиц». */
export function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10
  const m100 = n % 100
  const w = m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many
  return `${n.toLocaleString('ru')} ${w}`
}