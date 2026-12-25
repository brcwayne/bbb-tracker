<script lang="ts">
  import type { Dataset } from '../lib/data/types'
  import type { DerivedBundle } from '../lib/data/store'
  import type { AylikSermaye } from '../lib/data/equityCurve'
  import type { LiveEquity } from '../lib/data/dashboard'
  import { unrealizedByKod } from '../lib/data/unrealized'
  import { SINIF_ETIKET } from '../lib/data/allocation'
  import { prices } from '../lib/prices.svelte'
  import { money as formatMoney, settings } from '../lib/settings.svelte'
  import { pct, lot, monthLabel, dateShort, DASH } from '../lib/format'
  import Plaka from '../lib/v3/Plaka.svelte'
  import type { Yer } from '../lib/v3/karola'

  interface Props {
    dataset: Dataset
    view: DerivedBundle
    live: LiveEquity
    curve: AylikSermaye[]
    unpriced: boolean
    cashUsd: number
    cashRatio: number | null
    ozet: {
      toplamGetiri: number
      toplamGetiriPct: number | null
      gerceklesmisKz: number
      gerceklesmemisKz: number | null
      temettu: number
      yatirilanSermaye: number
      cekimler: number
    } | null
    month: DerivedBundle['monthPerf'] | null
    monthAy: string
  }
  let { dataset, view, live, curve: fullCurve, unpriced, cashUsd, cashRatio, ozet, month, monthAy }: Props = $props()

  const RANGES: [string, number][] = [['6 ay', 6], ['1 yıl', 12], ['2 yıl', 24], ['Tümü', 0]]
  let months = $state(24)
  const curve = $derived(months ? fullCurve.slice(-months) : fullCurve)
  const recent = $derived(
    [...dataset.transactions].sort((a, b) => (a.tarih < b.tarih ? 1 : -1)).slice(0, 5),
  )
  const money = (v: number | null | undefined, sign = false) => formatMoney(v, { whole: true, sign })
  const tone = (v: number | null | undefined) => (v == null || v === 0 ? '' : v > 0 ? 'pos' : 'neg')

  // ── Sermaye çizgisi: parmakla gez ──────────────────────────────
  const W = 600
  const H = 140
  let scrub = $state<number | null>(null)

  const line = $derived.by(() => {
    if (curve.length < 2) return null
    const vals = curve.map((c) => c.sermaye)
    const min = Math.min(...vals)
    const span = Math.max(...vals) - min || 1
    const pts = vals.map((v, i) => [(i / (vals.length - 1)) * W, H - 10 - ((v - min) / span) * (H - 24)])
    const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ')
    return { pts, d }
  })

  const shown = $derived(scrub == null ? null : curve[scrub])
  const marker = $derived(line && scrub != null ? line.pts[scrub] : null)

  function onScrub(e: PointerEvent) {
    const box = (e.currentTarget as Element).getBoundingClientRect()
    if (!box.width) return
    const f = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width))
    scrub = Math.round(f * (curve.length - 1))
  }
  function onKey(e: KeyboardEvent) {
    const last = curve.length - 1
    if (e.key === 'ArrowLeft') scrub = Math.max(0, (scrub ?? last) - 1)
    else if (e.key === 'ArrowRight') scrub = Math.min(last, (scrub ?? last) + 1)
    else if (e.key === 'Escape') scrub = null
    else return
    e.preventDefault()
  }

  // ── Varlıklar ──────────────────────────────────────────────────
  interface Holding {
    key: string
    value: number
    sinif: string
    lot: number | null
    cost: number | null
    kz: number | null
    priced: boolean
  }

  const holdings = $derived.by(() => {
    void prices.status
    const byKod = new Map(dataset.instruments.map((i) => [i.kod, i]))
    const un = unrealizedByKod(view.positions.open, dataset.instruments, {
      bySymbol: prices.bySymbol,
      usdPerGram: prices.usdPerGram,
      usdPerSilverGram: prices.usdPerSilverGram,
    })
    const list: Holding[] = view.positions.open
      .filter((p) => p.lot > 1e-9)
      .map((p) => {
        const u = un.get(p.kod)
        const price = settings.basis === 'deger' ? u?.guncelFiyatUsd : null
        return {
          key: p.kod,
          value: price != null ? price * p.lot : p.toplamMaliyetUsd,
          sinif: byKod.get(p.kod)?.sinif ?? 'DİĞER',
          lot: p.lot,
          cost: p.toplamMaliyetUsd,
          kz: price != null ? (u?.kzUsd ?? null) : null,
          priced: price != null || settings.basis !== 'deger',
        }
      })
    if (cashUsd > 0)
      list.push({ key: 'Nakit', value: cashUsd, sinif: 'NAKIT', lot: null, cost: null, kz: null, priced: true })
    return list
  })

  const total = $derived(holdings.reduce((s, h) => s + h.value, 0) || 1)

  const family = (sinif: string) =>
    sinif === 'ALTIN' ? 'gold' : sinif === 'BIST' ? 'bist' : sinif === 'USA' ? 'usa' : sinif.startsWith('FON_') && sinif !== 'FON_PARA' ? 'fund' : 'cash'
  // [anahtar, ad, levhadaki renk]
  const FAMILIES: [string, string, number][] = [
    ['bist', 'Borsa', 1],
    ['gold', 'Altın', 2],
    ['fund', 'Fon', 4],
    ['usa', 'ABD', 4],
    ['cash', 'Nakit', 3],
  ]
  const classes = $derived(
    FAMILIES.map(([key, label, renk]) => ({
      key,
      label,
      renk,
      value: holdings.filter((h) => family(h.sinif) === key).reduce((s, h) => s + h.value, 0),
    }))
      .filter((c) => c.value > 0)
      .sort((a, b) => b.value - a.value),
  )

  let only = $state<string | null>(null)
  let open = $state<string | null>(null)
  let acilis = $state.raw<Yer | null>(null)

  const inClass = $derived(holdings.filter((h) => family(h.sinif) === only))
  const dilimler = $derived(
    only
      ? inClass.map((h) => ({ key: h.key, ad: h.key, deger: h.value, yazi: money(h.value), alt: pct(h.value / total) }))
      : classes.map((c) => ({ key: c.key, ad: c.label, deger: c.value, yazi: money(c.value), alt: pct(c.value / total), renk: c.renk })),
  )
  const current = $derived(classes.find((c) => c.key === only))
  const acik = $derived(inClass.find((h) => h.key === open))

  function sec(key: string, yer: Yer) {
    if (only) {
      open = open === key ? null : key
      return
    }
    acilis = yer
    only = key
    open = null
  }

  const steps = $derived(
    month
      ? [
          { label: 'Ay başında', value: month.begCapital as number, sign: false },
          { label: 'Yatırdığın', value: month.addDeposit, sign: true },
          { label: 'Temettü', value: month.divReceived, sign: true },
          { label: 'Kâr ve zarar', value: month.netKz, sign: true },
          { label: 'Çektiğin', value: -month.withdrawal, sign: true },
        ].filter((s, i) => i === 0 || s.value !== 0)
      : [],
  )
