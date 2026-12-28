import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import * as engineApi from '../../src/engine'

const dir = join(__dirname, '..', '..', 'src', 'app')
const files = readdirSync(dir).filter((f) => /\.(ts|vue)$/.test(f))
const source = (f: string) => readFileSync(join(dir, f), 'utf8')

describe('the interface stays on the public projection', () => {
  it('does not export the internal view from the engine API', () => {
    expect(Object.keys(engineApi)).not.toContain('internalView')
    expect(Object.keys(engineApi)).toContain('publicView')
  })

  it('imports the engine only through its index', () => {
    for (const f of files) expect(source(f), f).not.toMatch(/from ['"]\.\.\/engine\/[^'"]+['"]/)
  })

  it('keeps the engine instance inside useGame', () => {
    const owners = files.filter((f) => /createEngine\(/.test(source(f)))
    expect(owners).toEqual(['useGame.ts'])
  })

  it('gives components types and the composable, never the engine', () => {
    for (const f of files.filter((x) => x.endsWith('.vue'))) {
      const imports = source(f).match(/import[^\n]*from ['"]\.\.\/engine['"]/g) ?? []
      for (const line of imports) expect(line, f).toMatch(/^import type /)
      expect(source(f), f).not.toMatch(/\bengine\b\s*[.[]/)
    }
  })

  it('does not return the engine or its state from useGame', () => {
    const ret = source('useGame.ts').split('return {').pop() ?? ''
    expect(ret).not.toMatch(/\bengine\b|\bstate\b/)
  })
})
