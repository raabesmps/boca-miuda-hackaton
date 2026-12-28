// SPDX-License-Identifier: MIT
// Confidential guard. The list of reserved terms is NOT in this repository: it
// comes from the environment (GUARD_TERMS, one term per line, or
// GUARD_TERMS_FILE). Without a usable list the guard fails; it never passes
// silently. It prints only `file:line` and the position of the matching term
// in the list, never the term, the matched text, a pattern or the list.
//
// Scope: code, tests, scripts and automation. The public design documents may
// name the characters; the rehearsal code must not.
// In CI this file runs from the trusted default branch and only reads the
// candidate tree as data. It never executes anything from the candidate.
import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

const ROOTS = ['src', 'tests', 'scripts', '.github']
const FILES = ['package.json', 'index.html', 'CONTRIBUTING.md', 'CONTRIBUTORS.md']
const TEXT = /\.(ts|vue|js|mjs|json|css|html|md|ya?ml|txt)$/
const MAX_BYTES = 2_000_000

export type Matcher = { test(text: string): number }

export function parseTerms(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(/\r?\n/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0 && !t.startsWith('#'))
}

export function buildMatchers(terms: string[]): RegExp[] {
  return terms.map(
    (t) =>
      new RegExp(`(?<![\\p{L}\\p{N}])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu'),
  )
}

/** Returns `where:line (term #n)` for every hit. Never includes the text. */
export function scanText(where: string, text: string, matchers: RegExp[]): string[] {
  const hits: string[] = []
  text.split('\n').forEach((line, i) => {
    matchers.forEach((m, n) => {
      if (m.test(line)) hits.push(`${where}:${i + 1} (term #${n + 1})`)
    })
  })
  return hits
}

function walk(dir: string, out: string[]): void {
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return
  }
  for (const name of names) {
    if (name === 'node_modules' || name === '.git') continue
    const full = join(dir, name)
    const st = lstatSync(full) // lstat: a symlink in the candidate is never followed
    if (st.isSymbolicLink()) continue
    if (st.isDirectory()) walk(full, out)
    else if (st.isFile() && st.size <= MAX_BYTES && TEXT.test(name)) out.push(full)
  }
}

export function scanTree(root: string, matchers: RegExp[]): string[] {
  const files: string[] = []
  for (const top of ROOTS) walk(join(root, top), files)
  for (const f of FILES) {
    try {
      if (lstatSync(join(root, f)).isFile()) files.push(join(root, f))
    } catch {
      /* optional file */
    }
  }
  return files.flatMap((f) =>
    scanText(relative(root, f).split(sep).join('/'), readFileSync(f, 'utf8'), matchers),
  )
}

function messages(root: string, base: string | undefined, head: string | undefined): string[] {
  const range = base && head && !/^0+$/.test(base) ? [`${base}..${head}`] : ['-1']
  const out = execFileSync('git', ['-C', root, 'log', '--format=%H%x1f%B%x1e', ...range], {
    encoding: 'utf8',
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1' },
  })
  return out
    .split('\x1e')
    .map((r) => r.trim())
    .filter(Boolean)
    .flatMap((r) => {
      const [sha = '', body = ''] = r.split('\x1f')
      return [`commit ${sha.slice(0, 7)}\n${body}`]
    })
}

export function run(env: NodeJS.ProcessEnv, root: string): number {
  let raw = env.GUARD_TERMS
  if (!raw && env.GUARD_TERMS_FILE) {
    try {
      raw = readFileSync(env.GUARD_TERMS_FILE, 'utf8')
    } catch {
      raw = undefined
    }
  }
  const terms = parseTerms(raw)
  if (terms.length === 0) {
    console.error('guard: COULD NOT RUN. No list of reserved terms is available; failing on purpose.')
    return 2
  }
  const matchers = buildMatchers(terms)
  const problems = scanTree(root, matchers)
  try {
    for (const m of messages(root, env.GUARD_BASE_SHA, env.GUARD_HEAD_SHA)) {
      const [where = '', ...rest] = m.split('\n')
      problems.push(...scanText(where, rest.join('\n'), matchers).map((p) => p.replace(/:\d+ /, ' ')))
    }
  } catch {
    console.error('guard: COULD NOT READ commit messages; failing on purpose.')
    return 2
  }
  if (env.GUARD_TITLE) {
    problems.push(...scanText('pull request title', env.GUARD_TITLE, matchers).map((p) => p.replace(/:\d+ /, ' ')))
  }
  for (const p of problems) console.error(`guard: reserved term at ${p}`)
  if (problems.length === 0) console.log(`guard: ok (${terms.length} terms checked)`)
  return problems.length === 0 ? 0 : 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(run(process.env, process.argv[2] ?? process.cwd()))
}
