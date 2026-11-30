/**
 * Лёгкая подсветка синтаксиса: одно регулярное выражение на язык, без зависимостей.
 * Не парсер — цель только «читабельно и цветно». Чистый модуль (без React/DOM).
 *
 * Классы токенов: c — комментарий, s — строка, n — число/литерал, k — ключевое слово,
 * t — тип/класс, f — функция, p — свойство/ключ, a — атрибут, g — тег, m — мета/декоратор,
 * v — переменная, add/del — строки diff.
 */

export interface Tok {
  c: string
  v: string
}

type Classify = string | ((m: string) => string)
interface Rule {
  re: string
  cls: Classify
}

const words = (s: string) => new Set(s.split(/\s+/).filter(Boolean))

const C_KEYWORDS = words(`
  abstract as async await break case catch class const continue debugger default defer delete do else enum export extends
  extern final finally fn for foreach from func function get go goto if impl implements import in instanceof interface internal
  is let loop match mod module move mut namespace new of operator out override package private protected pub public readonly
  ref return sealed select set static struct super switch synchronized template throw throws trait try type typedef typeof union
  unsafe use using var virtual void volatile when where while with yield chan map range fallthrough declare keyof satisfies
  infer unique lazy open data object companion val fun crate dyn async inline constexpr noexcept sizeof namespace def guard
  lateinit suspend actor protocol extension self Self this
`)
const C_LITERALS = words('true false null undefined nil None NULL nullptr NaN Infinity iota')
const C_TYPES = words(`
  int uint int8 int16 int32 int64 uint8 uint16 uint32 uint64 i8 i16 i32 i64 i128 u8 u16 u32 u64 u128 f32 f64 usize isize
  float double long short char byte bool boolean string str String number bigint any unknown never object symbol decimal
  void rune error Option Result Vec Box
`)
const PY_KEYWORDS = words(`
  and as assert async await break class continue def del elif else except finally for from global if import in is lambda
  nonlocal not or pass raise return try while with yield match case print self cls
`)
const PY_LITERALS = words('True False None')
const SQL_KEYWORDS = words(`
  add all alter and any as asc auto_increment autoincrement begin between by cascade case check collate column commit
  constraint create cross current_date current_time current_timestamp database default delete desc distinct drop else end
  enum exists extension foreign from full function group having identity if in index inner insert into is join key left like
  limit materialized not null offset on or order outer primary procedure references replace returning returns right rollback
  schema select sequence set table temp temporary then to transaction trigger truncate type union unique unsigned update
  using values view when where with without serial bigserial smallserial int integer bigint smallint tinyint mediumint
  numeric decimal real float double precision varchar char character text uuid boolean bool date time timestamp timestamptz
  interval json jsonb bytea blob clob money inet cidr nvarchar nchar ntext datetime datetime2 bit image xml array language
  plpgsql declare return do grant revoke owner only cluster clustered nonclustered go exec execute engine charset comment
  partition range over window lateral recursive generated always stored virtual zone
`)
const SH_KEYWORDS = words(`
  if then else elif fi for while until do done case esac in function return local export readonly declare unset shift exit
  echo printf cd source alias set eval exec trap test read sudo
  FROM RUN CMD ENTRYPOINT COPY ADD ENV ARG WORKDIR EXPOSE VOLUME USER LABEL HEALTHCHECK SHELL ONBUILD STOPSIGNAL MAINTAINER AS
`)
const PS_KEYWORDS = words(
  'begin break catch class continue data define do dynamicparam else elseif end exit filter finally for foreach from function if in param process return switch throw trap try until using var while',
)
const SCHEMA_KEYWORDS = words(
  'model enum type view datasource generator Table Ref Enum Project TableGroup Note indexes as query mutation subscription fragment on input interface union scalar schema extend implements directive',
)

