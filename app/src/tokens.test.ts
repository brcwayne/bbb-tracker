// @vitest-environment node
// DESIGN.md bekçisi: boşluk, yazı boyutu, köşe ve kırılım değerleri yalnız tokens.css ölçeğinden gelir.
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('.', import.meta.url))
const walk = (d: string): string[] =>
  readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]))

const PROP = /(?<![\w-])(font|font-size|gap|row-gap|column-gap|padding(?:-[a-z-]+)?|margin(?:-[a-z-]+)?|border-radius|border-(?:top|bottom)-(?:left|right)-radius)\s*:\s*([^;{}"]+)/g
const BREAKPOINTS = ['max-width: 671px', 'max-width: 1055px', 'min-width: 672px', 'min-width: 1056px', 'min-width: 1312px']

/** Bir dosyadaki ölçek dışı bildirimler. SVG <text> içindeki boyutlar çizim birimidir, sayılmaz. */
function violations(file: string, source: string): string[] {
  const markup = file.endsWith('.css') ? source : source.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<text[\s\S]*?<\/text\s*>/g, '')
  const css = markup.replace(/\/\*[\s\S]*?\*\//g, '').replace(/style=\{[^}]*font-size:\s*\d+px[^}]*\}/g, '')
  const out: string[] = []
  for (const [decl, , value] of css.matchAll(PROP)) {
    // 0 ve 1px (kıl çizgi) serbest; em, metne göreli olduğu için serbest.
    if (/(?<![\w.-])(?!(?:0|1px)(?![\w.]))\d*\.?\d+(px|rem)\b/.test(value)) out.push(decl.trim())
  }
  for (const [, query] of css.matchAll(/@media[^{]*\(((?:max|min)-width:[^)]*)\)/g)) {
    if (!BREAKPOINTS.includes(query.trim())) out.push(`@media (${query})`)
  }
  return out
}

describe('tasarım token ölçeği', () => {
  it('bekçi ham değeri yakalar', () => {
    expect(violations('a.css', 'a { padding: 7px; }')).toHaveLength(1)
    expect(violations('a.css', 'a { padding: var(--space-03) 0 1px; }')).toHaveLength(0)
    expect(violations('a.css', '@media (max-width: 600px) {}')).toHaveLength(1)
  })

  it('hiçbir stil ölçek dışı değer kullanmaz', () => {
    const found = walk(root)
      .filter((f) => /\.(svelte|css)$/.test(f) && !f.endsWith('tokens.css'))
      .flatMap((f) => violations(f, readFileSync(f, 'utf8')).map((v) => `${relative(root, f)}: ${v}`))
    expect(found).toEqual([])
  })
})
