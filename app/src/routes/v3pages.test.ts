import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { render, fireEvent } from '@testing-library/svelte'
import { get } from 'svelte/store'
import { fixture } from '../fixtures/dataset'
import { createAppStore, load } from '../lib/data/store'
import { setUiMode } from '../lib/settings.svelte'
import type { Dataset } from '../lib/data/types'
import Portfoyler from './Portfoyler.svelte'
import Kurumlar from './Kurumlar.svelte'
import Pozisyonlar from './Pozisyonlar.svelte'
import AylikRapor from './AylikRapor.svelte'
import Banka from './Banka.svelte'
import Temettu from './Temettu.svelte'
import Vergi from './Vergi.svelte'
import Log from './Log.svelte'
import EkleKaydi from './EkleKaydi.svelte'
import Harcamalar from './hesaplar/Harcamalar.svelte'
import Ozet from './hesaplar/Ozet.svelte'
import Tekrarlayanlar from './hesaplar/Tekrarlayanlar.svelte'
import Borclar from './hesaplar/Borclar.svelte'
import Hesaplar from './hesaplar/Hesaplar.svelte'
import Taksitler from './hesaplar/Taksitler.svelte'

const planli = {
  ...fixture.personalTx![0],
  id: 'px_plan',
  tarih: '2026-09-23',
  aciklama: 'Youtube',
  tutar: 240,
  durum: 'planlandi' as const,
  taksitPlaniId: null,
}
const data: Dataset = { ...fixture, personalTx: [...fixture.personalTx!, planli] }
const today = '2026-09-10'

async function state() {
  const s = createAppStore()
  const source = { id: 'local' as const, load: () => Promise.resolve(data) }
  await load(s, source)
  return { store: s, source, ...get(s) }
}

const kapak = (c: HTMLElement) => c.querySelector('[data-testid="v3-kapak"]')?.textContent ?? ''
const karolar = (c: HTMLElement) => [...c.querySelectorAll<HTMLButtonElement>('.v3-plaka button.karo')]
const karoAdlari = (c: HTMLElement) => karolar(c).map((k) => k.getAttribute('aria-label')).join(' | ')