function wordClass(kw: Set<string>, lit: Set<string>, types: Set<string>, ci = false) {
  return (w: string) => {
    const x = ci ? w.toLowerCase() : w
    if (kw.has(x)) return 'k'
    if (lit.has(x) || (ci && lit.has(w))) return 'n'
    if (types.has(x)) return 't'
    if (!ci && /^[A-Z][a-z0-9]\w*$/.test(w)) return 't'
    return ''
  }
}

const NUM = '\\b(?:0[xX][\\da-fA-F_]+|0[bBoO][0-7_]+|\\d[\\d_]*(?:\\.\\d[\\d_]*)?(?:[eE][+-]?\\d+)?)[a-zA-Z]{0,3}\\b'
const DQ = '"(?:[^"\\\\\\n]|\\\\.)*"?'
const SQ = "'(?:[^'\\\\\\n]|\\\\.)*'?"
const BT = '`(?:[^`\\\\]|\\\\[\\s\\S])*`?'
const BLOCK = '/\\*[\\s\\S]*?(?:\\*/|$)'
const LINE = '//.*'
const HASH = '#.*'

const LANGS: Record<string, Rule[]> = {
  c: [
    { re: BLOCK, cls: 'c' },
    { re: LINE, cls: 'c' },
    { re: '^[ \\t]*#[ \\t]*\\w+', cls: 'm' },
    { re: BT, cls: 's' },
    { re: DQ, cls: 's' },
    { re: SQ, cls: 's' },
    { re: '@[\\w.]+', cls: 'm' },
    { re: NUM, cls: 'n' },
    { re: '[A-Za-z_$][\\w$]*(?=\\s*\\()', cls: (w) => wordClass(C_KEYWORDS, C_LITERALS, C_TYPES)(w) || 'f' },
    { re: '[A-Za-z_$][\\w$]*', cls: wordClass(C_KEYWORDS, C_LITERALS, C_TYPES) },
  ],
  py: [
    { re: '[rRbBuUfF]{0,2}"""[\\s\\S]*?(?:"""|$)', cls: 's' },
    { re: "[rRbBuUfF]{0,2}'''[\\s\\S]*?(?:'''|$)", cls: 's' },
    { re: HASH, cls: 'c' },
    { re: '[rRbBuUfF]{0,2}' + DQ, cls: 's' },
    { re: '[rRbBuUfF]{0,2}' + SQ, cls: 's' },
    { re: '@[\\w.]+', cls: 'm' },
    { re: NUM, cls: 'n' },
    { re: '[A-Za-z_]\\w*(?=\\s*\\()', cls: (w) => wordClass(PY_KEYWORDS, PY_LITERALS, C_TYPES)(w) || 'f' },
    { re: '[A-Za-z_]\\w*', cls: wordClass(PY_KEYWORDS, PY_LITERALS, new Set()) },
  ],
  sql: [
    { re: '--.*', cls: 'c' },
    { re: BLOCK, cls: 'c' },
    { re: "'(?:[^']|'')*'?", cls: 's' },
    { re: '\\$\\w*\\$', cls: 'm' },
    { re: '"[^"\\n]*"|`[^`\\n]*`|\\[[^\\]\\n]*\\]', cls: 'p' },
    { re: NUM, cls: 'n' },
    { re: '[A-Za-z_][\\w$]*(?=\\s*\\()', cls: (w) => (SQL_KEYWORDS.has(w.toLowerCase()) ? 'k' : 'f') },
    { re: '[A-Za-z_][\\w$]*', cls: wordClass(SQL_KEYWORDS, words('true false null'), new Set(), true) },
  ],
  json: [
    { re: BLOCK, cls: 'c' },
    { re: LINE, cls: 'c' },
    { re: DQ + '(?=\\s*:)', cls: 'p' },
    { re: DQ, cls: 's' },
    { re: '-?' + NUM, cls: 'n' },
    { re: '\\b(?:true|false|null)\\b', cls: 'n' },
  ],
  css: [
    { re: BLOCK, cls: 'c' },
    { re: LINE, cls: 'c' },
    { re: DQ, cls: 's' },
    { re: SQ, cls: 's' },
    { re: '@[\\w-]+', cls: 'k' },
    { re: '#[\\da-fA-F]{3,8}\\b', cls: 'n' },
    { re: '-?\\d*\\.?\\d+(?:px|em|rem|%|vh|vw|vmin|vmax|s|ms|deg|fr|ch|ex|pt|dpi|dppx)?\\b', cls: 'n' },
    { re: '!important', cls: 'k' },
    { re: '--[\\w-]+', cls: 'v' },
    { re: '[\\w-]+(?=\\s*:[^:{;]*[;}\\n])', cls: 'p' },
    { re: '[.#][\\w-]+', cls: 't' },
  ],
  yaml: [
    { re: '(?<=^|\\s)#.*', cls: 'c' },
    { re: '^---$|^\\.\\.\\.$', cls: 'm' },
    { re: '(?<=^[ \\t]*(?:-[ \\t]+)?)[^\\s#:\'"\\-][^:#\\n]*?(?=:(?:[ \\t]|$))', cls: 'p' },
    { re: DQ, cls: 's' },
    { re: SQ, cls: 's' },
    { re: '[&*][\\w-]+', cls: 'm' },
    { re: '(?<=:[ \\t]*)(?:true|false|null|yes|no|on|off|~)(?=[ \\t]*$)', cls: 'n' },
    { re: '(?<=[:-][ \\t]*)-?' + NUM + '(?=[ \\t]*$)', cls: 'n' },
  ],
  ini: [
    { re: '^[ \\t]*[#;].*', cls: 'c' },
    { re: '(?<=\\s)#.*', cls: 'c' },
    { re: '^[ \\t]*\\[[^\\]\\n]*\\]', cls: 'k' },
    { re: '^[ \\t]*(?:export[ \\t]+)?[\\w.$"\'-]+(?=[ \\t]*[=:])', cls: 'p' },
    { re: '"""[\\s\\S]*?(?:"""|$)', cls: 's' },
    { re: DQ, cls: 's' },
    { re: SQ, cls: 's' },
    { re: '\\$\\{[^}\\n]*\\}|\\$\\w+', cls: 'v' },
    { re: '\\b(?:true|false|yes|no|on|off|null)\\b', cls: 'n' },
    { re: '(?<==[ \\t]*)-?' + NUM, cls: 'n' },
  ],
  sh: [
    { re: '(?<=^|\\s)#.*', cls: 'c' },
    { re: DQ, cls: 's' },
    { re: "'[^']*'?", cls: 's' },
    { re: '\\$\\{[^}\\n]*\\}|\\$[\\w@#?*!$-]', cls: 'v' },
    { re: '\\$\\w+', cls: 'v' },
    { re: '(?<=^|\\s)--?[\\w-]+', cls: 'a' },
    { re: NUM, cls: 'n' },
    { re: '[A-Za-z_][\\w-]*', cls: (w) => (SH_KEYWORDS.has(w) ? 'k' : '') },
  ],
  ps: [
    { re: '<#[\\s\\S]*?(?:#>|$)', cls: 'c' },
    { re: '#.*', cls: 'c' },
    { re: DQ, cls: 's' },
    { re: "'(?:[^']|'')*'?", cls: 's' },
    { re: '\\$[\\w:]+', cls: 'v' },
    { re: '(?<=\\s)-[A-Za-z]\\w*', cls: 'a' },
    { re: '\\b[A-Z][a-z]+-[A-Z]\\w+', cls: 'f' },
    { re: NUM, cls: 'n' },
    { re: '[A-Za-z_]\\w*', cls: (w) => (PS_KEYWORDS.has(w.toLowerCase()) ? 'k' : '') },
  ],
  bat: [
    { re: '^[ \\t]*(?:@?rem\\b|::).*', cls: 'c' },
    { re: DQ, cls: 's' },
    { re: '%~?[\\w]+%?|!\\w+!', cls: 'v' },
    { re: '^[ \\t]*:\\w+', cls: 'm' },
    {
      re: '\\b(?:echo|set|if|else|for|in|do|goto|call|exit|not|exist|defined|errorlevel|setlocal|endlocal|pushd|popd|cd|start|off|on)\\b',
      cls: 'k',
    },
  ],
  rb: [
    { re: '=begin[\\s\\S]*?(?:=end|$)', cls: 'c' },
    { re: HASH, cls: 'c' },
    { re: DQ, cls: 's' },
    { re: SQ, cls: 's' },
    { re: ':[A-Za-z_]\\w*[?!]?', cls: 'n' },
    { re: '@{1,2}\\w+', cls: 'v' },
    { re: NUM, cls: 'n' },
    {
      re: '[A-Za-z_]\\w*[?!]?',
      cls: wordClass(
        words(
          'alias and begin break case class def defined do else elsif end ensure for if in module next not or redo rescue retry return self super then undef unless until when while yield require require_relative attr_accessor attr_reader private protected public fn defmodule defp',
        ),
        words('true false nil'),
        new Set(),
      ),
    },
  ],
  php: [
    { re: BLOCK, cls: 'c' },
    { re: '(?://|#).*', cls: 'c' },
    { re: '<\\?php|\\?>', cls: 'm' },
    { re: DQ, cls: 's' },
    { re: SQ, cls: 's' },
    { re: '\\$\\w+', cls: 'v' },
    { re: NUM, cls: 'n' },
    { re: '[A-Za-z_]\\w*(?=\\s*\\()', cls: (w) => (C_KEYWORDS.has(w) ? 'k' : 'f') },
    { re: '[A-Za-z_]\\w*', cls: wordClass(words('echo array foreach elseif endif endforeach function fn class public private protected static return new use namespace if else while for as try catch throw extends implements interface trait const require include'), C_LITERALS, C_TYPES) },
  ],
  lua: [
    { re: '--\\[\\[[\\s\\S]*?(?:\\]\\]|$)', cls: 'c' },
    { re: '--.*', cls: 'c' },
    { re: DQ, cls: 's' },
    { re: SQ, cls: 's' },
    { re: NUM, cls: 'n' },
    { re: '[A-Za-z_]\\w*', cls: wordClass(words('and break do else elseif end for function goto if in local not or repeat return then until while'), words('true false nil'), new Set()) },
  ],
  vb: [
    { re: "'.*", cls: 'c' },
    { re: DQ, cls: 's' },
    { re: NUM, cls: 'n' },
    { re: '[A-Za-z_]\\w*', cls: (w) => (/^(dim|as|if|then|else|end|sub|function|for|next|each|in|to|while|wend|do|loop|select|case|return|private|public|class|module|new|set|let|const|byval|byref|and|or|not|true|false|nothing)$/i.test(w) ? 'k' : '') },
  ],
  lisp: [
    { re: ';.*', cls: 'c' },
    { re: DQ, cls: 's' },
    { re: ':[\\w-]+', cls: 'n' },
    { re: NUM, cls: 'n' },
    { re: '(?<=\\()[\\w*+!?<>=/-]+', cls: 'f' },
  ],
  tex: [
    { re: '%.*', cls: 'c' },
    { re: '\\\\[A-Za-z@]+', cls: 'k' },
    { re: '\\$[^$\\n]*\\$', cls: 's' },
    { re: '[{}\\[\\]]', cls: 'm' },
  ],
  md: [
    { re: '^```[\\s\\S]*?(?:^```|$(?![\\s\\S]))', cls: 's' },
    { re: '^#{1,6}[ \\t].*', cls: 'k' },
    { re: '`[^`\\n]+`', cls: 's' },
    { re: '\\*\\*[^*\\n]+\\*\\*|__[^_\\n]+__', cls: 'p' },
    { re: '!?\\[[^\\]\\n]*\\]\\([^)\\n]*\\)', cls: 'a' },
    { re: '^[ \\t]*(?:[-*+]|\\d+\\.)(?=[ \\t])', cls: 'n' },
    { re: '^>.*', cls: 'c' },
    { re: '^(?:-{3,}|\\*{3,}|_{3,})[ \\t]*$', cls: 'm' },
  ],
  diff: [
    { re: '^(?:\\+\\+\\+|---)[ \\t].*', cls: 'm' },
    { re: '^\\+.*', cls: 'add' },
    { re: '^-.*', cls: 'del' },
    { re: '^@@.*', cls: 'k' },
    { re: '^diff .*|^index .*', cls: 'm' },
  ],
  log: [
    { re: '\\b(?:ERROR|ERR|FATAL|CRITICAL|EXCEPTION|FAIL(?:ED)?)\\b.*', cls: 'del' },
    { re: '\\bWARN(?:ING)?\\b', cls: 'm' },
    { re: '\\b(?:INFO|NOTICE)\\b', cls: 'k' },
    { re: '\\b(?:DEBUG|TRACE|VERBOSE)\\b', cls: 'c' },
    { re: '\\d{4}-\\d\\d-\\d\\d[T ][\\d:.,]+Z?|\\b\\d\\d:\\d\\d:\\d\\d(?:[.,]\\d+)?\\b', cls: 'n' },
    { re: DQ, cls: 's' },
  ],
  gql: [],
  prisma: [],
  dbml: [],
  docker: [],
  make: [],
}

