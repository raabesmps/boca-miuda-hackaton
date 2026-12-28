import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { anchorsOf, checkDocs, checkTitle, findLinks, slugify } from '../../scripts/check-docs.ts'
import { checkPublic, scanText } from '../../scripts/check-public.ts'

// Built from parts so this file does not trip the guard it tests.
const NAME_A = ['Zu', 'leide'].join('')
const NAME_B = ['Ama', 'ro'].join('')
const NAME_C = ['Lour', 'des'].join('')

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

describe('neutral content guard', () => {
  it('flags a character name in code or tests', () => {
    expect(scanText('src/x.ts', `const a = 'ok'\nconst ${NAME_B.toLowerCase()} = 1`)).toEqual(['src/x.ts:2: names a character'])
  })

  it('leaves the documentation roots alone and scans code, tests and automation', () => {
    const root = tree({ 'README.md': NAME_C, 'src/a.ts': 'neutral', 'tests/b.spec.ts': 'neutral', '.github/workflows/ci.yml': 'name: CI' })
    expect(checkPublic(root)).toEqual([])
    const bad = tree({ 'tests/b.spec.ts': `it('${NAME_A} passes it on')` })
    expect(checkPublic(bad)).toEqual(['tests/b.spec.ts:1: names a character'])
  })
})