</script>

<section class="v3" data-testid="v3-panorama">
  <div class="harita">
    <p class="lede">Bugün toplam varlığın</p>
    <p class="big num">{#if unpriced}<span class="yaklasik" title="Bazı güncel fiyatlar yok">≈</span>{/if}{money(live.canliOzkaynakUsd)}</p>
    {#if ozet}
      <p class="sub">
        <b class={tone(ozet.toplamGetiri)}>
          {money(ozet.toplamGetiri, true)}{ozet.toplamGetiriPct != null ? ` (${pct(ozet.toplamGetiriPct)})` : ''}
        </b>
        yatırdığın {money(ozet.yatirilanSermaye)} üzerine
      </p>
    {/if}

    <div class="yol">
      {#if current}
        <span>{current.label}, varlığının {pct(current.value / total)} kadarı</span>
        <button type="button" onclick={() => { only = null; open = null; acilis = null }}>Hepsine dön</button>
      {:else}
        <span>Bir karoya dokun, içi açılsın</span>
      {/if}
    </div>
    {#key only}
      <Plaka {dilimler} yukseklik={380} etiket="Varlıkların büyüklüğüne göre haritası" secili={open} {sec} {acilis} />
    {/key}
    {#if acik}
      <p class="detail">
        <b>{acik.key}</b>
        <span>{SINIF_ETIKET[acik.sinif] ?? (acik.sinif === 'FON_PARA' ? 'Para piyasası fonu' : acik.sinif)}</span>
        {#if acik.lot != null}<span class="num">{lot(acik.lot)} adet</span><span class="num">maliyet {money(acik.cost)}</span>{/if}
        {#if acik.kz != null}<span class="num {tone(acik.kz)}">{money(acik.kz, true)}</span>
        {:else if !acik.priced}<span>güncel fiyat yok, maliyeti gösteriliyor</span>{/if}
      </p>
    {/if}
  </div>

  <div class="yan">
    {#if line}
      <div class="egri">
        <p class="lede">{shown ? `${monthLabel(shown.ay + '-01')} sonunda` : 'Gerçekleşen sermayen'}</p>
        <p class="orta num">{money((shown ?? curve[curve.length - 1]).sermaye)}</p>
        <p class="net">yatırdığın net {money((shown ?? curve[curve.length - 1]).mevduatKumulatif - (shown ?? curve[curve.length - 1]).cekimKumulatif)}</p>
        <div
          class="scrub"
          role="slider"
          tabindex="0"
          aria-label="Aylara göre sermaye"
          aria-valuemin={0}
          aria-valuemax={curve.length - 1}
          aria-valuenow={scrub ?? curve.length - 1}
          aria-valuetext={monthLabel((shown ?? curve[curve.length - 1]).ay + '-01')}
          onpointerdown={onScrub}
          onpointermove={onScrub}
          onpointerleave={() => (scrub = null)}
          onkeydown={onKey}
          onblur={() => (scrub = null)}
        >
          <svg viewBox="0 0 {W} {H}" preserveAspectRatio="none" aria-hidden="true">
            <path class="stroke" d={line.d} />
            {#if marker}<line class="rule" x1={marker[0]} x2={marker[0]} y1="0" y2={H} />{/if}
          </svg>
          {#if marker}
            <span class="bead" style:left="{(marker[0] / W) * 100}%" style:top="{(marker[1] / H) * 100}%"></span>
          {/if}
        </div>
        <div class="ranges" role="group" aria-label="Çizginin süresi">
          {#each RANGES as [label, n]}
            <button type="button" aria-pressed={months === n} onclick={() => { months = n; scrub = null }}>{label}</button>
          {/each}
        </div>
      </div>
    {/if}

    <div class="pair">
      {#if month}
        <div>
          <h2>{monthAy}</h2>
          <dl class="ledger">
            {#each steps as s}
              <div><dt>{s.label}</dt><dd class="num {s.label === 'Kâr ve zarar' ? tone(s.value) : ''}">{money(s.value, s.sign)}</dd></div>
            {/each}
            <div class="sum"><dt>Ay sonunda</dt><dd class="num">{money(month.endCapital)}</dd></div>
          </dl>
        </div>
      {/if}
      {#if ozet}
        <div>
          <h2>Baştan bugüne</h2>
          <dl class="ledger">
            <div><dt>Satışlardan kâr</dt><dd class="num {tone(ozet.gerceklesmisKz)}">{money(ozet.gerceklesmisKz, true)}</dd></div>
            <div><dt>Eldekilerde kâr</dt><dd class="num {tone(ozet.gerceklesmemisKz)}">{ozet.gerceklesmemisKz == null ? DASH : money(ozet.gerceklesmemisKz, true)}</dd></div>
            <div><dt>Temettü</dt><dd class="num">{money(ozet.temettu)}</dd></div>
            <div><dt>Çektiğin</dt><dd class="num">{money(ozet.cekimler)}</dd></div>
            <div><dt>Nakit oranı</dt><dd class="num">{cashRatio == null ? DASH : pct(cashRatio)}</dd></div>
          </dl>
        </div>
      {/if}
    </div>

    <div class="recent">
      <h2>Son işlemler</h2>
      <ul>
        {#each recent as t}
          <li>
            <span class="side" class:buy={t.yon === 'AL'}>{t.yon === 'AL' ? 'Aldın' : 'Sattın'}</span>
            <span><b>{t.enstruman}</b><small>{dateShort(t.tarih)}</small></span>
            <span class="num">{money(t.net_usd)}</span>
          </li>
        {/each}
      </ul>
      <a href="#/log">Bütün işlemler</a>
    </div>
  </div>
</section>

<style>
  .v3 { display: grid; gap: var(--space-07); max-width: 72rem; margin: 0 auto; padding: var(--space-03) var(--space-04) var(--space-12); }
  @media (min-width: 1056px) {
    .v3 { grid-template-columns: minmax(0, 7fr) minmax(0, 5fr); gap: var(--space-08); align-items: start; }
  }
  p { margin: 0; }
  h2 { font-family: var(--font-display); font-size: var(--font-20); font-weight: 700; margin: 0 0 var(--space-03); }
  .pos { color: var(--gain); }
  .neg { color: var(--loss); }

  .lede { font-weight: 600; }
  .big {
    font-family: var(--font-display);
    font-size: clamp(var(--font-48), 15vw, var(--font-68));
    font-weight: 700;
    line-height: 1;
    letter-spacing: -0.025em;
    margin: var(--space-02) 0 var(--space-03);
  }
  .yaklasik { font-size: 0.45em; vertical-align: 0.35em; margin-right: 0.2em; color: var(--ink-soft); }
  .sub { color: var(--ink-soft); }
  .sub b { font-family: var(--font-display); }

  .yol { display: flex; justify-content: space-between; align-items: center; gap: var(--space-04); min-height: 2.75rem; font-size: var(--font-14); font-weight: 600; }
  .yol button { font: inherit; font-weight: 700; color: var(--ink); background: transparent; border: 0; padding: var(--space-03) 0; cursor: pointer; text-decoration: underline; white-space: nowrap; }

  .detail { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--space-01) var(--space-05); padding: var(--space-03) 0; border-bottom: 3px solid var(--ink); font-size: var(--font-14); }
  .detail b { font-family: var(--font-display); font-size: var(--font-20); }

  .egri { background: var(--p4); color: var(--p4i); padding: var(--space-05) var(--space-05) var(--space-04); }
  .orta { font-family: var(--font-display); font-size: clamp(var(--font-32), 9vw, var(--font-42)); font-weight: 700; line-height: 1.05; margin: var(--space-01) 0; }
  .net { font-size: var(--font-14); }
  .scrub { position: relative; margin-top: var(--space-04); touch-action: pan-y; cursor: crosshair; }
  .scrub svg { display: block; width: 100%; height: 7rem; overflow: visible; }
  .stroke { fill: none; stroke: var(--p2); stroke-width: 4; vector-effect: non-scaling-stroke; stroke-linejoin: miter; }
  .rule { stroke: currentColor; stroke-width: 1; vector-effect: non-scaling-stroke; }
  .bead { position: absolute; width: 0.9rem; height: 0.9rem; background: var(--p4i); transform: translate(-50%, -50%); pointer-events: none; }
  .ranges { display: flex; gap: var(--space-01); margin-top: var(--space-04); }
  .ranges button { flex: 1; font: inherit; font-size: var(--font-12); font-weight: 700; cursor: pointer; color: inherit; background: transparent; border: 0; border-top: 3px solid transparent; padding: var(--space-02) 0; }
  .ranges button[aria-pressed='true'] { border-top-color: var(--p2); }

  .pair { display: grid; grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr)); gap: var(--space-06) var(--space-07); margin-top: var(--space-06); }
  .pair > div { border-top: 3px solid var(--ink); padding-top: var(--space-03); }
  .ledger { margin: 0; }
  .ledger div { display: flex; justify-content: space-between; gap: var(--space-05); padding: var(--space-02) 0; }
  dt { color: var(--ink-soft); }
  dd { margin: 0; }
  .ledger .sum { border-top: 2px solid var(--ink); margin-top: var(--space-02); font-weight: 700; }
  .ledger .sum dt { color: var(--ink); }

  .recent { margin-top: var(--space-06); border-top: 3px solid var(--ink); padding-top: var(--space-03); }
  ul { list-style: none; margin: 0; padding: 0; }
  .recent li { display: grid; grid-template-columns: 4rem minmax(0, 1fr) auto; gap: var(--space-04); align-items: center; padding: var(--space-01) 0; }
  .recent small { display: block; color: var(--ink-soft); font-size: var(--font-12); }
  .side { align-self: stretch; display: grid; place-items: center; font-size: var(--font-12); font-weight: 700; background: var(--p3); color: var(--p3i); min-height: 2.75rem; }
  .side.buy { background: var(--p1); color: var(--p1i); }
  .recent a { display: inline-block; margin-top: var(--space-03); color: var(--ink); font-weight: 700; font-size: var(--font-14); }
</style>