// схожие языки
const schemaLike: Rule[] = [
  { re: BLOCK, cls: 'c' },
  { re: '//.*|#.*', cls: 'c' },
  { re: "'''[\\s\\S]*?(?:'''|$)", cls: 's' },
  { re: DQ, cls: 's' },
  { re: SQ, cls: 's' },
  { re: BT, cls: 's' },
  { re: '@{1,2}[\\w.]+', cls: 'm' },
  { re: '\\[[^\\]\\n]*\\]', cls: 'a' },
  { re: NUM, cls: 'n' },
  { re: '[A-Za-z_]\\w*', cls: wordClass(SCHEMA_KEYWORDS, words('true false null'), C_TYPES) },
]
LANGS.gql = LANGS.prisma = LANGS.dbml = schemaLike
LANGS.docker = LANGS.sh
LANGS.make = [{ re: '^[\\w./%-]+(?=\\s*:(?!=))', cls: 'f' }, ...LANGS.sh]
LANGS.js = LANGS.c

const compiled = new Map<string, { re: RegExp; rules: Rule[] } | null>()

function compile(lang: string) {
  if (compiled.has(lang)) return compiled.get(lang)!
  const rules = LANGS[lang]
  const out = rules?.length ? { re: new RegExp(rules.map((r) => `(${r.re})`).join('|'), 'gm'), rules } : null
  compiled.set(lang, out)
  return out
}

