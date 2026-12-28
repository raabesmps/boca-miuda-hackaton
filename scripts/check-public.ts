// SPDX-License-Identifier: MIT
// Keeps the neutral rehearsal neutral: code, tests and automation must not
// name the story's characters. Those names are already public in the README;
// the point is that the rehearsal must not map its aliases to them.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

const ROOTS = ['src', 'tests', 'scripts', '.github']
const NAMES = ['Lourdes', 'Zuleide', 'Amaro', 'Dalva', 'Chico', 'Inácio', 'Inacio', 'Celina']
const PATTERN = new RegExp(`\\b(${NAMES.join('|')})\\b`, 'i')
const SELF = 'scripts/check-public.ts'
const TEXT = /\.(ts|vue|js|mjs|json|css|html|md|ya?ml)$/

export function scanText(file: string, text: string): string[] {
  return text
    .split('\n')
    .flatMap((line, i) => (PATTERN.test(line) ? [`${file}:${i + 1}: names a character`] : []))
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules') continue
    const full = join(dir, name)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (TEXT.test(name)) out.push(full)
  }
  return out
}

export function checkPublic(root: string): string[] {
  const problems: string[] = []
  for (const top of ROOTS) {
    let files: string[] = []
    try {
      files = walk(join(root, top))
    } catch {
      continue
    }
    for (const file of files) {
      const rel = relative(root, file).split(sep).join('/')
      if (rel === SELF) continue
      problems.push(...scanText(rel, readFileSync(file, 'utf8')))
    }
  }
  return problems
}

function main(): number {
  const problems = checkPublic(process.cwd())
  for (const p of problems) console.error(`public: ${p}`)
  if (problems.length === 0) console.log('public: ok')
  return problems.length === 0 ? 0 : 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(main())
