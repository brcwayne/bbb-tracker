// Kareye yakın karo yerleşimi (squarified treemap): alan değerle orantılıdır.
export interface Oge {
  key: string
  deger: number
}
export type Yer = { x: number; y: number; w: number; h: number }

export function karola<T extends Oge>(items: T[], W: number, H: number): (T & Yer)[] {
  const dolu = items.filter((i) => i.deger > 0).sort((a, b) => b.deger - a.deger)
  const oran = (W * H) / (dolu.reduce((s, i) => s + i.deger, 0) || 1)
  let kalan = dolu.map((i) => ({ i, al: i.deger * oran }))
  let x = 0
  let y = 0
  let w = W
  let h = H
  const sonuc: (T & Yer)[] = []
  const toplam = (sira: typeof kalan) => sira.reduce((s, r) => s + r.al, 0)
  const enKotu = (sira: typeof kalan, kenar: number) => {
    const s = toplam(sira)
    const mx = sira[0].al
    const mn = sira[sira.length - 1].al
    return Math.max((kenar * kenar * mx) / (s * s), (s * s) / (kenar * kenar * mn))
  }
  while (kalan.length) {
    const kenar = Math.min(w, h)
    const sira = [kalan[0]]
    while (sira.length < kalan.length && enKotu([...sira, kalan[sira.length]], kenar) <= enKotu(sira, kenar)) {
      sira.push(kalan[sira.length])
    }
    kalan = kalan.slice(sira.length)
    const s = toplam(sira)
    if (w >= h) {
      const gen = s / h
      let cy = y
      for (const r of sira) {
        sonuc.push({ ...r.i, x, y: cy, w: gen, h: r.al / gen })
        cy += r.al / gen
      }
      x += gen
      w -= gen
    } else {
      const yuk = s / w
      let cx = x
      for (const r of sira) {
        sonuc.push({ ...r.i, x: cx, y, w: r.al / yuk, h: yuk })
        cx += r.al / yuk
      }
      y += yuk
      h -= yuk
    }
  }
  return sonuc
}

/** Ad, karonun içine kırpılmadan yazılabilir mi? */
export const sigar = (ad: string, w: number, h: number) => h >= 26 && w >= Math.min(ad.length, 14) * 8.5 + 18