/** Больше — без подсветки, чтобы не подвешивать интерфейс. */
export const HIGHLIGHT_LIMIT = 1_500_000

/** Плоский список токенов. */
export function tokenize(text: string, lang: string): Tok[] {
  if (lang === 'markup') return tokenizeMarkup(text)
  const c = text.length <= HIGHLIGHT_LIMIT ? compile(lang) : null
  if (!c) return [{ c: '', v: text }]
  const out: Tok[] = []
  const re = c.re
  re.lastIndex = 0
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    if (m[0] === '') {
      re.lastIndex++
      continue
    }
    if (m.index > last) out.push({ c: '', v: text.slice(last, m.index) })
    let gi = 1
    while (gi < m.length && m[gi] === undefined) gi++
    const rule = c.rules[gi - 1]
    const cls = typeof rule.cls === 'string' ? rule.cls : rule.cls(m[0])
    out.push({ c: cls, v: m[0] })
    last = m.index + m[0].length
  }
  if (last < text.length) out.push({ c: '', v: text.slice(last) })
  return out
}

const TAG_RE = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<![\w][^>]*>|<\?[\s\S]*?(?:\?>|$)|<\/?[\w:.-]+(?:[^>"']|"[^"]*"|'[^']*')*\/?>|&#?\w+;/g
const ATTR_RE = /("[^"]*"|'[^']*')|([\w:.@#-]+)(?=\s*=)|(<\/?[\w:.-]+|\/?>)/g

function tokenizeMarkup(text: string): Tok[] {
  if (text.length > HIGHLIGHT_LIMIT) return [{ c: '', v: text }]
  const out: Tok[] = []
  let last = 0
  TAG_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = TAG_RE.exec(text))) {
    if (m.index > last) out.push({ c: '', v: text.slice(last, m.index) })
    const t = m[0]
    if (t.startsWith('<!--')) out.push({ c: 'c', v: t })
    else if (t.startsWith('&')) out.push({ c: 'n', v: t })
    else if (t.startsWith('<!') || t.startsWith('<?')) out.push({ c: 'm', v: t })
    else {
      // внутри тега: имя, атрибуты, значения
      let p = 0
      ATTR_RE.lastIndex = 0
      let a: RegExpExecArray | null
      while ((a = ATTR_RE.exec(t))) {
        if (a.index > p) out.push({ c: '', v: t.slice(p, a.index) })
        out.push({ c: a[1] ? 's' : a[2] ? 'a' : 'g', v: a[0] })
        p = a.index + a[0].length
      }
      if (p < t.length) out.push({ c: '', v: t.slice(p) })
    }
    last = m.index + t.length
  }
  if (last < text.length) out.push({ c: '', v: text.slice(last) })
  return out
}