describe('V3 sayfaları', () => {
  beforeEach(() => setUiMode('v3'))
  afterEach(() => setUiMode('classic'))

  it('Portföyler: a tile per portfolio and opens one', async () => {
    const v = await state()
    const { container } = render(Portfoyler, { props: { dataset: v.dataset, view: v.derived } })
    expect(kapak(container)).toContain('Portföylerdeki açık değer')
    expect(karolar(container).length).toBeGreaterThan(0)
    const ilk = karolar(container)[0]
    await fireEvent.click(ilk)
    expect(ilk.getAttribute('aria-pressed')).toBe('true')
    expect(container.querySelector('.v2-bento-grid')).toBeNull()
  })

  it('Kurumlar: a tile per institution and selects one', async () => {
    const v = await state()
    const { container } = render(Kurumlar, { props: { dataset: v.dataset, view: v.derived } })
    expect(kapak(container)).toContain('Kurumlarda duran')
    const ilk = karolar(container)[0]
    await fireEvent.click(ilk)
    expect(ilk.getAttribute('aria-pressed')).toBe('true')
    expect(container.querySelector('.v2-broker-pills')).toBeNull()
  })

  it('Pozisyonlar: shows a scorecard instead of the KPI boxes', async () => {
    const v = await state()
    const { container } = render(Pozisyonlar, { props: { dataset: v.dataset, derived: v.derived } })
    expect(container.querySelector('[data-testid="v3-karne"]')?.textContent).toMatch(/\d+ tanesi kârlı/)
    expect(karoAdlari(container)).toContain('Kârlı')
    expect(container.querySelector('.kpi-band')).toBeNull()
  })

  it('Aylık: grid holds only years with movement and picks a month', async () => {
    const v = await state()
    const { container, getByTestId } = render(AylikRapor, { props: { dataset: v.dataset, view: v.derived } })
    expect([...container.querySelectorAll('.isi tbody th')].map((t) => t.textContent)).toEqual(['2024', '2021'])
    await fireEvent.click(container.querySelector('.isi button[aria-label^="Mar 2021"]') as HTMLElement)
    expect(getByTestId('month-card').textContent).toContain('Mar 2021')
    expect(container.querySelector('.isi button[aria-label^="Mar 2021"]')?.getAttribute('aria-pressed')).toBe('true')
  })

  it('Banka: cover says what was put in on net', async () => {
    const v = await state()
    const { container } = render(Banka, { props: { view: v.derived } })
    expect(kapak(container)).toContain('net yatırdığın')
    expect(container.querySelector('.v3-sutunlar .anahtar')?.textContent).toContain('Çektiğin')
  })

  it('Temettü: cover total and ranked instruments', async () => {
    const v = await state()
    const { container } = render(Temettu, { props: { view: v.derived } })
    expect(kapak(container)).toContain('Temettüden kazandığın')
    expect(karoAdlari(container)).toContain('THYAO')
  })

  it('Vergi: cover shows the realised result of the year', async () => {
    const v = await state()
    const { container } = render(Vergi, { props: { dataset: v.dataset, derived: v.derived } })
    expect(kapak(container)).toContain('gerçekleşen')
    await fireEvent.change(container.querySelector('select') as HTMLSelectElement, { target: { value: '2024' } })
    expect(karolar(container).length).toBeGreaterThan(0)
  })

  it('Log: groups by month and searches by symbol', async () => {
    const v = await state()
    const { container } = render(Log, { props: { dataset: v.dataset, view: v.derived } })
    expect(container.querySelectorAll('tr.ay-satiri').length).toBe(new Set(data.transactions.map((t) => t.tarih.slice(0, 7))).size)
    const ara = container.querySelector('input[type="search"]') as HTMLInputElement
    await fireEvent.input(ara, { target: { value: 'thy' } })
    expect(container.querySelectorAll('tbody tr:not(.ay-satiri)').length).toBe(1)
  })

  it('Harcamalar: month cover, planned block closed, category filters the table', async () => {
    const v = await state()
    const { container } = render(Harcamalar, { props: { dataset: v.dataset, today } })
    expect(kapak(container)).toContain('Eyl 2026')
    expect((container.querySelector('details.future-accordion') as HTMLDetailsElement).open).toBe(false)
    const kat = karolar(container)[0]
    await fireEvent.click(kat)
    expect(kat.getAttribute('aria-pressed')).toBe('true')
    const eylul = container.querySelector('.v3-sutunlar button[aria-pressed="true"]')
    expect(eylul?.textContent).toContain('Eyl')
  })

  it('Özet: lists what has to be paid soon', async () => {
    const v = await state()
    const { getByTestId } = render(Ozet, { props: { dataset: v.dataset, today } })
    expect(getByTestId('v3-odemeler').textContent).toContain('Youtube')
    expect(getByTestId('v3-odemeler').textContent).toContain('13 gün sonra')
  })

  it('Tekrarlayanlar: cover adds up the next 30 days', async () => {
    const v = await state()
    const { container } = render(Tekrarlayanlar, { props: { dataset: v.dataset, today } })
    expect(kapak(container)).toContain('30 günde')
    // ileri tarihli üç gider: 900 + 240 + 2.000
    expect(kapak(container)).toContain('₺3.140')
  })

  it('Borçlar: cover shows what others owe', async () => {
    const v = await state()
    const { container } = render(Borclar, { props: { dataset: v.dataset } })
    expect(kapak(container)).toContain('Sana borçlu olunan')
    expect(kapak(container)).toContain('5.000')
    await fireEvent.click(karolar(container)[0])
    expect(location.hash).toContain('#/h/kisiler/')
    location.hash = ''
  })

  it('Hesaplar: a tile per account that leads to it', async () => {
    const v = await state()
    const { container } = render(Hesaplar, { props: { dataset: v.dataset, today } })
    expect(karolar(container).length).toBeGreaterThan(0)
    await fireEvent.click(karolar(container)[0])
    expect(location.hash).toContain('#/h/hesap/')
    location.hash = ''
  })

  it('Taksitler: a tile per running plan, sized by what is left', async () => {
    const plan = {
      id: 'pp_v3', alisTarihi: '2026-08-01', aciklama: 'Telefon', toplamTutar: 6000, paraBirimi: 'TRY' as const,
      taksitSayisi: 6, taksitTutari: 1000, sonTaksitTutari: 1000, kategori: 'elektronik', hesap: 'NAKIT',
      sahip: 'ENIS', durum: 'AKTIF' as const, kaynak: 'telegram', olusturulma: '2026-08-01T10:00:00Z',
    }
    const { container } = render(Taksitler, { props: { dataset: { ...data, paymentPlans: [plan] }, today } })
    expect(kapak(container)).toContain('Kalan taksit')
    expect(karoAdlari(container)).toContain('Telefon')
  })

  it('Ekle: each choice says what it is for', async () => {
    const v = await state()
    const { container } = render(EkleKaydi, {
      props: { dataset: v.dataset, view: v.derived, source: v.source, store: v.store },
    })
    expect(container.querySelector('.picker button small')).not.toBeNull()
  })

  it('classic view has none of the V3 blocks', async () => {
    setUiMode('classic')
    const v = await state()
    for (const [C, props] of [
      [Portfoyler, { dataset: v.dataset, view: v.derived }],
      [Kurumlar, { dataset: v.dataset, view: v.derived }],
      [Banka, { view: v.derived }],
      [Temettu, { view: v.derived }],
      [Harcamalar, { dataset: v.dataset, today }],
      [Borclar, { dataset: v.dataset }],
      [Hesaplar, { dataset: v.dataset, today }],
    ] as const) {
      const { container, unmount } = render(C as never, { props: props as never })
      expect(container.querySelector('[data-testid^="v3-"], .v3-plaka, .v3-sutunlar')).toBeNull()
      unmount()
    }
  })
})
