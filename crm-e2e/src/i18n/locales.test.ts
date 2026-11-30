import { describe, expect, it } from 'vitest'
import { resources } from './index'

type Tree = { [k: string]: string | Tree }
const keys = (o: Tree, prefix = ''): string[] =>
  Object.entries(o).flatMap(([k, v]) => (typeof v === 'string' ? [`${prefix}${k}`] : keys(v, `${prefix}${k}.`)))
const vars = (s: string) => [...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort().join(',')

describe('locales', () => {
  const en = resources.en as Record<string, Tree>
  const ta = resources.ta as Record<string, Tree>

  it('has the same namespaces in English and Tamil', () => {
    expect(Object.keys(ta).sort()).toEqual(Object.keys(en).sort())
  })

  for (const ns of Object.keys(en)) {
    // Tamil may lag behind English (new text is added in English first; i18next falls back to English),
    // but every Tamil key must exist in English and use the same placeholders.
    it(`${ns}: every Tamil key exists in English with the same placeholders`, () => {
      const enKeys = new Set(keys(en[ns]))
      const taKeys = keys(ta[ns])
      expect(taKeys.filter((k) => !enKeys.has(k))).toEqual([])
      const get = (o: Tree, k: string) => k.split('.').reduce<string | Tree>((acc, p) => (acc as Tree)[p], o) as string
      for (const k of taKeys) expect(vars(get(ta[ns], k)), `${ns}:${k}`).toBe(vars(get(en[ns], k)))
    })
  }
})