/** Токены по строкам (многострочные токены режутся). */
export function highlightLines(text: string, lang: string): Tok[][] {
  const lines: Tok[][] = [[]]
  for (const tok of tokenize(text, lang)) {
    const parts = tok.v.split('\n')
    parts.forEach((part, i) => {
      if (i > 0) lines.push([])
      if (part) lines[lines.length - 1].push({ c: tok.c, v: part.replace(/\r$/, '') })
    })
  }
  return lines
}

export const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Подсвеченный HTML (для блоков кода в Markdown). */
export function highlightHtml(text: string, lang: string): string {
  return tokenize(text, lang)
    .map((t) => (t.c ? `<span class="tk-${t.c}">${escapeHtml(t.v)}</span>` : escapeHtml(t.v)))
    .join('')
}

/** Язык по подписи блока кода в Markdown (```ts). */
export function langFromFence(info: string): string {
  const l = info.trim().toLowerCase().split(/\s+/)[0] ?? ''
  const map: Record<string, string> = {
    js: 'js', javascript: 'js', ts: 'js', typescript: 'js', jsx: 'js', tsx: 'js', json: 'json', jsonc: 'json',
    py: 'py', python: 'py', rb: 'rb', ruby: 'rb', php: 'php', go: 'c', golang: 'c', rust: 'c', rs: 'c', java: 'c',
    kotlin: 'c', kt: 'c', swift: 'c', c: 'c', cpp: 'c', 'c++': 'c', cs: 'c', csharp: 'c', dart: 'c', scala: 'c',
    sql: 'sql', pgsql: 'sql', postgres: 'sql', postgresql: 'sql', mysql: 'sql', sqlite: 'sql', plsql: 'sql', tsql: 'sql',
    sh: 'sh', bash: 'sh', shell: 'sh', zsh: 'sh', console: 'sh', powershell: 'ps', ps1: 'ps', bat: 'bat', cmd: 'bat',
    html: 'markup', xml: 'markup', svg: 'markup', vue: 'markup', css: 'css', scss: 'css', less: 'css',
    yaml: 'yaml', yml: 'yaml', toml: 'ini', ini: 'ini', env: 'ini', dockerfile: 'docker', docker: 'docker',
    makefile: 'make', diff: 'diff', patch: 'diff', md: 'md', markdown: 'md', lua: 'lua', prisma: 'prisma', dbml: 'dbml',
    graphql: 'gql', gql: 'gql', log: 'log',
  }
  return map[l] ?? (l ? 'c' : 'plain')
}
