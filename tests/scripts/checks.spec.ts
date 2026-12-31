import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { anchorsOf, checkDocs, checkTitle, findLinks, slugify } from '../../scripts/check-docs.ts'
import { buildMatchers, parseTerms, run, scanText, scanTree } from '../../scripts/confidential-guard.ts'

// Synthetic terms only. The real list never appears in the repository.
const TERMS = 'zorblax\nquuxmore'

const dirs: string[] = []
function tree(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'bm-docs-'))
  dirs.push(root)
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })))

describe('pull request titles', () => {
  it.each([
    'feat(engine): add the event-driven engine',
    'fix(save)!: refuse a later version',
    'ci: add checks',
    'docs(readme): update status (#12)',
  ])('accepts %s', (title) => expect(checkTitle(title)).toBeNull())

  it.each(['Update stuff', 'feat: ', 'feature(engine): x', 'feat(Engine): x', `feat(a): ${'x'.repeat(80)}`])('rejects %s', (title) =>
    expect(checkTitle(title)).not.toBeNull(),
  )

  it('looks only at the first line', () => expect(checkTitle('fix(app): one\n\nbody that is not a title')).toBeNull())
})

describe('link extraction', () => {
  it('finds markdown and html targets', () => {
    expect(findLinks('[a](docs/a.md) ![b](art/b.png "t") <img src="art/c.svg"> <a href="x.md#y">z</a>')).toEqual([
      'docs/a.md',
      'art/b.png',
      'art/c.svg',
      'x.md#y',
    ])
  })

  it('ignores code', () => {
    expect(findLinks('`[a](nope.md)`\n```\n[b](nope2.md)\n```\n[c](ok.md)')).toEqual(['ok.md'])
  })

  it('builds anchors like the site does, including repeated headings', () => {
    expect(slugify('Releases and recovery')).toBe('releases-and-recovery')
    expect([...anchorsOf('# A b\n## A b\n## Visão · geral\n```\n# no\n```')]).toEqual(['a-b', 'a-b-1', 'visão--geral'])
  })
})

describe('checking a documentation tree', () => {
  it('passes when every target exists', () => {
    const root = tree({ 'README.md': '[g](docs/g.md#top) ![i](art/i.png) [s](#intro)\n# Intro', 'docs/g.md': '# Top', 'art/i.png': 'x' })
    expect(checkDocs(root)).toEqual([])
  })

  it('reports a missing file, a missing heading, and a path outside the repository', () => {
    const root = tree({ 'README.md': '[a](nope.md) [b](docs/g.md#missing) [c](../outside.md)', 'docs/g.md': '# Top' })
    const problems = checkDocs(root)
    expect(problems).toHaveLength(3)
    expect(problems.join('\n')).toMatch(/nope\.md.*does not exist/)
    expect(problems.join('\n')).toMatch(/missing.*no matching heading/)
    expect(problems.join('\n')).toMatch(/outside the repository/)
  })

  it('does not fetch external links', () => {
    expect(checkDocs(tree({ 'README.md': '[x](https://example.invalid/never) [m](mailto:a@b.c)' }))).toEqual([])
  })
})

describe('confidential guard', () => {
  const matchers = buildMatchers(parseTerms(TERMS))

  it('parses a list, ignoring blanks and comments', () => {
    expect(parseTerms('a\n\n# note\r\n b \n')).toEqual(['a', 'b'])
    expect(parseTerms(undefined)).toEqual([])
  })

  it('reports position and term number, never the text', () => {
    const hits = scanText('src/x.ts', "ok\nconst a = 'Zorblax'", matchers)
    expect(hits).toEqual(['src/x.ts:2 (term #1)'])
    expect(hits.join()).not.toMatch(/zorblax/i)
  })

  it('matches whole words only and treats terms as literals', () => {
    expect(scanText('f', 'zorblaxes', matchers)).toEqual([])
    expect(scanText('f', 'x', buildMatchers(['a.c']))).toEqual([])
    expect(scanText('f', 'abc', buildMatchers(['a.c']))).toEqual([])
    expect(scanText('f', 'a.c', buildMatchers(['a.c']))).toEqual(['f:1 (term #1)'])
  })

  it('scans code, tests and automation, and leaves the public documents alone', () => {
    const ok = tree({ 'src/a.ts': 'neutral', 'tests/b.spec.ts': 'neutral', '.github/workflows/ci.yml': 'name: CI', 'README.md': 'zorblax' })
    expect(scanTree(ok, matchers)).toEqual([])
    const bad = tree({ 'tests/b.spec.ts': "it('quuxmore passes it on')", 'scripts/g.ts': 'zorblax' })
    expect(scanTree(bad, matchers).sort()).toEqual(['scripts/g.ts:1 (term #1)', 'tests/b.spec.ts:1 (term #2)'])
  })

  it('fails, loudly, when there is no list; never succeeds silently', () => {
    const root = tree({ 'src/a.ts': 'neutral' })
    expect(run({}, root)).toBe(2)
    expect(run({ GUARD_TERMS: '\n  \n' }, root)).toBe(2)
    expect(run({ GUARD_TERMS_FILE: join(root, 'missing.txt') }, root)).toBe(2)
  })

  it('checks the tree, the commit messages and the title in a repository', () => {
    const git = (root: string, ...args: string[]) =>
      execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args], { stdio: 'ignore' })
    const make = (message: string) => {
      const root = tree({ 'src/a.ts': 'neutral' })
      git(root, 'init', '-q')
      git(root, 'add', '.')
      git(root, 'commit', '-q', '-m', message)
      return root
    }
    const env = { GUARD_TERMS: TERMS }
    expect(run(env, make('feat: neutral'))).toBe(0)
    expect(run(env, make('feat: mentions zorblax'))).toBe(1)
    expect(run({ ...env, GUARD_TITLE: 'fix: quuxmore' }, make('feat: neutral'))).toBe(1)
    expect(run({ GUARD_TERMS_FILE: join(make('feat: neutral'), 'x') }, make('feat: neutral'))).toBe(2)
    // This test is bound by about 25 synchronous child processes (git init, add, commit, guard runs).
    // Measured: 1.4 s on an idle machine, 9.2 s under 8 busy loops, against vitest's 5 s default. Not a hang.
  }, 30_000)
})
