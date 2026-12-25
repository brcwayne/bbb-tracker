import { describe, it, expect } from 'vitest'
import { yilIzgarasi, yillikToplam, sonAylar, yaklasanOdemeler, ayGiderleri, aylaraBol } from './ozet'
import type { PersonalTx, Snapshot } from '../data/types'

const snap = (tarih: string, netKZ_usd: number) => ({ tarih, netKZ_usd }) as Snapshot
const tx = (o: Partial<PersonalTx>) =>
  ({ id: o.tarih, tur: 'GIDER', tutar: 100, paraBirimi: 'TRY', kategori: 'market', ...o }) as PersonalTx

describe('v3 özetleri', () => {
  it('keeps only years that have profit or loss, newest first, months in place', () => {
    const g = yilIzgarasi([snap('2019-05-31', 0), snap('2021-03-31', 175), snap('2024-01-31', -20), snap('2024-02-29', 50)])
    expect(g.map((y) => y.yil)).toEqual(['2024', '2021'])
    expect(g[0].toplam).toBe(30)
    expect(g[0].aylar[1]?.netKZ_usd).toBe(50)
    expect(g[1].aylar[0]).toBeNull()
  })

  it('sums rows per year, oldest first', () => {
    const r = [{ t: '2024-02-01', n: 3 }, { t: '2023-01-01', n: 1 }, { t: '2024-03-01', n: 4 }]
    expect(yillikToplam(r, (x) => x.t, (x) => x.n)).toEqual([
      { yil: '2023', toplam: 1 },
      { yil: '2024', toplam: 7 },
    ])
  })

  it('lists the last n month keys across a year boundary', () => {
    expect(sonAylar('2026-02-10', 3)).toEqual(['2025-12', '2026-01', '2026-02'])
  })

  it('returns unpaid expenses due within the window, plus planned ones still waiting', () => {
    const rows = [
      tx({ tarih: '2026-09-07', durum: 'planlandi' }),
      tx({ tarih: '2026-09-20' }),
      tx({ tarih: '2026-09-30', durum: 'atlandi' }),
      tx({ tarih: '2026-12-30', durum: 'planlandi' }),
      tx({ tarih: '2026-09-08' }),
      tx({ tarih: '2026-09-25', tur: 'GELIR' }),
    ]
    expect(yaklasanOdemeler(rows, '2026-09-08', 30).map((r) => r.tarih)).toEqual(['2026-09-07', '2026-09-20'])
  })

  it('totals one month of realised expenses by category, converted', () => {
    const rows = [
      tx({ tarih: '2026-09-02', tutar: 100 }),
      tx({ tarih: '2026-09-03', tutar: 2, paraBirimi: 'USD', kategori: 'yemek' }),
      tx({ tarih: '2026-09-20', tutar: 999 }),
      tx({ tarih: '2026-09-01', tutar: 999, durum: 'planlandi' }),
      tx({ tarih: '2026-08-01', tutar: 999 }),
    ]
    const r = ayGiderleri(rows, '2026-09', '2026-09-08', (t, c) => (c === 'USD' ? t * 40 : t))
    expect(r.toplam).toBe(180)
    expect(r.kategoriler).toEqual([
      { kod: 'market', toplam: 100, adet: 1 },
      { kod: 'yemek', toplam: 80, adet: 1 },
    ])
  })

  it('groups already-sorted rows into months', () => {
    const g = aylaraBol([{ tarih: '2026-09-02' }, { tarih: '2026-09-01' }, { tarih: '2026-08-31' }])
    expect(g.map((x) => [x.ay, x.rows.length])).toEqual([['2026-09', 2], ['2026-08', 1]])
  })
})
