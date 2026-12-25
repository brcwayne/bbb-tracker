// Her sayfa Sanzo Wada'nın "A Dictionary of Colour Combinations" kitabından ayrı bir dörtlü kullanır.
type Dortlu = [string, string, string, string]

export const LEVHALAR: Record<string, Dortlu> = {
  panorama: ['#00978d', '#ffdd00', '#bb7125', '#1c4286'], // #247
  portfoyler: ['#006eb8', '#fdbf68', '#1e0e3f', '#fff200'], // #295
  kurumlar: ['#1a7444', '#fff200', '#cc1236', '#111314'], // #313
  pozisyonlar: ['#112f2c', '#96d1aa', '#b71f57', '#099197'], // #271
  aylik: ['#501345', '#f68c50', '#f8ed43', '#34454c'], // #253
  banka: ['#009465', '#f37420', '#eea78c', '#111314'], // #256
  temettu: ['#a72144', '#fff200', '#1a7444', '#34454c'], // #251
  vergi: ['#111314', '#1a7444', '#ae5224', '#f37f94'], // #242 (2. renk kâr, 3. renk zarar)
  ekle: ['#f15a30', '#f8ed43', '#bb7125', '#111314'], // #298
  log: ['#00b49b', '#f15a30', '#b6bfc1', '#111314'], // #340
  'h-hesaplar': ['#005b8d', '#f99d1b', '#709390', '#ae5224'], // #312
  'h-ozet': ['#253122', '#fdbf68', '#f8b6ba', '#986f2d'], // #342
  'h-harcamalar': ['#e2625e', '#ffdd00', '#00b49b', '#004f46'], // #284
  'h-taksitler': ['#40456a', '#fcb315', '#00939b', '#ae5224'], // #286
  'h-tekrarlar': ['#40456a', '#f8ed43', '#c7d14f', '#1e0e3f'], // #289
  'h-borclar': ['#78cdd0', '#bb7125', '#cab356', '#111314'], // #255
  'h-kisiler': ['#a62c37', '#fcb315', '#004f46', '#c0a9b3'], // #338
  'h-hesap': ['#4f4086', '#f99d1b', '#82241f', '#34454c'], // #335
}

const KOYU = '#111314'
const ACIK = '#ffffff'

function parlaklik(hex: string) {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function kontrast(a: string, b: string) {
  const [x, y] = [parlaklik(a), parlaklik(b)].sort((m, n) => n - m)
  return (x + 0.05) / (y + 0.05)
}

export const murekkep = (hex: string) => (kontrast(hex, KOYU) >= kontrast(hex, ACIK) ? KOYU : ACIK)

export function levhaDegiskenleri(sayfa: string): Record<string, string> {
  const renkler = LEVHALAR[sayfa] ?? LEVHALAR.panorama
  const v: Record<string, string> = {}
  renkler.forEach((c, i) => {
    v[`--p${i + 1}`] = c
    v[`--p${i + 1}i`] = murekkep(c)
  })
  // Açık zeminde yazı ve düğme rengi: levhanın en koyu rengi.
  const koyudan = [...renkler].sort((a, b) => kontrast(b, ACIK) - kontrast(a, ACIK))
  v['--vurgu'] = koyudan[0]
  // Koyu temada aynı iş için en açık renk.
  v['--vurgu-acik'] = koyudan[koyudan.length - 1]
  return v
}

export function levhaUygula(sayfa: string) {
  const kok = document.documentElement.style
  for (const [ad, deger] of Object.entries(levhaDegiskenleri(sayfa))) kok.setProperty(ad, deger)
}
