import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const dosyalar = (dizin: string): string[] =>
  readdirSync(dizin).flatMap((ad) => {
    const yol = join(dizin, ad)
    return statSync(yol).isDirectory() ? dosyalar(yol) : yol.endsWith('.svelte') ? [yol] : []
  })

describe('V3 renk adları', () => {
  it('bileşenlerin yedek renkle kullandığı her adı tanımlar, yoksa açık zeminde koyu tema rengi kalır', () => {
    const css = readFileSync('src/v3.css', 'utf8')
    const kullanilan = new Set(
      dosyalar('src').flatMap((yol) => [...readFileSync(yol, 'utf8').matchAll(/var\((--[a-z0-9-]+),\s*(?:#|rgb)/g)].map((m) => m[1])),
    )
    const eksik = [...kullanilan].filter((ad) => !new RegExp(`^\\s*${ad}:`, 'm').test(css))
    expect(eksik).toEqual([])
  })
})
