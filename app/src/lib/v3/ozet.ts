/** V3 sayfalarının üstündeki özetler için küçük, saf hesaplar. */
import type { PersonalTx, Snapshot } from '../data/types'

export interface IzgaraYili {
  yil: string
  toplam: number
  aylar: (Snapshot | null)[]
}

/** Kâr ya da zararı olan yıllar, yeniden eskiye. */
export function yilIzgarasi(snaps: Snapshot[]): IzgaraYili[] {
  const harita = new Map<string, IzgaraYili>()
  for (const s of snaps) {
    const yil = s.tarih.slice(0, 4)
    const g = harita.get(yil) ?? { yil, toplam: 0, aylar: Array<Snapshot | null>(12).fill(null) }
    g.aylar[Number(s.tarih.slice(5, 7)) - 1] = s
    g.toplam += s.netKZ_usd
    harita.set(yil, g)
  }
  return [...harita.values()]
    .filter((g) => g.aylar.some((a) => a && Math.abs(a.netKZ_usd) >= 0.005))
    .sort((a, b) => b.yil.localeCompare(a.yil))
}

export function yillikToplam<T>(rows: T[], tarih: (r: T) => string, tutar: (r: T) => number) {
  const harita = new Map<string, number>()
  for (const r of rows) {
    const yil = tarih(r).slice(0, 4)
    harita.set(yil, (harita.get(yil) ?? 0) + tutar(r))
  }
  return [...harita.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([yil, toplam]) => ({ yil, toplam }))
}

export function sonAylar(today: string, n: number): string[] {
  const [y, m] = today.split('-').map(Number)
  return Array.from({ length: n }, (_, i) => {
    const t = y * 12 + (m - 1) - (n - 1 - i)
    return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`
  })
}

const gunEkle = (iso: string, gun: number) => {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + gun)).toISOString().slice(0, 10)
}

/** Penceredeki giderler ve tarihi geçtiği halde onaylanmamış planlılar, erkenden geçe. */
export function yaklasanOdemeler(rows: PersonalTx[], today: string, gun = 30): PersonalTx[] {
  const son = gunEkle(today, gun)
  return rows
    .filter(
      (r) =>
        r.tur === 'GIDER' &&
        r.durum !== 'atlandi' &&
        r.tarih <= son &&
        (r.tarih > today || r.durum === 'planlandi'),
    )
    .sort((a, b) => a.tarih.localeCompare(b.tarih))
}

export function ayGiderleri(
  rows: PersonalTx[],
  ay: string,
  today: string,
  cevir: (tutar: number, para: PersonalTx['paraBirimi']) => number,
) {
  const harita = new Map<string, { kod: string; toplam: number; adet: number }>()
  let toplam = 0
  for (const r of rows) {
    if (r.tur !== 'GIDER' || r.durum || r.tarih > today || !r.tarih.startsWith(ay)) continue
    const t = cevir(r.tutar, r.paraBirimi)
    const k = harita.get(r.kategori) ?? { kod: r.kategori, toplam: 0, adet: 0 }
    k.toplam += t
    k.adet += 1
    toplam += t
    harita.set(r.kategori, k)
  }
  return { toplam, kategoriler: [...harita.values()].sort((a, b) => b.toplam - a.toplam) }
}

export function aylaraBol<T extends { tarih: string }>(rows: T[]): { ay: string; rows: T[] }[] {
  const sonuc: { ay: string; rows: T[] }[] = []
  for (const r of rows) {
    const ay = r.tarih.slice(0, 7)
    const son = sonuc[sonuc.length - 1]
    if (son?.ay === ay) son.rows.push(r)
    else sonuc.push({ ay, rows: [r] })
  }
  return sonuc
}
