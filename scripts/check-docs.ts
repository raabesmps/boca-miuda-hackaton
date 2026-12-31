// SPDX-License-Identifier: MIT
// Documentation checks with no dependencies: relative links, referenced files,
// heading anchors, and conventional PR titles. External URLs are not fetched,
// so the result never depends on the network.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

const SKIP_DIRS = new Set(['node_modules', 'dist', 'dist-inspector', '.git', '.serena', '.claude', 'playwright-report', 'test-results', 'coverage'])
const TYPES = ['feat', 'fix', 'docs', 'test', 'refactor', 'perf', 'build', 'ci', 'chore']
const TITLE = new RegExp(`^(${TYPES.join('|')})(\\([a-z0-9][a-z0-9-]*\\))?!?: \\S.*$`)
const MAX_TITLE = 72

export function checkTitle(raw: string): string | null {
  const title = (raw.split('\n')[0] ?? '').trim().replace(/ \(#\d+\)$/, '')
  if (!TITLE.test(title)) return `"${title}" is not a conventional title: type(scope): subject, with type in ${TYPES.join(', ')}`
  if (title.length > MAX_TITLE) return `"${title}" is longer than ${MAX_TITLE} characters`
  return null
}

const stripCode = (text: string): string =>
  text.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[ \t]*$/gm, (m) => m.replace(/[^\n]/g, ' ')).replace(/`[^`\n]*`/g, (m) => ' '.repeat(m.length))

export function findLinks(markdown: string): string[] {
  const text = stripCode(markdown)
  const found: string[] = []
  for (const m of text.matchAll(/!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) found.push(m[1] as string)
  for (const m of text.matchAll(/\b(?:src|href)\s*=\s*"([^"]+)"/g)) found.push(m[1] as string)
  return found
}

export function slugify(heading: string): string {
  return heading
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[`*_~]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s/g, '-')
}

export function anchorsOf(markdown: string): Set<string> {
  const seen = new Map<string, number>()
  const out = new Set<string>()
  for (const line of stripCode(markdown).split('\n')) {
    const m = /^ {0,3}#{1,6}\s+(.+?)\s*#*\s*$/.exec(line)
    if (!m) continue
    const base = slugify(m[1] as string)
    const n = seen.get(base) ?? 0
    seen.set(base, n + 1)
    out.add(n === 0 ? base : `${base}-${n}`)
  }
  return out
}

function markdownFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue
    const full = join(dir, name)
    if (statSync(full).isDirectory()) markdownFiles(full, out)
    else if (name.endsWith('.md')) out.push(full)
  }
  return out
}

export function checkDocs(root: string): string[] {
  const problems: string[] = []
  const cache = new Map<string, Set<string>>()
  const anchors = (file: string): Set<string> => {
    if (!cache.has(file)) cache.set(file, anchorsOf(readFileSync(file, 'utf8')))
    return cache.get(file) as Set<string>
  }
  for (const file of markdownFiles(root)) {
    const rel = relative(root, file).split(sep).join('/')
    for (const target of findLinks(readFileSync(file, 'utf8'))) {
      if (/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(target)) continue
      const [pathPart = '', fragment] = target.split('#') as [string, string?]
      const clean = decodeURIComponent((pathPart.split('?')[0] ?? ''))
      const dest = clean === '' ? file : resolve(dirname(file), clean)
      if (!dest.startsWith(resolve(root))) problems.push(`${rel}: "${target}" points outside the repository`)
      else if (!existsSync(dest)) problems.push(`${rel}: "${target}" does not exist`)
      else if (fragment && dest.endsWith('.md') && !anchors(dest).has(decodeURIComponent(fragment).toLowerCase()))
        problems.push(`${rel}: "${target}" has no matching heading`)
    }
  }
  return problems
}

function main(): number {
  const args = process.argv.slice(2)
  const at = args.indexOf('--title')
  let failed = false
  if (at !== -1) {
    const error = checkTitle(args[at + 1] ?? '')
    if (error) {
      console.error(`title: ${error}`)
      failed = true
    } else console.log('title: ok')
  } else {
    const problems = checkDocs(process.cwd())
    for (const p of problems) console.error(`docs: ${p}`)
    if (problems.length > 0) failed = true
    else console.log(`docs: ok (${markdownFiles(process.cwd()).length} markdown files)`)
  }
  return failed ? 1 : 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(main())
