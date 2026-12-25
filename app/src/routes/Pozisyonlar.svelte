<script lang="ts">
  import type { Dataset, Instrument, Transaction } from '../lib/data/types'
  import type { DerivedBundle, AppState } from '../lib/data/store'
  import type { DataSource } from '../lib/data/source'
  import type { Writable } from 'svelte/store'
  import { onMount } from 'svelte'
  import { pct, lot, dateShort, DASH } from '../lib/format'
  import { money, settings, levhaModu } from '../lib/settings.svelte'
  import { prices } from '../lib/prices.svelte'
  import { unrealizedByKod } from '../lib/data/unrealized'
  import { buildLedger, dayDiff } from '../lib/data/ledger'
  import type { SaleEvent } from '../lib/data/ledger'
  import { calculateHoldingStats } from '../lib/data/holding'
  import KpiBand from '../lib/ui/KpiBand.svelte'
  import SectionHeader from '../lib/ui/SectionHeader.svelte'
  import DataTable from '../lib/ui/DataTable.svelte'
  import EmptyState from '../lib/ui/EmptyState.svelte'
  import LevelEditor from './LevelEditor.svelte'
  import Karne from '../lib/v3/Karne.svelte'

  // RULING P1-3 annotation form; props optional, guarded in the template.
  // RULING P1-10: the prop name `derived` collides with the `$derived` rune, so
  // the view model is assembled by a plain function under the `{#if}` guard.
  let {
    dataset,
    derived,
    source,
    store,
  }: {
    dataset?: Dataset
    derived?: DerivedBundle
    source?: DataSource
    store?: Writable<AppState>
  } = $props()

  // Filter state (RULING P1-9: scoped page styles below). Empty string = "(hepsi)".
  let fClass = $state('')
  let fPortfoy = $state('')
  let fHesap = $state('')
  let qSearch = $state('')
  let viewLayout = $state<'table' | 'cards'>('table')
  let expandedCardKod = $state<string | null>(null)

  onMount(() => {
    try {
      const savedClass = sessionStorage.getItem('bbb-v2-filter-class')
      if (savedClass) {
        fClass = savedClass
        sessionStorage.removeItem('bbb-v2-filter-class')
      }
    } catch {
      /* ignore */
    }
  })

  const distinct = (xs: string[]) => [...new Set(xs)]

  function latestTxByKod(txns: Transaction[]): Map<string, Transaction> {
    const m = new Map<string, Transaction>()
    for (const t of txns) {
      const prev = m.get(t.enstruman)
      if (
        !prev ||
        t.tarih > prev.tarih ||
        (t.tarih === prev.tarih && t.id > prev.id)
      )
        m.set(t.enstruman, t)
    }
    return m
  }

  function seviyeDisplay(
    inst: Instrument | undefined,
    currentPrice: number | null,
  ): string {
    const s = inst?.seviyeler
    if (!s) return DASH
    const parts: string[] = []
    const badges: string[] = []

    if (s.destek != null) {
      if (currentPrice != null && s.destek > 0) {
        const dist = ((currentPrice - s.destek) / s.destek) * 100
        const distStr = (dist > 0 ? '+' : '') + dist.toFixed(1) + '%'
        parts.push(`D: ${s.destek} (${distStr})`)
        if (currentPrice <= s.destek) {
          badges.push('<span class="badge-level-cross loss">D kırıldı</span>')
        }
      } else {
        parts.push(`D: ${s.destek}`)
      }
    }

    if (s.direnc != null) {
      if (currentPrice != null && s.direnc > 0) {
        const dist = ((currentPrice - s.direnc) / s.direnc) * 100
        const distStr = (dist > 0 ? '+' : '') + dist.toFixed(1) + '%'
        parts.push(`R: ${s.direnc} (${distStr})`)
        if (currentPrice >= s.direnc) {
          badges.push('<span class="badge-level-cross gain">R aşıldı</span>')
        }
      } else {
        parts.push(`R: ${s.direnc}`)
      }
    }

    if (s.hedef != null) {
      if (currentPrice != null && s.hedef > 0) {
        const dist = ((currentPrice - s.hedef) / s.hedef) * 100
        const distStr = (dist > 0 ? '+' : '') + dist.toFixed(1) + '%'
        parts.push(`H: ${s.hedef} (${distStr})`)
        if (currentPrice >= s.hedef) {
          badges.push('<span class="badge-level-cross gain">H ulaşıldı</span>')
        }
      } else {
        parts.push(`H: ${s.hedef}`)
      }
    }

    if (parts.length === 0) return DASH
    const text = parts.join(' / ')
    return badges.length > 0 ? `${text} ${badges.join(' ')}` : text
  }

  function buildView(ds: Dataset, d: DerivedBundle) {
    void prices.status // re-run buildView when a price refresh completes

    const instByKod = new Map(ds.instruments.map((i) => [i.kod, i]))
    const latestTx = latestTxByKod(ds.transactions)
    const transfers = ds.assetTransfers ?? []
    const portLedger = buildLedger(ds.transactions, transfers, 'portfoy')
    const hesapLedger = buildLedger(ds.transactions, transfers, 'hesap')

    const activePortfoyByKod = new Map<string, string[]>()
    for (const [scopeName, sc] of portLedger.byScope) {
      if (!scopeName) continue
      for (const pos of sc.open) {
        if (pos.lot <= 1e-9) continue
        const list = activePortfoyByKod.get(pos.kod) ?? []
        list.push(scopeName)
        activePortfoyByKod.set(pos.kod, list)
      }
    }
    const activeHesapByKod = new Map<string, string[]>()
    for (const [scopeName, sc] of hesapLedger.byScope) {
      if (!scopeName) continue
      for (const pos of sc.open) {
        if (pos.lot <= 1e-9) continue
        const list = activeHesapByKod.get(pos.kod) ?? []
        list.push(scopeName)
        activeHesapByKod.set(pos.kod, list)
      }
    }

    // Defensive: derivePositions can leave a phantom zero-lot entry.
    const openRaw = d.positions.open.filter((p) => p.lot > 1e-9)
    const totalCost = openRaw.reduce((s, p) => s + p.toplamMaliyetUsd, 0) || 1

    const unreal = unrealizedByKod(openRaw, ds.instruments, {
      bySymbol: prices.bySymbol,
      usdPerGram: prices.usdPerGram,
      usdPerSilverGram: prices.usdPerSilverGram,
    })

    const salesByKod = new Map<string, SaleEvent[]>()
    for (const s of d.positions.sales ?? []) {
      const list = salesByKod.get(s.kod) ?? []
      list.push(s)
      salesByKod.set(s.kod, list)
    }

    const openRows = openRaw.map((p) => {
      const inst = instByKod.get(p.kod)
      const tx = latestTx.get(p.kod)
      const u = unreal.get(p.kod)
      const portfoyler = activePortfoyByKod.get(p.kod) ?? (tx?.portfoy ? [tx.portfoy] : [])
      const hesaplar = activeHesapByKod.get(p.kod) ?? (tx?.hesap ? [tx.hesap] : [])

      let nativePrice: number | null = null
      if (inst) {
        const bySym = prices.bySymbol[inst.fiyatSembolu]
        if (inst.girisParaBirimi === 'TL' || inst.girisParaBirimi === 'TRY') {
          if (bySym && bySym.currency === 'TRY' && typeof bySym.price === 'number') {
            nativePrice = bySym.price
          } else if (typeof prices.usdtry === 'number' && typeof u?.guncelFiyatUsd === 'number') {
            nativePrice = u.guncelFiyatUsd * prices.usdtry
          }
        } else {
          // USD
          if (typeof u?.guncelFiyatUsd === 'number') {
            nativePrice = u.guncelFiyatUsd
          } else if (bySym && typeof bySym.priceUsd === 'number') {
            nativePrice = bySym.priceUsd
          } else if (bySym && typeof bySym.price === 'number') {
            nativePrice = bySym.price
          }
        }
      }

      return {
        isClosed: false,
        kod: p.kod,
        sinif: inst?.sinif ?? DASH,
        portfoy: portfoyler.length > 0 ? portfoyler.join(', ') : (tx?.portfoy ?? DASH),
        hesap: hesaplar.length > 0 ? hesaplar.join(', ') : (tx?.hesap ?? DASH),
        portfoyler,
        hesaplar,
        lot: p.lot,
        ortMaliyetUsd: p.ortMaliyetUsd,
        toplamMaliyetUsd: p.toplamMaliyetUsd,
        pay: p.toplamMaliyetUsd / totalCost,
        guncelFiyat: u?.guncelFiyatUsd ?? null,
        gerceklesmemisKz: u?.kzUsd ?? null,
        gerceklesmemisPct: u?.kzPct ?? null,
        seviye: seviyeDisplay(inst, nativePrice),
      }
    })

    const closedRows = d.positions.closed.map((c) => {
      const symSales = salesByKod.get(c.kod) ?? []
      return {
        isClosed: true,
        kod: c.kod,
        sonSatisTarih: c.sonSatisTarih,
        satisAdet: symSales.length,
        // Sold-lot cost basis, not the full-buy notional (F2): avg cost of the
        // lots actually sold, so a winning partial exit doesn't read as a loss.
        alisOrt: c.satisLot ? c.satisMaliyetUsd / c.satisLot : null,
        alisTutarUsd: c.satisMaliyetUsd,
        satisOrt: c.satisLot ? c.satisTutarUsd / c.satisLot : null,
        satisTutarUsd: c.satisTutarUsd,
        gerceklesmisKzUsd: c.gerceklesmisKzUsd,
        pctVal: c.satisMaliyetUsd === 0 ? null : c.gerceklesmisKzUsd / c.satisMaliyetUsd,
      }
    })

    const s = d.stats
    return {
      stats: s,
      statItems: [
        { label: 'Win:Loss', value: `${s.win}:${s.loss}` },
        { label: 'Kazanma Oranı', value: pct(s.kazanmaOrani) },
        { label: 'Ort. Kazanç %', value: pct(s.ortKazancPct) },
        { label: 'Ort. Kayıp %', value: pct(s.ortKayipPct) },
        { label: 'En Büyük Kazanç', value: money(s.enBuyukKazanc) },
        { label: 'En Büyük Kayıp', value: money(s.enBuyukKayip) },
        {
          label: 'Risk/Ödül',
          value: s.riskOdul == null ? DASH : s.riskOdul.toFixed(2),
        },
      ],
      openRows,
      closedRows,
      holdingStats: calculateHoldingStats(d.positions.sales ?? []),
      classOptions: distinct(ds.instruments.map((i) => i.sinif)),
      portfoyOptions: distinct([
        ...ds.transactions.map((t) => t.portfoy),
        ...transfers.flatMap((tr) => [tr.kaynakPortfoy, tr.hedefPortfoy]).filter((x): x is string => Boolean(x)),
      ]),
      hesapOptions: distinct([
        ...ds.transactions.map((t) => t.hesap),
        ...transfers.flatMap((tr) => [tr.kaynakHesap, tr.hedefHesap]).filter(Boolean),
      ]),
    }
  }

  const num = (v: number | null) => money(v as number)

  type OpenRow = ReturnType<typeof buildView>['openRows'][number]

  function applyFilters(
    rows: OpenRow[],
    cls: string,
    prt: string,
    hsp: string,
    q = '',
  ): OpenRow[] {
    const qNorm = q.trim().toLowerCase()
    return rows.filter(
      (r) =>
        (cls === '' || r.sinif === cls) &&
        (prt === '' || r.portfoyler.includes(prt) || r.portfoy === prt) &&
        (hsp === '' || r.hesaplar.includes(hsp) || r.hesap === hsp) &&
        (!qNorm ||
          r.kod.toLowerCase().includes(qNorm) ||
          r.portfoy.toLowerCase().includes(qNorm) ||
          r.hesap.toLowerCase().includes(qNorm) ||
          r.sinif.toLowerCase().includes(qNorm)),
    )
  }

  const openColumns = [
    { key: 'kod', label: 'Hisse', sortable: true },
    { key: 'sinif', label: 'Sınıf', sortable: true },
    { key: 'portfoy', label: 'Portföy', sortable: true },
    { key: 'lot', label: 'Lot', align: 'right' as const, sortable: true, fmt: (v: number) => lot(v) },
    {
      key: 'ortMaliyetUsd',
      label: 'Ort. Maliyet',
      align: 'right' as const,
      sortable: true,
      fmt: num,
    },
    {
      key: 'toplamMaliyetUsd',
      label: 'Toplam Maliyet',
      align: 'right' as const,
      sortable: true,
      fmt: num,
    },
    {
      key: 'pay',
      label: 'Pay %',
      align: 'right' as const,
      sortable: true,
      fmt: (v: number) => pct(v),
    },
    {
      key: 'guncelFiyat',
      label: 'Güncel Fiyat',
      align: 'right' as const,
      fmt: (v: number | null) => (v == null ? DASH : money(v)),
    },
    {
      key: 'gerceklesmemisKz',
      label: 'Gerç.mmiş K/Z',
      align: 'right' as const,
      sortable: true,
      tone: 'sign' as const,
      fmt: (v: number | null) => (v == null ? DASH : money(v, { sign: true })),
    },
    {
      key: 'gerceklesmemisPct',
      label: 'Gerç.mmiş %',
      align: 'right' as const,
      sortable: true,
      tone: 'sign' as const,
      fmt: (v: number | null) => (v == null ? DASH : pct(v)),
    },
    { key: 'seviye', label: 'Seviye', html: true },
  ]

  const closedColumns = [
    { key: 'kod', label: 'Hisse', sortable: true },
    {
      key: 'sonSatisTarih',
      label: 'Son Satış',
      sortable: true,
      fmt: (v: string) => (v ? dateShort(v) : DASH),
    },
    {
      key: 'satisAdet',
      label: 'Satış',
      align: 'right' as const,
      sortable: true,
      fmt: (v: number) => (v ? String(v) : DASH),
    },
    { key: 'alisOrt', label: 'Alış Ort.', align: 'right' as const, sortable: true, fmt: num },
    {
      key: 'alisTutarUsd',
      label: 'Alış Tutarı',
      align: 'right' as const,
      sortable: true,
      fmt: num,
    },
    { key: 'satisOrt', label: 'Satış Ort.', align: 'right' as const, sortable: true, fmt: num },
    {
      key: 'satisTutarUsd',
      label: 'Satış Tutarı',
      align: 'right' as const,
      sortable: true,
      fmt: num,
    },
    {
      key: 'gerceklesmisKzUsd',
      label: 'Gerçekleşmiş K/Z',
      align: 'right' as const,
      sortable: true,
      tone: 'sign' as const,
      fmt: (v: number) => money(v, { sign: true }),
    },
    {
      key: 'pctVal',
      label: '%',
      align: 'right' as const,
      sortable: true,
      tone: 'sign' as const,
      fmt: (v: number | null) => (v == null ? DASH : pct(v)),
    },
  ]
</script>

{#snippet rowTxns(row: { kod: string; isClosed?: boolean })}
  {@const isClosed = row.isClosed ?? false}
  {@const txns = (dataset?.transactions ?? [])
    .filter((t) => t.enstruman === row.kod)
    .sort((a, b) =>
      a.tarih < b.tarih ? -1 : a.tarih > b.tarih ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
    )}
  {@const alLot = txns.filter((t) => t.yon === 'AL').reduce((s, t) => s + t.lot, 0)}
  {@const satLot = txns.filter((t) => t.yon === 'SAT').reduce((s, t) => s + t.lot, 0)}
  {@const alUsd = txns.filter((t) => t.yon === 'AL').reduce((s, t) => s + t.net_usd, 0)}
  {@const satUsd = txns.filter((t) => t.yon === 'SAT').reduce((s, t) => s + t.fiyat_usd * t.lot - t.komisyon_usd, 0)}
  {@const symSales = (derived?.positions.sales ?? []).filter((s) => s.kod === row.kod)}
  {@const saleByTxId = new Map((derived?.positions.sales ?? []).map((s) => [s.txId, s]))}
  {@const openPos = derived?.positions.open.find((p) => p.kod === row.kod && p.lot > 1e-9)}
  {@const closedPos = derived?.positions.closed.find((c) => c.kod === row.kod)}
  {@const realizedKz = closedPos?.gerceklesmisKzUsd ?? symSales.reduce((s, x) => s + x.kzUsd, 0)}
  {@const realizedMaliyet = closedPos?.satisMaliyetUsd ?? symSales.reduce((s, x) => s + x.maliyetUsd, 0)}
  {@const realizedPct = realizedMaliyet > 1e-9 ? realizedKz / realizedMaliyet : null}
  {@const totalSoldLot = closedPos?.satisLot ?? symSales.reduce((s, x) => s + x.lot, 0)}
  {@const lastSaleDate = closedPos?.sonSatisTarih || (symSales.length ? symSales[symSales.length - 1].tarih : '')}
  {@const tutmaGunu = closedPos?.ilkAlisTarih && closedPos?.sonSatisTarih ? Math.max(0, dayDiff(closedPos.ilkAlisTarih, closedPos.sonSatisTarih)) : (symSales.length ? symSales[symSales.length - 1].tutmaGunu : null)}
  {@const u = openPos && dataset ? unrealizedByKod([openPos], dataset.instruments, { bySymbol: prices.bySymbol, usdPerGram: prices.usdPerGram }).get(row.kod) : null}

  <div class="rowdetail">
    <div class="summary-strip">
      {#if isClosed}
        <div class="strip-line1">
          <span>🔴 KAPANDI</span>
          <span>·</span>
          <span>{lastSaleDate ? dateShort(lastSaleDate) : DASH}</span>
          <span>·</span>
          <span>{symSales.length} satışta {lot(totalSoldLot)} lot</span>
        </div>
        <div class="strip-line2">
          <span>Gerçekleşen K/Z: <strong class:gain={realizedKz > 0} class:loss={realizedKz < 0}>{money(realizedKz, { sign: true })}</strong></span>
          {#if realizedPct != null}
            <span> ({pct(realizedPct, 1)})</span>
          {/if}
          <span>·</span>
          <span>Tutma süresi: {tutmaGunu != null ? `${tutmaGunu} gün` : DASH}</span>
        </div>
      {:else}
        <div class="strip-line1">
          <span>🟢 AÇIK</span>
          <span>·</span>
          <span>{lot(openPos ? openPos.lot : 0)} lot kaldı</span>
        </div>
        <div class="strip-line2">
          <span>Şimdiye dek gerçekleşen: <strong class:gain={realizedKz > 0} class:loss={realizedKz < 0}>{money(realizedKz, { sign: true })}</strong></span>
          <span>·</span>
          <span>Gerçekleşmemiş: <strong class:gain={(u?.kzUsd ?? 0) > 0} class:loss={(u?.kzUsd ?? 0) < 0}>{u?.kzUsd != null ? money(u.kzUsd, { sign: true }) : DASH}</strong></span>
          {#if u?.kzPct != null}
            <span> ({pct(u.kzPct, 1)})</span>
          {/if}
        </div>
      {/if}
    </div>

    {#if !isClosed}
      <LevelEditor
        kod={row.kod}
        inst={dataset?.instruments.find((i) => i.kod === row.kod)}
        {source}
        {store}
        {dataset}
      />
    {/if}

    {#if symSales.length > 0}
      <div class="sales-block">
        <h4 class="sales-title">Satışlar (gerçekleşen kâr/zarar)</h4>
        <table class="subtable sales-table">
          <thead>
            <tr>
              <th>Tarih</th>
              <th class="r">Lot</th>
              <th class="r">Satış Fiyatı</th>
              <th class="r">Ort. Maliyet</th>
              <th class="r">Maliyet</th>
              <th class="r">Hasılat</th>
              <th class="r">Komisyon</th>
              <th class="r">K/Z</th>
              <th class="r">%</th>
              <th class="r">Kalan</th>
              <th>Kurum</th>
              <th>Portföy</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {#each symSales as s}
              <tr>
                <td>{dateShort(s.tarih)}</td>
                <td class="r num">{lot(s.lot)}</td>
                <td class="r num">{money(s.satisFiyatUsd)}</td>
                <td class="r num">{money(s.ortMaliyetUsd)}</td>
                <td class="r num">{money(s.maliyetUsd)}</td>
                <td class="r num">{money(s.hasilatUsd)}</td>
                <td class="r num">{money(s.komisyonUsd)}</td>
                <td class="r num" class:gain={s.kzUsd > 0} class:loss={s.kzUsd < 0}>
                  {money(s.kzUsd, { sign: true })}
                </td>
                <td class="r num" class:gain={(s.kzPct ?? 0) > 0} class:loss={(s.kzPct ?? 0) < 0}>
                  {s.kzPct != null ? pct(s.kzPct, 1) : DASH}
                </td>
                <td class="r num">{lot(s.kalanLot)}</td>
                <td>{s.hesap}</td>
                <td>{s.portfoy}</td>
                <td class="badge-col">
                  {#if s.pozisyonKapandi}
                    <span class="badge-kapandi">KAPANDI</span>
                  {/if}
                  {#if s.oduncAlindi}
                    <span class="badge-warn" title="Başka portföyden ödünç alındı">⚠ ödünç</span>
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}

    <details class="all-txns">
      <summary class="all-txns-summary">Tüm işlemler ({txns.length})</summary>
      <div class="rd-sum">
        <span>{txns.length} işlem</span>
        <span>Alım {lot(alLot)} lot · {money(alUsd)}</span>
        <span>Satım {lot(satLot)} lot · {money(satUsd)}</span>
      </div>
      {#if txns.length}
        <table class="subtable">
          <thead>
            <tr>
              <th>Tarih</th>
              <th>Yön</th>
              <th class="r">Lot</th>
              <th class="r">Fiyat (USD)</th>
              <th class="r">Komisyon</th>
              <th class="r">Net (USD)</th>
              <th class="r">K/Z</th>
              <th>Hesap</th>
              <th>Portföy</th>
              <th>Not</th>
            </tr>
          </thead>
          <tbody>
            {#each txns as t}
              {@const sale = saleByTxId.get(t.id)}
              <tr>
                <td>{dateShort(t.tarih)}</td>
                <td class="yon" class:al={t.yon === 'AL'} class:sat={t.yon === 'SAT'}>{t.yon}</td>
                <td class="r num">{lot(t.lot)}</td>
                <td class="r num">{money(t.fiyat_usd)}</td>
                <td class="r num">{money(t.komisyon_usd)}</td>
                <td class="r num">{money(t.net_usd)}</td>
                <td class="r num" class:gain={sale && sale.kzUsd > 0} class:loss={sale && sale.kzUsd < 0}>
                  {sale ? money(sale.kzUsd, { sign: true }) : DASH}
                </td>
                <td>{t.hesap}</td>
                <td>
                  {t.portfoy}
                  {#if sale && sale.oduncAlindi}
                    <span class="badge-warn" title="Başka portföyden ödünç alındı">⚠ ödünç</span>
                  {/if}
                </td>
                <td class="note">{t.not || DASH}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      {:else}
        <p class="muted">İşlem kaydı bulunamadı.</p>
      {/if}
    </details>
  </div>
{/snippet}

{#if dataset && derived}
  {@const vm = buildView(dataset, derived)}
  {@const isV2 = settings.uiMode !== 'classic'}
  {@const openFiltered = applyFilters(vm.openRows, fClass, fPortfoy, fHesap, qSearch)}
  <section class="pozisyonlar" class:v2-mode={isV2}>
    <SectionHeader title="Pozisyonlar" />

    {#if levhaModu()}
      <Karne stats={vm.stats} />
    {:else}
      <KpiBand items={vm.statItems} />
    {/if}

    <SectionHeader title="Açık pozisyonlar" note={`${openFiltered.length} kayıt`} />

    {#if isV2}
      <!-- V2 Hızlı Sınıf Hapları ve Görünüm Seçici -->
      <div class="v2-filter-toolbar" data-testid="v2-positions-toolbar">
        <div class="v2-pills-row" role="group" aria-label="Sınıf Hızlı Filtreleri">
          <button
            type="button"
            class="v2-filter-pill"
            class:active={fClass === ''}
            onclick={() => (fClass = '')}
          >
            Tümü <span class="v2-pill-cnt">{vm.openRows.length}</span>
          </button>
          {#each vm.classOptions as opt}
            {@const cnt = vm.openRows.filter((r) => r.sinif === opt).length}
            <button
              type="button"
              class="v2-filter-pill"
              class:active={fClass === opt}
              onclick={() => (fClass = fClass === opt ? '' : opt)}
            >
              {opt} <span class="v2-pill-cnt">{cnt}</span>
            </button>
          {/each}
        </div>

        <div class="v2-layout-toggle" data-testid="view-toggle">
          <button
            type="button"
            class="v2-toggle-btn"
            class:active={viewLayout === 'table'}
            onclick={() => (viewLayout = 'table')}
          >
            📋 Tablo Görünümü
          </button>
          <button
            type="button"
            class="v2-toggle-btn"
            class:active={viewLayout === 'cards'}
            onclick={() => (viewLayout = 'cards')}
          >
            🎴 Bento Kart Görünümü
          </button>
        </div>
      </div>
    {/if}

    <div class="filters">
      <div class="flt flt-search">
        <label for="flt-search">Ara</label>
        <input
          id="flt-search"
          type="search"
          placeholder="Sembol, portföy veya kurum ara..."
          aria-label="Pozisyon ara"
          bind:value={qSearch}
        />
      </div>
      <div class="flt flt-class">
        <label for="flt-class">Sınıf</label>
        <select id="flt-class" bind:value={fClass}>
          <option value="">(hepsi)</option>
          {#each vm.classOptions as o}<option value={o}>{o}</option>{/each}
        </select>
      </div>
      <div class="flt">
        <label for="flt-portfoy">Portföy</label>
        <select id="flt-portfoy" bind:value={fPortfoy}>
          <option value="">(hepsi)</option>
          {#each vm.portfoyOptions as o}<option value={o}>{o}</option>{/each}
        </select>
      </div>
      <div class="flt">
        <label for="flt-hesap">Hesap</label>
        <select id="flt-hesap" bind:value={fHesap}>
          <option value="">(hepsi)</option>
          {#each vm.hesapOptions as o}<option value={o}>{o}</option>{/each}
        </select>
      </div>
    </div>

    <!-- Açık Pozisyonlar Tablo Görünümü (Mevcut test uyumluluğu için DOM'da korunur) -->
    <div data-testid="open-table" style:display={isV2 && viewLayout === 'cards' ? 'none' : 'block'}>
      <DataTable
        columns={levhaModu() && openFiltered.every((r) => r.guncelFiyat == null)
          ? openColumns.filter((c) => !['guncelFiyat', 'gerceklesmemisKz', 'gerceklesmemisPct'].includes(c.key))
          : openColumns}
        rows={openFiltered}
        initialSort={{ key: 'toplamMaliyetUsd', dir: 'desc' }}
        detail={rowTxns}
        rowKey={(r) => r.kod}
      />
    </div>

    <!-- V2 Bento Pozisyon Kartları Görünümü -->
    {#if isV2 && viewLayout === 'cards'}
      <div class="v2-bento-grid" data-testid="v2-bento-cards">
        {#if openFiltered.length === 0}
          <div class="v2-empty-cards">
            Aramanıza veya seçili filtrelere uygun açık pozisyon bulunamadı.
          </div>
        {:else}
          {#each openFiltered as r (r.kod)}
            <div class="v2-pos-card" class:expanded={expandedCardKod === r.kod}>
              <div class="v2-card-top">
                <div class="v2-card-info">
                  <div class="v2-card-sym-row">
                    <span class="v2-card-symbol">{r.kod}</span>
                    <span class="v2-class-tag">{r.sinif}</span>
                  </div>
                  <div class="v2-card-meta">
                    <span>{r.portfoy}</span>
                    <span class="v2-sep">·</span>
                    <span>{r.hesap}</span>
                  </div>
                </div>

                <div class="v2-card-kz-box">
                  {#if r.gerceklesmemisKz != null}
                    <div
                      class="v2-card-kz-badge"
                      class:pos={r.gerceklesmemisKz > 0}
                      class:neg={r.gerceklesmemisKz < 0}
                    >
                      <span class="v2-kz-arrow">{r.gerceklesmemisKz > 0 ? '▲' : r.gerceklesmemisKz < 0 ? '▼' : '—'}</span>
                      <span class="v2-kz-num">{money(r.gerceklesmemisKz, { sign: true })}</span>
                      {#if r.gerceklesmemisPct != null}
                        <span class="v2-kz-pct">({pct(r.gerceklesmemisPct)})</span>
                      {/if}
                    </div>
                  {:else}
                    <span class="v2-card-kz-dash" title="Fiyat bekleniyor">—</span>
                  {/if}
                </div>
              </div>

              <!-- Fiyat & Maliyet Izgarası -->
              <div class="v2-card-metrics">
                <div class="v2-c-metric">
                  <span class="v2-c-lbl">Güncel Fiyat</span>
                  <span class="v2-c-val num strong">{r.guncelFiyat != null ? money(r.guncelFiyat) : '—'}</span>
                </div>
                <div class="v2-c-metric">
                  <span class="v2-c-lbl">Ort. Maliyet</span>
                  <span class="v2-c-val num">{money(r.ortMaliyetUsd)}</span>
                </div>
                <div class="v2-c-metric">
                  <span class="v2-c-lbl">Toplam Maliyet</span>
                  <span class="v2-c-val num">{money(r.toplamMaliyetUsd)}</span>
                </div>
                <div class="v2-c-metric">
                  <span class="v2-c-lbl">Lot</span>
                  <span class="v2-c-val num">{lot(r.lot)}</span>
                </div>
              </div>

              <!-- Portföy Payı Çubuğu -->
              <div class="v2-card-pay-wrap">
                <div class="v2-pay-label-row">
                  <span class="v2-pay-title">Portföydeki Payı</span>
                  <span class="v2-pay-val num">{pct(r.pay)}</span>
                </div>
                <div class="v2-pay-track">
                  <div
                    class="v2-pay-bar"
                    style:width="{Math.max(Math.min(r.pay * 100, 100), 2)}%"
                  ></div>
                </div>
              </div>

              <!-- Seviyeler -->
              {#if r.seviye && r.seviye !== DASH}
                <div class="v2-card-levels">
                  {@html r.seviye}
                </div>
              {/if}

              <!-- Detay / Genişleme Butonu -->
              <button
                type="button"
                class="v2-card-expand-btn"
                onclick={() => (expandedCardKod = expandedCardKod === r.kod ? null : r.kod)}
              >
                <span>{expandedCardKod === r.kod ? '▲ İşlem Geçmişini Kapat' : '▼ İşlem Geçmişi & Seviye Yönet'}</span>
              </button>

              {#if expandedCardKod === r.kod}
                <div class="v2-card-detail-body">
                  {@render rowTxns(r)}
                </div>
              {/if}
            </div>
          {/each}
        {/if}
      </div>
    {/if}

    <!-- H6 Tutma Süresi Dağılımı Paneli -->
    <div class="holding-panel" data-testid="holding-panel">
      <SectionHeader title="Tutma süresi dağılımı" note="satış işlemleri" />
      <div class="holding-summary">
        <div class="holding-kpi win">
          <span class="holding-badge win">Kazanan işlemler</span>
          <div class="holding-nums">
            <span>ortalama <strong>{Math.round(vm.holdingStats.avgWin)} gün</strong></span>
            <span class="hint inline">(medyan {Math.round(vm.holdingStats.medianWin)})</span>
            <span class="holding-count">· {vm.holdingStats.winCount} işlem</span>
          </div>
        </div>
        <div class="holding-kpi loss">
          <span class="holding-badge loss">Kaybeden işlemler</span>
          <div class="holding-nums">
            <span>ortalama <strong>{Math.round(vm.holdingStats.avgLoss)} gün</strong></span>
            <span class="hint inline">(medyan {Math.round(vm.holdingStats.medianLoss)})</span>
            <span class="holding-count">· {vm.holdingStats.lossCount} işlem</span>
          </div>
        </div>
      </div>

      <div class="holding-histogram">
        <div class="hist-legend">
          <span class="hist-legend-item"><span class="swatch win"></span> Kazanan</span>
          <span class="hist-legend-item"><span class="swatch loss"></span> Kaybeden</span>
        </div>
        <div class="hist-bars">
          {#each vm.holdingStats.buckets as b}
            <div class="hist-col">
              <div class="hist-bars-pair">
                <div class="hist-bar-wrap">
                  {#if b.winCount > 0}
                    <div class="hist-bar win" style:height="{Math.max((b.winCount / vm.holdingStats.maxBucketCount) * 80, 6)}px">
                      <span class="hist-bar-count">{b.winCount}</span>
                    </div>
                  {/if}
                </div>
                <div class="hist-bar-wrap">
                  {#if b.lossCount > 0}
                    <div class="hist-bar loss" style:height="{Math.max((b.lossCount / vm.holdingStats.maxBucketCount) * 80, 6)}px">
                      <span class="hist-bar-count">{b.lossCount}</span>
                    </div>
                  {/if}
                </div>
              </div>
              <span class="hist-label">{b.label} gün</span>
            </div>
          {/each}
        </div>
      </div>

      {#if vm.holdingStats.excludedCount > 0}
        <p class="holding-excluded hint">
          ℹ {vm.holdingStats.excludedCount} işlem tutma süresi hesaplanamadığı için hariç tutuldu.
        </p>
      {/if}

      {#if vm.holdingStats.comment}
        <div class="holding-comment" data-testid="holding-comment">
          💡 {vm.holdingStats.comment}
        </div>
      {/if}
    </div>

    <SectionHeader title="Kapalı pozisyonlar" />
    <div data-testid="closed-table">
      <DataTable
        columns={closedColumns}
        rows={vm.closedRows}
        initialSort={{ key: 'kod', dir: 'asc' }}
        detail={rowTxns}
        rowKey={(r) => r.kod}
      />
    </div>

    <aside class="notes" data-testid="pozisyonlar-notes">
      <p class="approx">
        Portföy / Hesap sütunu enstrümanın son işlemine göre gösterilir (yaklaşık).
      </p>
    </aside>
  </section>
{:else}
  <EmptyState title="Pozisyonlar" detail="Veri bekleniyor." />
{/if}

<style>
  .pozisyonlar {
    padding: var(--space-05) var(--space-05) var(--space-07);
    max-width: min(1240px, 96vw);
    margin: 0 auto;
  }
  .filters {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-05);
    margin: var(--space-03) 0 var(--space-04);
  }
  .flt {
    display: flex;
    flex-direction: column;
    gap: var(--space-02);
    font-size: var(--font-12);
  }
  .flt label {
    color: var(--ink-soft);
    letter-spacing: 0.02em;
  }
  .flt select {
    padding: var(--space-02) var(--space-03);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
  }
  .notes {
    margin-top: var(--space-05);
    font-size: var(--font-12);
    color: var(--ink-soft);
  }
  .notes .approx {
    margin: 0;
  }

  .rowdetail {
    padding: var(--space-03) var(--space-05) var(--space-05);
  }
  .summary-strip {
    background: var(--surface-2, rgba(255, 255, 255, 0.03));
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    padding: var(--space-03) var(--space-04);
    margin-bottom: var(--space-04);
    display: flex;
    flex-direction: column;
    gap: var(--space-02);
    font-size: var(--font-14);
  }
  .strip-line1 {
    font-weight: 600;
    display: flex;
    align-items: center;
    gap: var(--space-03);
  }
  .strip-line2 {
    color: var(--ink-soft);
    font-size: var(--font-12);
  }
  .sales-block {
    margin: var(--space-04) 0;
  }
  .sales-title {
    margin: 0 0 var(--space-03);
    font-size: var(--font-12);
    font-weight: 600;
    color: var(--ink-soft);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .badge-kapandi {
    display: inline-block;
    padding: var(--space-01) var(--space-03);
    background: rgba(239, 68, 68, 0.15);
    color: var(--loss);
    border: 1px solid rgba(239, 68, 68, 0.35);
    border-radius: var(--radius-sm);
    font-size: var(--font-12);
    font-weight: 700;
    letter-spacing: 0.03em;
  }
  .badge-warn {
    display: inline-flex;
    align-items: center;
    gap: var(--space-02);
    padding: var(--space-01) var(--space-03);
    background: rgba(234, 179, 8, 0.15);
    color: var(--gold);
    border: 1px solid rgba(234, 179, 8, 0.35);
    border-radius: var(--radius-sm);
    font-size: var(--font-12);
    font-weight: 600;
    margin-left: var(--space-02);
    vertical-align: middle;
  }
  .rd-sum {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-02) var(--space-05);
    font-size: var(--font-12);
    color: var(--ink-soft);
    letter-spacing: 0.02em;
    margin: var(--space-03) 0 var(--space-03);
  }
  .all-txns {
    margin-top: var(--space-04);
  }
  .all-txns-summary {
    cursor: pointer;
    font-size: var(--font-12);
    font-weight: 600;
    color: var(--ink-soft);
    padding: var(--space-02) 0;
    user-select: none;
  }
  .all-txns-summary:hover {
    color: var(--ink);
  }
  .subtable {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--font-12);
  }
  .subtable th {
    text-align: left;
    font-weight: 600;
    color: var(--ink-soft);
    padding: var(--space-02) var(--space-03);
    border-bottom: 1px solid var(--hairline);
  }
  .subtable td {
    padding: var(--space-02) var(--space-03);
    border-bottom: 1px solid var(--hairline);
    color: var(--ink);
  }
  .subtable .r {
    text-align: right;
  }
  .subtable .num {
    font-variant-numeric: tabular-nums;
    font-feature-settings: 'tnum' 1;
  }
  .subtable .gain {
    color: var(--gain);
  }
  .subtable .loss {
    color: var(--loss);
  }
  .subtable .yon.al {
    color: var(--gain);
  }
  .subtable .yon.sat {
    color: var(--loss);
  }
  .subtable .note {
    color: var(--ink-soft);
    max-width: 16rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .muted {
    font-size: var(--font-12);
    color: var(--ink-soft);
    margin: 0;
  }

  .holding-panel {
    background: var(--surface);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-md);
    padding: var(--space-05) var(--space-05) var(--space-05);
    margin: var(--space-06) 0 var(--space-06);
  }
  .holding-summary {
    display: grid;
    grid-template-columns: 1fr;
    gap: var(--space-04);
    margin: var(--space-04) 0 var(--space-05);
  }
  @media (min-width: 672px) {
    .holding-summary {
      grid-template-columns: 1fr 1fr;
    }
  }
  .holding-kpi {
    background: var(--bg);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    padding: var(--space-04) var(--space-05);
    display: flex;
    flex-direction: column;
    gap: var(--space-03);
  }
  .holding-badge {
    font-size: var(--font-12);
    font-weight: 600;
    align-self: flex-start;
    padding: var(--space-01) var(--space-03);
    border-radius: var(--radius-sm);
  }
  .holding-badge.win {
    background: rgba(46, 160, 67, 0.15);
    color: #2ea043;
  }
  .holding-badge.loss {
    background: rgba(218, 54, 51, 0.15);
    color: #da3633;
  }
  .holding-nums {
    font-size: var(--font-14);
    display: flex;
    align-items: baseline;
    gap: var(--space-02);
    flex-wrap: wrap;
  }
  .holding-nums strong {
    font-size: var(--font-16);
  }
  .holding-nums .hint.inline {
    font-size: var(--font-12);
    color: var(--ink-soft);
  }
  .holding-count {
    font-size: var(--font-12);
    color: var(--ink-soft);
  }
  .holding-histogram {
    margin: var(--space-05) 0;
    padding: var(--space-05);
    background: var(--bg);
    border-radius: var(--radius-sm);
  }
  .hist-legend {
    display: flex;
    gap: var(--space-05);
    font-size: var(--font-12);
    margin-bottom: var(--space-04);
  }
  .hist-legend-item {
    display: flex;
    align-items: center;
    gap: var(--space-03);
    color: var(--ink-soft);
  }
  .swatch {
    width: 0.75rem;
    height: 0.75rem;
    border-radius: var(--radius-sm);
  }
  .swatch.win {
    background: #2ea043;
  }
  .swatch.loss {
    background: #da3633;
  }
  .hist-bars {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: var(--space-03);
    align-items: flex-end;
    height: 120px;
    padding-top: var(--space-05);
  }
  .hist-col {
    display: flex;
    flex-direction: column;
    align-items: center;
    height: 100%;
    justify-content: flex-end;
  }
  .hist-bars-pair {
    display: flex;
    gap: var(--space-02);
    align-items: flex-end;
    height: 90px;
    width: 100%;
    justify-content: center;
  }
  .hist-bar-wrap {
    flex: 1;
    max-width: 24px;
    height: 100%;
    display: flex;
    align-items: flex-end;
  }
  .hist-bar {
    width: 100%;
    border-radius: var(--radius-sm) var(--radius-sm) 0 0;
    display: flex;
    justify-content: center;
    align-items: flex-start;
    padding-top: var(--space-01);
    transition: height 0.2s ease;
  }
  .hist-bar.win {
    background: #2ea043;
  }
  .hist-bar.loss {
    background: #da3633;
  }
  .hist-bar-count {
    font-size: var(--font-12);
    color: #fff;
    font-weight: 600;
  }
  .hist-label {
    font-size: var(--font-12);
    color: var(--ink-soft);
    margin-top: var(--space-03);
    white-space: nowrap;
  }
  .holding-excluded {
    font-size: var(--font-12);
    color: var(--ink-soft);
    margin: var(--space-03) 0 0;
  }
  .holding-comment {
    margin-top: var(--space-04);
    padding: var(--space-03) var(--space-04);
    background: rgba(210, 153, 34, 0.1);
    border-left: 3px solid var(--gold);
    border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
    font-size: var(--font-14);
    color: var(--ink);
  }
  :global(.badge-level-cross) {
    display: inline-block;
    padding: var(--space-01) var(--space-02);
    border-radius: var(--radius-sm);
    font-size: var(--font-12);
    font-weight: 600;
    margin-left: var(--space-02);
    vertical-align: middle;
  }
  :global(.badge-level-cross.loss) {
    background: rgba(239, 68, 68, 0.15);
    color: var(--loss);
    border: 1px solid rgba(239, 68, 68, 0.35);
  }
  :global(.badge-level-cross.gain) {
    background: rgba(34, 197, 94, 0.15);
    color: var(--gain);
    border: 1px solid rgba(34, 197, 94, 0.35);
  }

  /* =========================================================
     V2 KOMUTA MERKEZİ - POZİSYONLAR
     ========================================================= */
  .flt.flt-search {
    flex: 1 1 200px;
    max-width: 320px;
  }
  .flt.flt-search input[type='search'] {
    padding: var(--space-02) var(--space-03);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-size: var(--font-14);
  }
  .flt.flt-search input[type='search']:focus {
    outline: none;
    border-color: var(--gold, #f59e0b);
    box-shadow: 0 0 0 2px rgba(245, 158, 11, 0.2);
  }

  .v2-filter-toolbar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--space-05);
    flex-wrap: wrap;
    margin: var(--space-04) 0 var(--space-05);
    padding: var(--space-04) var(--space-05);
    background: rgba(255, 255, 255, 0.02);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-lg);
  }

  .v2-pills-row {
    display: flex;
    gap: var(--space-03);
    flex-wrap: wrap;
    align-items: center;
  }
  .v2-filter-pill {
    background: rgba(255, 255, 255, 0.04);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-full);
    padding: var(--space-02) var(--space-04);
    font-size: var(--font-14);
    font-weight: 600;
    color: var(--ink-soft);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: var(--space-02);
    transition: all 0.15s ease;
  }
  .v2-filter-pill:hover {
    background: rgba(255, 255, 255, 0.08);
    color: var(--ink);
    border-color: rgba(245, 158, 11, 0.3);
  }
  .v2-filter-pill.active {
    background: rgba(245, 158, 11, 0.15);
    border-color: #f59e0b;
    color: #fbbf24;
    box-shadow: 0 0 10px rgba(245, 158, 11, 0.2);
  }
  .v2-pill-cnt {
    font-size: var(--font-12);
    opacity: 0.8;
    font-weight: 500;
    background: rgba(0, 0, 0, 0.25);
    padding: var(--space-01) var(--space-02);
    border-radius: var(--radius-full);
  }

  .v2-layout-toggle {
    display: inline-flex;
    background: rgba(0, 0, 0, 0.3);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-md);
    padding: var(--space-01);
    gap: var(--space-01);
  }
  .v2-toggle-btn {
    background: transparent;
    border: 1px solid transparent;
    padding: var(--space-02) var(--space-04);
    border-radius: var(--radius-sm);
    font-size: var(--font-14);
    font-weight: 600;
    color: var(--ink-soft);
    cursor: pointer;
    transition: all 0.15s ease;
  }
  .v2-toggle-btn.active {
    background: rgba(245, 158, 11, 0.2);
    color: #fbbf24;
    border-color: rgba(245, 158, 11, 0.4);
  }

  .v2-bento-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
    gap: var(--space-05);
    margin: var(--space-05) 0 var(--space-06);
  }
  .v2-pos-card {
    background: linear-gradient(145deg, rgba(26, 28, 34, 0.95), rgba(18, 19, 23, 0.98));
    border: 1px solid rgba(255, 255, 255, 0.08);
    border-radius: var(--radius-lg);
    padding: var(--space-05);
    display: flex;
    flex-direction: column;
    gap: var(--space-04);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.2);
    transition: transform 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease;
  }
  .v2-pos-card:hover {
    transform: translateY(-2px);
    border-color: rgba(245, 158, 11, 0.35);
    box-shadow: 0 12px 30px rgba(0, 0, 0, 0.3);
  }
  .v2-pos-card.expanded {
    border-color: #f59e0b;
    box-shadow: 0 12px 32px rgba(245, 158, 11, 0.15);
  }

  .v2-card-top {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: var(--space-03);
  }
  .v2-card-sym-row {
    display: flex;
    align-items: center;
    gap: var(--space-03);
  }
  .v2-card-symbol {
    font-size: var(--font-24);
    font-weight: 800;
    color: #f8fafc;
    letter-spacing: -0.01em;
  }
  .v2-class-tag {
    font-size: var(--font-12);
    font-weight: 700;
    padding: var(--space-01) var(--space-03);
    border-radius: var(--radius-sm);
    background: rgba(245, 158, 11, 0.12);
    color: #fbbf24;
    border: 1px solid rgba(245, 158, 11, 0.25);
  }
  .v2-card-meta {
    font-size: var(--font-12);
    color: #94a3b8;
    display: flex;
    align-items: center;
    gap: var(--space-02);
    margin-top: var(--space-01);
  }
  .v2-sep {
    color: var(--hairline);
  }

  .v2-card-kz-badge {
    display: inline-flex;
    align-items: center;
    gap: var(--space-02);
    padding: var(--space-02) var(--space-03);
    border-radius: var(--radius-md);
    font-size: var(--font-14);
    font-weight: 700;
    white-space: nowrap;
  }
  .v2-card-kz-badge.pos {
    background: rgba(16, 185, 129, 0.15);
    color: #10b981;
    border: 1px solid rgba(16, 185, 129, 0.3);
  }
  .v2-card-kz-badge.neg {
    background: rgba(239, 68, 68, 0.15);
    color: #ef4444;
    border: 1px solid rgba(239, 68, 68, 0.3);
  }
  .v2-card-kz-dash {
    color: #64748b;
    font-weight: 700;
    font-size: var(--font-18);
  }
  .v2-kz-pct {
    font-size: var(--font-12);
    opacity: 0.9;
  }

  .v2-card-metrics {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: var(--space-03);
    background: rgba(0, 0, 0, 0.25);
    border: 1px solid rgba(255, 255, 255, 0.05);
    border-radius: var(--radius-md);
    padding: var(--space-04) var(--space-03);
  }
  .v2-c-metric {
    display: flex;
    flex-direction: column;
    gap: var(--space-02);
    min-width: 0;
  }
  .v2-c-lbl {
    font-size: var(--font-12);
    color: #94a3b8;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .v2-c-val {
    font-size: var(--font-16);
    font-weight: 600;
    color: #f1f5f9;
    white-space: nowrap;
  }
  .v2-c-val.strong {
    font-weight: 700;
    color: #fbbf24;
  }

  .v2-card-pay-wrap {
    display: flex;
    flex-direction: column;
    gap: var(--space-02);
  }
  .v2-pay-label-row {
    display: flex;
    justify-content: space-between;
    font-size: var(--font-12);
    color: #94a3b8;
  }
  .v2-pay-track {
    height: 6px;
    border-radius: var(--radius-full);
    background: rgba(255, 255, 255, 0.08);
    overflow: hidden;
  }
  .v2-pay-bar {
    height: 100%;
    border-radius: var(--radius-full);
    background: linear-gradient(90deg, #f59e0b, #fbbf24);
  }

  .v2-card-levels {
    font-size: var(--font-12);
    padding: var(--space-03) var(--space-03);
    background: rgba(255, 255, 255, 0.03);
    border-radius: var(--radius-sm);
    border: 1px dashed rgba(255, 255, 255, 0.1);
    color: #cbd5e1;
  }

  .v2-card-expand-btn {
    background: rgba(255, 255, 255, 0.03);
    border: 1px solid rgba(255, 255, 255, 0.08);
    border-radius: var(--radius-md);
    padding: var(--space-03);
    color: #fbbf24;
    font-size: var(--font-14);
    font-weight: 600;
    cursor: pointer;
    text-align: center;
    transition: all 0.15s ease;
  }
  .v2-card-expand-btn:hover {
    background: rgba(245, 158, 11, 0.12);
    border-color: rgba(245, 158, 11, 0.3);
  }

  .v2-card-detail-body {
    background: var(--bg);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-md);
    padding: var(--space-03);
    margin-top: var(--space-02);
  }

  .v2-empty-cards {
    grid-column: 1 / -1;
    padding: var(--space-08);
    text-align: center;
    color: var(--ink-soft);
    background: var(--surface);
    border-radius: var(--radius-md);
    border: 1px dashed var(--hairline);
    font-size: var(--font-16);
  }

  /* Pozisyonlar V2 Mode Genel İyileştirmeleri */
  .pozisyonlar.v2-mode .flt label {
    font-size: var(--font-14);
    font-weight: 600;
  }
  .pozisyonlar.v2-mode .flt select,
  .pozisyonlar.v2-mode .flt input {
    padding: var(--space-03) var(--space-04);
    font-size: var(--font-14);
    border-radius: var(--radius-md);
  }
  .pozisyonlar.v2-mode .holding-panel {
    border-radius: var(--radius-lg);
    padding: var(--space-06);
    border: 1px solid var(--hairline);
  }
  .pozisyonlar.v2-mode .holding-comment {
    font-size: var(--font-16);
    line-height: 1.5;
  }
</style>
