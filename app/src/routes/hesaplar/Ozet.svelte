<script lang="ts">
  import type { Dataset, PersonalTx } from '../../lib/data/types'
  import {
    monthlyTotals,
    monthSummary,
    categoryBreakdown,
    instalmentSchedule,
    ozetDimensionGroups,
    type OzetDimension,
    type MonthlyTotal,
    type CategoryBreakdown,
    type InstalmentScheduleItem,
  } from '../../lib/data/personal'
  import { cardStatement, formatStatementSummary, type StatementPeriodInfo } from '../../lib/data/accounts'
  import { copyText } from '../../lib/clipboard'
  import { fmtCurrency, tryFmt, usd, monthLabel, monthShort, todayLocalIso } from '../../lib/format'
  import { settings, levhaModu } from '../../lib/settings.svelte'
  import Odemeler, { type Odeme } from '../../lib/v3/Odemeler.svelte'
  import { yaklasanOdemeler } from '../../lib/v3/ozet'
  import BarChart from '../../lib/charts/BarChart.svelte'
  import Donut from '../../lib/charts/Donut.svelte'
  import EmptyState from '../../lib/ui/EmptyState.svelte'

  let {
    dataset,
    today = todayLocalIso(),
  }: {
    dataset?: Dataset | null
    today?: string
  } = $props()

  const rows = $derived<PersonalTx[]>(
    dataset?.personalTx ?? [],
  )
  const categories = $derived(dataset?.categories ?? [])
  const people = $derived((dataset?.people ?? []).filter((p) => p.aktif !== false))
  const accounts = $derived((dataset?.personalAccounts ?? []).filter((a) => a.aktif !== false))
  const showDimensionSelector = $derived(people.length >= 2 && accounts.length >= 2)
  let dimension = $state<OzetDimension>('kisi')

  const hasRows = $derived(rows.length > 0)

  const [currYear, currMonth] = $derived(today.split('-').map(Number))
  const currentMonthKey = $derived(`${currYear}-${String(currMonth).padStart(2, '0')}`)
  let selectedMonth = $state<string | null>(null)
  const activeMonth = $derived(selectedMonth ?? currentMonthKey)
  const [activeYear, activeMonthNum] = $derived(activeMonth.split('-').map(Number))
  const isCurrentMonth = $derived(activeMonth === currentMonthKey)
  const activeMonthLabel = $derived(monthLabel(activeMonth + '-01'))

  /** Twelve "Eki 2025"-style labels collide on a 12-month axis, so show the
   *  month alone and carry the year only where it changes. */
  const axisLabel = (ay: string, i: number) => {
    const m = Number(ay.split('-')[1])
    return i === 0 || m === 1
      ? `${monthShort(ay + '-01')} ${ay.slice(2, 4)}`
      : monthShort(ay + '-01')
  }

  const emptyMonths = $derived.by(() => {
    const res: { label: string; value: number; key: string }[] = []
    for (let i = 11; i >= 0; i--) {
      const mIndex = currYear * 12 + (currMonth - 1) - i
      const y = Math.floor(mIndex / 12)
      const m = (mIndex % 12) + 1
      const ay = `${y}-${String(m).padStart(2, '0')}`
      res.push({ label: axisLabel(ay, 11 - i), value: 0, key: ay })
    }
    return res
  })

  // Tekil / global sade görünüm türetmeleri
  const monthly = $derived(monthlyTotals(rows, today, 12))
  const summary = $derived(monthSummary(rows, currYear, currMonth, today))
  const catBreakdown = $derived(categoryBreakdown(rows, activeYear, activeMonthNum, today, 'TRY'))
  const upcomingInstalments = $derived(instalmentSchedule(rows, today, 3))
  const activeMonthGiderTry = $derived(catBreakdown.reduce((sum, c) => sum + c.toplam, 0))

  const isV2 = $derived(Boolean(settings.uiMode !== 'classic'))
  const activeSummary = $derived(
    isCurrentMonth ? summary : monthSummary(rows, activeYear, activeMonthNum, today),
  )
  const activeGelirTry = $derived(activeSummary.gelir['TRY'] ?? 0)
  const activeGiderTry = $derived(activeSummary.gider['TRY'] ?? 0)
  const activeNetTry = $derived(activeGelirTry - activeGiderTry)
  const savingsRate = $derived(
    activeGelirTry > 0
      ? Math.round(((activeGelirTry - activeGiderTry) / activeGelirTry) * 100)
      : 0,
  )

  const hasTry = $derived(rows.some((r) => r.paraBirimi === 'TRY' && r.tarih <= today))
  const hasUsd = $derived(rows.some((r) => r.paraBirimi === 'USD' && r.tarih <= today))
  const hasEur = $derived(rows.some((r) => r.paraBirimi === 'EUR' && r.tarih <= today))

  const tryMonthlyBars = $derived(
    monthly
      .filter((m) => m.para === 'TRY')
      .map((m, i) => ({ label: axisLabel(m.ay, i), value: m.toplam, key: m.ay })),
  )
  const usdMonthlyBars = $derived(
    monthly
      .filter((m) => m.para === 'USD')
      .map((m, i) => ({ label: axisLabel(m.ay, i), value: m.toplam, key: m.ay })),
  )
  const eurMonthlyBars = $derived(
    monthly
      .filter((m) => m.para === 'EUR')
      .map((m, i) => ({ label: axisLabel(m.ay, i), value: m.toplam, key: m.ay })),
  )

  const catName = (kod: string) => categories.find((c) => c.kod === kod)?.ad ?? kod
  const donutSlices = $derived(
    catBreakdown.map((c) => ({
      label: catName(c.kod),
      value: c.toplam,
    })),
  )

  let selectedCatKod = $state<string | null>(null)
  const activeCatKod = $derived(
    (selectedCatKod && catBreakdown.some((c) => c.kod === selectedCatKod))
      ? selectedCatKod
      : catBreakdown[0]?.kod ?? null,
  )
  const activeCatLabel = $derived(activeCatKod ? catName(activeCatKod) : null)

  const activeCatTransactions = $derived.by(() => {
    if (!activeCatKod) return []
    const prefix = activeMonth
    return rows
      .filter(
        (r) =>
          r.tarih.startsWith(prefix) &&
          r.tarih <= today &&
          r.durum !== 'planlandi' &&
          r.tur === 'GIDER' &&
          r.paraBirimi === 'TRY' &&
          r.kategori === activeCatKod,
      )
      .sort((a, b) => b.tarih.localeCompare(a.tarih) || b.id.localeCompare(a.id))
  })

  const activeCatTotal = $derived(
    activeCatTransactions.reduce((sum, r) => sum + r.tutar, 0),
  )

  let groupSelectedCat = $state<Record<string, string>>({})

  function getGroupActiveCat(groupKey: string, breakdown: CategoryBreakdown[]): string | null {
    const sel = groupSelectedCat[groupKey]
    if (sel && breakdown.some((c) => c.kod === sel)) return sel
    return breakdown[0]?.kod ?? null
  }

  function getGroupCatTransactions(groupKey: string, catKod: string | null): PersonalTx[] {
    if (!catKod) return []
    const prefix = activeMonth
    return rows
      .filter((r) => {
        if (!r.tarih.startsWith(prefix) || r.tarih > today || r.durum === 'planlandi' || r.tur !== 'GIDER' || r.paraBirimi !== 'TRY') {
          return false
        }
        if (r.kategori !== catKod) return false
        if (dimension === 'kisi' && r.sahip !== groupKey) return false
        if (dimension === 'hesap' && r.hesap !== groupKey) return false
        return true
      })
      .sort((a, b) => b.tarih.localeCompare(a.tarih) || b.id.localeCompare(a.id))
  }

  const instBars = $derived(
    upcomingInstalments
      .filter((s) => s.para === 'TRY')
      .map((s) => ({
        label: monthLabel(s.ay + '-01'),
        value: s.toplam,
      })),
  )
  const hasInstalments = $derived(instBars.some((b) => b.value > 0))

  const giderTry = $derived(summary.gider['TRY'] ?? 0)
  const giderUsd = $derived(summary.gider['USD'] ?? 0)
  const giderEur = $derived(summary.gider['EUR'] ?? 0)
  const gelirTry = $derived(summary.gelir['TRY'] ?? 0)
  const gelirUsd = $derived(summary.gelir['USD'] ?? 0)
  const gelirEur = $derived(summary.gelir['EUR'] ?? 0)

  // Boyutlu kırılım türetmeleri
  const dimensionGroups = $derived(
    showDimensionSelector
      ? ozetDimensionGroups(rows, dimension, people, accounts, today, activeYear, activeMonthNum)
      : [],
  )

  function getGroupBars(list: MonthlyTotal[], para: string) {
    return list
      .filter((m) => m.para === para)
      .map((m, i) => ({ label: axisLabel(m.ay, i), value: m.toplam, key: m.ay }))
  }
  function getGroupDonut(breakdown: CategoryBreakdown[]) {
    return breakdown.map((c) => ({
      label: catName(c.kod),
      value: c.toplam,
    }))
  }
  function getGroupInstalments(instalments: InstalmentScheduleItem[]) {
    return instalments
      .filter((s) => s.para === 'TRY')
      .map((s) => ({
        label: monthLabel(s.ay + '-01'),
        value: s.toplam,
      }))
  }

  interface PersonCardDebt {
    kartKod: string
    kartAd: string
    paraBirimi: string
    tip: 'ODENECEK' | 'DONEM_ICI'
    etiket: string
    tutar: number
    sonOdeme?: string
    kesim?: string
    statement: StatementPeriodInfo
  }

  function getPersonCardDebts(personKod: string): PersonCardDebt[] {
    const list: PersonCardDebt[] = []
    const creditCards = accounts.filter((a) => a.tur === 'KREDI_KARTI')

    for (const card of creditCards) {
      const stmt = cardStatement(rows, card, today)

      // Ödenecek Ekstre
      if (stmt.odenecekEkstre) {
        const odenen = stmt.odenecekEkstre.sahipOdenen[personKod] ?? 0
        const tutar = Math.max(0, Math.round(((stmt.odenecekEkstre.sahipToplami[personKod] ?? 0) - odenen) * 100) / 100)
        if (tutar > 0) {
          list.push({
            kartKod: card.kod,
            kartAd: card.ad,
            paraBirimi: card.paraBirimi,
            tip: 'ODENECEK',
            etiket: stmt.odenecekEkstre.etiket,
            tutar,
            sonOdeme: stmt.odenecekEkstre.sonOdemeTarihi,
            kesim: stmt.odenecekEkstre.kesimTarihi,
            statement: stmt.odenecekEkstre,
          })
        }
      }

      // Dönem İçi
      if (stmt.donemIci) {
        const odenen = stmt.donemIci.sahipOdenen[personKod] ?? 0
        const tutar = Math.max(0, Math.round(((stmt.donemIci.sahipToplami[personKod] ?? 0) - odenen) * 100) / 100)
        if (tutar > 0) {
          list.push({
            kartKod: card.kod,
            kartAd: card.ad,
            paraBirimi: card.paraBirimi,
            tip: 'DONEM_ICI',
            etiket: 'Dönem İçi (Gelecek Ekstre)',
            tutar,
            sonOdeme: stmt.donemIci.sonOdemeTarihi,
            kesim: stmt.donemIci.kesimTarihi,
            statement: stmt.donemIci,
          })
        }
      }
    }

    return list
  }

  const fmt = (n: number, cur = 'TRY') => fmtCurrency(n, cur)
  const personName = (kod: string) => (dataset?.people ?? []).find((p) => p.kod === kod)?.ad ?? kod

  let kopyalananKartKey = $state<string | null>(null)
  let kopyaHataKartKey = $state<string | null>(null)
  let kopyaDurumu = $state('')
  let sonKopyaMesaji = ''
  let kopyaTimer: ReturnType<typeof setTimeout> | undefined

  $effect(() => {
    return () => clearTimeout(kopyaTimer)
  })

  async function kopyalaKisiKartBorcu(personKod: string, cd: PersonCardDebt) {
    const text = formatStatementSummary({
      account: { kod: cd.kartKod, ad: cd.kartAd, paraBirimi: cd.paraBirimi },
      statement: cd.statement,
      fmt,
      catName,
      personName,
      sahipKod: personKod,
    })
    const key = `${personKod}:${cd.kartKod}:${cd.tip}`
    const ok = await copyText(text)
    clearTimeout(kopyaTimer)
    kopyalananKartKey = ok ? key : null
    kopyaHataKartKey = ok ? null : key

    let msg = ok
      ? `${personName(personKod)} — ${cd.kartAd} dökümü kopyalandı`
      : 'Kopyalanamadı'
    if (msg === sonKopyaMesaji) msg += '\u00A0'
    sonKopyaMesaji = msg
    kopyaDurumu = msg

    kopyaTimer = setTimeout(() => {
      kopyalananKartKey = null
      kopyaHataKartKey = null
      kopyaDurumu = ''
    }, 2500)
  }

  // V3: ödenecek ekstreler ile 30 gün içindeki planlı ödemeler tek listede.
  const odemeler = $derived.by<Odeme[]>(() => {
    if (!levhaModu()) return []
    const ekstreler: Odeme[] = []
    for (const card of accounts.filter((a) => a.tur === 'KREDI_KARTI')) {
      const e = cardStatement(rows, card, today).odenecekEkstre
      if (e?.sonOdemeTarihi && e.kalan > 0.005) {
        ekstreler.push({
          key: `ekstre:${card.kod}`,
          ad: card.ad,
          alt: 'Kart ekstresinin tamamı',
          tarih: e.sonOdemeTarihi,
          tutar: fmtCurrency(e.kalan, card.paraBirimi),
          href: `#/h/hesap/${encodeURIComponent(card.kod)}`,
        })
      }
    }
    const planli = yaklasanOdemeler(rows, today).map((r) => ({
      key: r.id,
      ad: r.aciklama || catName(r.kategori),
      alt: `${catName(r.kategori)} · ${accounts.find((a) => a.kod === r.hesap)?.ad ?? r.hesap}`,
      tarih: r.tarih,
      tutar: fmtCurrency(r.tutar, r.paraBirimi),
    }))
    return [...ekstreler, ...planli]
  })
</script>

<div class="ozet-container" class:v2-mode={settings.uiMode !== 'classic'}>
  <span class="sr-only" role="status">{kopyaDurumu}</span>
  {#if levhaModu()}
    <Odemeler {odemeler} {today} baslik="Sırada ne ödenecek" />
  {/if}
  {#if showDimensionSelector}
    <div class="dimension-selector-row" data-testid="dimension-selector">
      <span class="selector-label">Kırılım:</span>
      <div class="seg" role="group" aria-label="Kırılım Boyutu">
        <button
          type="button"
          class:on={dimension === 'kisi'}
          onclick={() => (dimension = 'kisi')}
        >
          Kişi
        </button>
        <button
          type="button"
          class:on={dimension === 'hesap'}
          onclick={() => (dimension = 'hesap')}
        >
          Hesap
        </button>
      </div>
    </div>
  {/if}

  {#if settings.uiMode !== 'classic' && hasRows}
    <div class="v2-ozet-top-deck">
      <!-- İnteraktif Ay Seçici Hap Şeridi -->
      <div class="v2-month-navigator">
        <div class="v2-nav-header">
          <div class="v2-nav-title-group">
            <span class="v2-section-badge">⚡ OBSİDYEN & KEHRİBAR V2</span>
            <h3 class="v2-nav-title">Dönem Gezgini: {activeMonthLabel}</h3>
          </div>
          {#if !isCurrentMonth}
            <button
              type="button"
              class="v2-btn-reset-now"
              onclick={() => (selectedMonth = null)}
              title="Bu aya dön"
            >
              ↺ Bu Ay ({monthShort(currentMonthKey + '-01')})
            </button>
          {/if}
        </div>

        <div class="v2-month-pills-strip">
          {#each emptyMonths.slice(-8) as m}
            {@const isSelected = activeMonth === m.key}
            <button
              type="button"
              class="v2-month-pill"
              class:active={isSelected}
              onclick={() => (selectedMonth = m.key)}
            >
              {m.label}
            </button>
          {/each}
        </div>
      </div>

      <!-- Gelir / Gider / Net Nakit Akışı & Tasarruf Oranı (%) Kartı -->
      <div class="v2-savings-card">
        <div class="v2-savings-head">
          <span class="v2-savings-title">Aylık Nakit Akışı & Tasarruf Oranı</span>
          <span class="v2-savings-badge" class:gain={savingsRate > 0} class:loss={savingsRate < 0}>
            Tasarruf: %{savingsRate}
          </span>
        </div>

        <div class="v2-cashflow-grid">
          <div class="v2-cf-item">
            <span class="v2-cf-label">Gelir</span>
            <span class="v2-cf-val num gain">{tryFmt(activeGelirTry)}</span>
          </div>
          <div class="v2-cf-item">
            <span class="v2-cf-label">Gider</span>
            <span class="v2-cf-val num loss">{tryFmt(activeGiderTry)}</span>
          </div>
          <div class="v2-cf-item">
            <span class="v2-cf-label">Net Akış</span>
            <span class="v2-cf-val num" class:gain={activeNetTry > 0} class:loss={activeNetTry < 0}>
              {tryFmt(activeNetTry, { sign: true })}
            </span>
          </div>
        </div>

        <div class="v2-savings-bar-container">
          <div class="v2-savings-bar-track">
            <div
              class="v2-savings-bar-fill"
              class:gain={savingsRate > 0}
              class:loss={savingsRate < 0}
              style:width="{Math.max(0, Math.min(100, Math.abs(savingsRate)))}%"
            ></div>
          </div>
          <span class="v2-savings-bar-hint">
            {activeGelirTry > 0 ? `Gelirin %${Math.max(0, savingsRate)} kadarı tasarruf edildi` : 'Bu dönemde gelir kaydı bulunmuyor'}
          </span>
        </div>
      </div>
    </div>
  {/if}

  {#if !hasRows}
    <div class="empty-banner">
      <EmptyState
        title="Henüz kayıt yok"
        detail="Telegram botundan harcama girdikçe burası dolacak. Örnek: markette 340 lira"
      />
    </div>

    <!-- Boş durumda da eksenleri çizili aylık grafik gösterilir -->
    <div class="charts-row">
      <section class="chart-card" data-chart="aylik-seyir">
        <h3 class="chart-title">Aylık Seyir (₺ TL)</h3>
        <BarChart bars={emptyMonths} fmt={(v) => tryFmt(v, { whole: true })} />
      </section>
    </div>
  {:else if showDimensionSelector}
    <!-- Boyutlandırılmış Bölümler (Kişi veya Hesap) -->
    <div class="dimension-groups">
      {#each dimensionGroups as g (g.key)}
        {@const gTryMonthly = getGroupBars(g.monthly, 'TRY')}
        {@const gUsdMonthly = getGroupBars(g.monthly, 'USD')}
        {@const gEurMonthly = getGroupBars(g.monthly, 'EUR')}
        {@const gDonut = getGroupDonut(g.categoryBreakdown)}
        {@const gInst = getGroupInstalments(g.instalments)}
        {@const gGiderTry = g.summary.gider['TRY'] ?? 0}
        {@const gGiderUsd = g.summary.gider['USD'] ?? 0}
        {@const gGiderEur = g.summary.gider['EUR'] ?? 0}
        {@const gGelirTry = g.summary.gelir['TRY'] ?? 0}
        {@const gGelirUsd = g.summary.gelir['USD'] ?? 0}
        {@const gGelirEur = g.summary.gelir['EUR'] ?? 0}
        {@const gHasActivity = g.summary.adet > 0 || gTryMonthly.some(b => b.value > 0) || gUsdMonthly.some(b => b.value > 0) || gEurMonthly.some(b => b.value > 0) || gInst.some(b => b.value > 0)}

        {#if gHasActivity}
          <div class="dimension-group-card" data-testid="dimension-group-{g.key}">
            <div class="group-header">
              <h3 class="group-title">{dimension === 'kisi' ? '👤' : '💳'} {g.label}</h3>
              <span class="count-badge num">{g.summary.adet} kayıt</span>
            </div>

            <div class="summary-figures">
              <div class="figure-block">
                <span class="figure-label">Toplam Gider</span>
                <span class="figure-value num">{tryFmt(gGiderTry)}</span>
                {#if gGiderUsd > 0}
                  <span class="figure-sub num">+ {usd(gGiderUsd)}</span>
                {/if}
                {#if gGiderEur > 0}
                  <span class="figure-sub num">+ {fmtCurrency(gGiderEur, 'EUR')}</span>
                {/if}
              </div>
              {#if gGelirTry > 0 || gGelirUsd > 0 || gGelirEur > 0}
                <div class="figure-block">
                  <span class="figure-label">Toplam Gelir</span>
                  <span class="figure-value num gain">{tryFmt(gGelirTry)}</span>
                  {#if gGelirUsd > 0}
                    <span class="figure-sub num gain">+ {usd(gGelirUsd)}</span>
                  {/if}
                  {#if gGelirEur > 0}
                    <span class="figure-sub num gain">+ {fmtCurrency(gGelirEur, 'EUR')}</span>
                  {/if}
                </div>
              {/if}
            </div>

            {#if dimension === 'kisi'}
              {@const cardDebts = getPersonCardDebts(g.key)}
              {#if cardDebts.length > 0}
                <div class="card-debt-alerts">
                  <span class="alerts-title">💳 Kredi Kartı Ekstre Borçları:</span>
                  <div class="debt-pills">
                    {#each cardDebts as cd}
                      {@const pillKey = `${g.key}:${cd.kartKod}:${cd.tip}`}
                      <div class="debt-pill" class:due={cd.tip === 'ODENECEK'}>
                        <div class="pill-info">
                          <a class="pill-card-link" href="#/h/hesap/{encodeURIComponent(cd.kartKod)}">
                            <strong>{cd.kartAd}</strong>
                          </a>
                          <span class="pill-type">
                            {cd.tip === 'ODENECEK' ? 'Ödenecek Ekstre' : 'Dönem İçi'}
                            {#if cd.sonOdeme} · Son Ödeme: <b>{cd.sonOdeme}</b>{/if}
                          </span>
                        </div>
                        <div class="pill-right">
                          <span class="pill-amount num loss">
                            {fmtCurrency(cd.tutar, cd.paraBirimi)}
                          </span>
                          <button
                            type="button"
                            class="btn-pill-copy"
                            data-testid="ozet-kart-kopyala-{g.key}-{cd.kartKod}-{cd.tip}"
                            data-copied={kopyalananKartKey === pillKey ? '' : undefined}
                            data-failed={kopyaHataKartKey === pillKey ? '' : undefined}
                            aria-label="Kopyala — {g.label} {cd.kartAd} dökümü"
                            onclick={() => kopyalaKisiKartBorcu(g.key, cd)}
                          >
                            {kopyalananKartKey === pillKey ? '✓ Kopyalandı' : kopyaHataKartKey === pillKey ? '! Hata' : '📋 Kopyala'}
                          </button>
                        </div>
                      </div>
                    {/each}
                  </div>
                </div>
              {/if}
            {/if}

            <!-- Aylık Seyir -->
            {#if gTryMonthly.some(b => b.value > 0) || gUsdMonthly.some(b => b.value > 0) || gEurMonthly.some(b => b.value > 0)}
              <div class="charts-row">
                {#if gTryMonthly.some(b => b.value > 0)}
                  <section class="chart-card" data-chart="aylik-seyir">
                    <div class="chart-card-header">
                      <h4 class="chart-title">Aylık Seyir (₺ TL)</h4>
                      <span class="chart-hint">Kategori dağılımı için aya tıklayın</span>
                    </div>
                    <BarChart
                      bars={gTryMonthly}
                      selectedKey={activeMonth}
                      onSelect={(b) => {
                        if (b.key) {
                          selectedMonth = b.key === selectedMonth ? null : b.key
                        }
                      }}
                      fmt={(v) => tryFmt(v, { whole: true })}
                    />
                  </section>
                {/if}
                {#if gUsdMonthly.some(b => b.value > 0)}
                  <section class="chart-card" data-chart="aylik-seyir">
                    <div class="chart-card-header">
                      <h4 class="chart-title">Aylık Seyir ($ USD)</h4>
                      <span class="chart-hint">Kategori dağılımı için aya tıklayın</span>
                    </div>
                    <BarChart
                      bars={gUsdMonthly}
                      selectedKey={activeMonth}
                      onSelect={(b) => {
                        if (b.key) {
                          selectedMonth = b.key === selectedMonth ? null : b.key
                        }
                      }}
                      fmt={(v) => usd(v, { whole: true })}
                    />
                  </section>
                {/if}
                {#if gEurMonthly.some(b => b.value > 0)}
                  <section class="chart-card" data-chart="aylik-seyir">
                    <div class="chart-card-header">
                      <h4 class="chart-title">Aylık Seyir (€ EUR)</h4>
                      <span class="chart-hint">Kategori dağılımı için aya tıklayın</span>
                    </div>
                    <BarChart
                      bars={gEurMonthly}
                      selectedKey={activeMonth}
                      onSelect={(b) => {
                        if (b.key) {
                          selectedMonth = b.key === selectedMonth ? null : b.key
                        }
                      }}
                      fmt={(v) => fmtCurrency(v, 'EUR', { whole: true })}
                    />
                  </section>
                {/if}
              </div>
            {/if}

            <!-- Kategori Dağılımı ve Taksit Yükü -->
            {#if gDonut.length > 0 || gInst.some(b => b.value > 0) || !isCurrentMonth}
              <div class="detail-row">
                {#if gDonut.length > 0}
                  {@const activeGroupCatKod = getGroupActiveCat(g.key, g.categoryBreakdown)}
                  {@const activeGroupCatLabel = activeGroupCatKod ? catName(activeGroupCatKod) : null}
                  {@const groupCatTxs = getGroupCatTransactions(g.key, activeGroupCatKod)}
                  {@const groupCatTotal = groupCatTxs.reduce((sum, r) => sum + r.tutar, 0)}
                  {@const activeGroupGiderTry = g.categoryBreakdown.reduce((sum, c) => sum + c.toplam, 0)}
                  <section class="breakdown-card">
                    <div class="breakdown-card-header">
                      <div class="breakdown-title-group">
                        <h4 class="chart-title">
                          Kategori Dağılımı ({isCurrentMonth ? 'Bu Ay · ' : ''}{activeMonthLabel})
                        </h4>
                        {#if !isCurrentMonth}
                          <button
                            type="button"
                            class="btn-reset-month"
                            onclick={() => (selectedMonth = null)}
                            title="Bu aya dön"
                          >
                            ↺ Bu aya dön
                          </button>
                        {/if}
                      </div>
                      <span class="breakdown-hint">Harcamaları görmek için kategoriye tıklayın</span>
                    </div>
                    <div class="breakdown-split">
                      <div class="breakdown-left">
                        <div class="donut-wrap">
                          <Donut
                            slices={gDonut}
                            total={activeGroupGiderTry}
                            totalLabel={isCurrentMonth ? 'Bu ay' : monthShort(activeMonth + '-01')}
                            selectedLabel={activeGroupCatLabel}
                            onSelect={(slice) => {
                              const cat = g.categoryBreakdown.find((c) => catName(c.kod) === slice.label)
                              if (cat) groupSelectedCat = { ...groupSelectedCat, [g.key]: cat.kod }
                            }}
                            fmt={(v) => tryFmt(v, { whole: true })}
                          />
                        </div>
                        <div class="cat-chips">
                          {#each g.categoryBreakdown as c}
                            {@const isSelected = c.kod === activeGroupCatKod}
                            {@const pct = activeGroupGiderTry > 0 ? Math.round((c.toplam / activeGroupGiderTry) * 100) : 0}
                            <button
                              type="button"
                              class="cat-chip"
                              class:active={isSelected}
                              onclick={() => { groupSelectedCat = { ...groupSelectedCat, [g.key]: c.kod } }}
                            >
                              <span class="chip-name">{catName(c.kod)}</span>
                              <span class="chip-amount num">{tryFmt(c.toplam)}</span>
                              <span class="chip-pct num">%{pct}</span>
                            </button>
                          {/each}
                        </div>
                      </div>
                      <div class="breakdown-right">
                        {#if activeGroupCatKod}
                          <div class="detail-header">
                            <div class="detail-title-row">
                              <h5 class="detail-cat-title">{activeGroupCatLabel}</h5>
                              <span class="detail-count num">{groupCatTxs.length} işlem</span>
                            </div>
                            <div class="detail-total-row">
                              <span class="detail-total-label">Toplam:</span>
                              <span class="detail-total-val num">{fmtCurrency(groupCatTotal, 'TRY')}</span>
                            </div>
                          </div>
                          {#if groupCatTxs.length === 0}
                            <div class="detail-empty">Bu kategoride işlem bulunmuyor.</div>
                          {:else}
                            <div class="detail-tx-list">
                              {#each groupCatTxs as tx (tx.id)}
                                <div class="detail-tx-item">
                                  <div class="tx-item-left">
                                    <div class="tx-date-row">
                                      <span class="tx-date num">{tx.tarih}</span>
                                      {#if tx.taksitPlaniId && tx.taksitNo != null && tx.taksitToplam != null}
                                        <span class="tx-instalment-badge num" title="Taksit">💳 {tx.taksitNo}/{tx.taksitToplam}</span>
                                      {/if}
                                      <span class="tx-account-badge">{dimension === 'kisi' ? tx.hesap : tx.sahip}</span>
                                    </div>
                                    <div class="tx-desc" title={tx.aciklama}>{tx.aciklama}</div>
                                  </div>
                                  <div class="tx-item-right">
                                    <span class="tx-amount num">{fmtCurrency(tx.tutar, tx.paraBirimi)}</span>
                                  </div>
                                </div>
                              {/each}
                            </div>
                          {/if}
                        {/if}
                      </div>
                    </div>
                  </section>
                {:else if !isCurrentMonth}
                  <section class="breakdown-card empty-card">
                    <div class="breakdown-card-header">
                      <div class="breakdown-title-group">
                        <h4 class="chart-title">Kategori Dağılımı ({activeMonthLabel})</h4>
                        <button
                          type="button"
                          class="btn-reset-month"
                          onclick={() => (selectedMonth = null)}
                        >
                          ↺ Bu aya dön
                        </button>
                      </div>
                    </div>
                    <div class="detail-empty">
                      <p>{activeMonthLabel} döneminde harcama kaydı bulunamadı.</p>
                    </div>
                  </section>
                {/if}

                {#if gInst.some((b) => b.value > 0)}
                  <section class="instalment-card">
                    <h4 class="chart-title">Önümüzdeki 3 Ay Taksit Yükü (₺)</h4>
                    <BarChart bars={gInst} height={180} fmt={(v) => tryFmt(v, { whole: true })} />
                  </section>
                {/if}
              </div>
            {/if}
          </div>
        {/if}
      {/each}
    </div>
  {:else}
    <!-- Klasik / Tekil Sade Görünüm -->
    <!-- Bu Ay Özeti Kartı -->
    <section class="summary-card">
      <div class="card-header">
        <h2>Bu ay</h2>
        <span class="count-badge num">{summary.adet} kayıt</span>
      </div>
      <div class="summary-figures">
        <div class="figure-block">
          <span class="figure-label">Toplam Gider</span>
          <span class="figure-value num">{tryFmt(giderTry)}</span>
          {#if giderUsd > 0}
            <span class="figure-sub num">+ {usd(giderUsd)}</span>
          {/if}
          {#if giderEur > 0}
            <span class="figure-sub num">+ {fmtCurrency(giderEur, 'EUR')}</span>
          {/if}
        </div>
        {#if gelirTry > 0 || gelirUsd > 0 || gelirEur > 0}
          <div class="figure-block">
            <span class="figure-label">Toplam Gelir</span>
            <span class="figure-value num gain">{tryFmt(gelirTry)}</span>
            {#if gelirUsd > 0}
              <span class="figure-sub num gain">+ {usd(gelirUsd)}</span>
            {/if}
            {#if gelirEur > 0}
              <span class="figure-sub num gain">+ {fmtCurrency(gelirEur, 'EUR')}</span>
            {/if}
          </div>
        {/if}
      </div>
    </section>

    <!-- Aylık Seyir Grafikleri -->
    <div class="charts-row">
      {#if hasTry}
        <section class="chart-card" data-chart="aylik-seyir">
          <div class="chart-card-header">
            <h3 class="chart-title">Aylık Seyir (₺ TL)</h3>
            <span class="chart-hint">Kategori dağılımı için aya tıklayın</span>
          </div>
          <BarChart
            bars={tryMonthlyBars}
            selectedKey={activeMonth}
            onSelect={(b) => {
              if (b.key) {
                selectedMonth = b.key === selectedMonth ? null : b.key
              }
            }}
            fmt={(v) => tryFmt(v, { whole: true })}
          />
        </section>
      {/if}
      {#if hasUsd}
        <section class="chart-card" data-chart="aylik-seyir">
          <div class="chart-card-header">
            <h3 class="chart-title">Aylık Seyir ($ USD)</h3>
            <span class="chart-hint">Kategori dağılımı için aya tıklayın</span>
          </div>
          <BarChart
            bars={usdMonthlyBars}
            selectedKey={activeMonth}
            onSelect={(b) => {
              if (b.key) {
                selectedMonth = b.key === selectedMonth ? null : b.key
              }
            }}
            fmt={(v) => usd(v, { whole: true })}
          />
        </section>
      {/if}
      {#if hasEur}
        <section class="chart-card" data-chart="aylik-seyir">
          <div class="chart-card-header">
            <h3 class="chart-title">Aylık Seyir (€ EUR)</h3>
            <span class="chart-hint">Kategori dağılımı için aya tıklayın</span>
          </div>
          <BarChart
            bars={eurMonthlyBars}
            selectedKey={activeMonth}
            onSelect={(b) => {
              if (b.key) {
                selectedMonth = b.key === selectedMonth ? null : b.key
              }
            }}
            fmt={(v) => fmtCurrency(v, 'EUR', { whole: true })}
          />
        </section>
      {/if}
    </div>

    <!-- Kategori Dağılımı ve Taksit Yükü -->
    <div class="detail-row">
      {#if donutSlices.length > 0}
        <section class="breakdown-card">
          <div class="breakdown-card-header">
            <div class="breakdown-title-group">
              <h3 class="chart-title">
                Kategori Dağılımı ({isCurrentMonth ? 'Bu Ay · ' : ''}{activeMonthLabel})
              </h3>
              {#if !isCurrentMonth}
                <button
                  type="button"
                  class="btn-reset-month"
                  onclick={() => (selectedMonth = null)}
                  title="Bu aya dön"
                >
                  ↺ Bu aya dön ({monthShort(currentMonthKey + '-01')})
                </button>
              {/if}
            </div>
            <span class="breakdown-hint">Harcamaları görmek için kategoriye tıklayın</span>
          </div>
          <div class="breakdown-split">
            <div class="breakdown-left">
              <div class="donut-wrap">
                <Donut
                  slices={donutSlices}
                  total={activeMonthGiderTry}
                  totalLabel={isCurrentMonth ? 'Bu ay' : monthShort(activeMonth + '-01')}
                  selectedLabel={activeCatLabel}
                  onSelect={(slice) => {
                    const cat = catBreakdown.find((c) => catName(c.kod) === slice.label)
                    if (cat) selectedCatKod = cat.kod
                  }}
                  fmt={(v) => tryFmt(v, { whole: true })}
                />
              </div>
              <div class="cat-chips">
                {#each catBreakdown as c}
                  {@const isSelected = c.kod === activeCatKod}
                  {@const pct = activeMonthGiderTry > 0 ? Math.round((c.toplam / activeMonthGiderTry) * 100) : 0}
                  <button
                    type="button"
                    class="cat-chip"
                    class:active={isSelected}
                    onclick={() => (selectedCatKod = c.kod)}
                  >
                    <span class="chip-name">{catName(c.kod)}</span>
                    <span class="chip-amount num">{tryFmt(c.toplam)}</span>
                    <span class="chip-pct num">%{pct}</span>
                  </button>
                {/each}
              </div>
            </div>
            <div class="breakdown-right">
              {#if activeCatKod}
                <div class="detail-header">
                  <div class="detail-title-row">
                    <h4 class="detail-cat-title">{activeCatLabel}</h4>
                    <span class="detail-count num">{activeCatTransactions.length} işlem</span>
                  </div>
                  <div class="detail-total-row">
                    <span class="detail-total-label">Toplam:</span>
                    <span class="detail-total-val num">{fmtCurrency(activeCatTotal, 'TRY')}</span>
                  </div>
                </div>
                {#if activeCatTransactions.length === 0}
                  <div class="detail-empty">Bu kategoride işlem bulunmuyor.</div>
                {:else}
                  <div class="detail-tx-list">
                    {#each activeCatTransactions as tx (tx.id)}
                      <div class="detail-tx-item">
                        <div class="tx-item-left">
                          <div class="tx-date-row">
                            <span class="tx-date num">{tx.tarih}</span>
                            {#if tx.taksitPlaniId && tx.taksitNo != null && tx.taksitToplam != null}
                              <span class="tx-instalment-badge num" title="Taksit">💳 {tx.taksitNo}/{tx.taksitToplam}</span>
                            {/if}
                            <span class="tx-account-badge">{tx.hesap}</span>
                          </div>
                          <div class="tx-desc" title={tx.aciklama}>{tx.aciklama}</div>
                        </div>
                        <div class="tx-item-right">
                          <span class="tx-amount num">{fmtCurrency(tx.tutar, tx.paraBirimi)}</span>
                        </div>
                      </div>
                    {/each}
                  </div>
                {/if}
              {:else}
                <div class="detail-empty">Kategori seçilmedi.</div>
              {/if}
            </div>
          </div>
        </section>
      {:else if !isCurrentMonth}
        <section class="breakdown-card empty-card">
          <div class="breakdown-card-header">
            <div class="breakdown-title-group">
              <h3 class="chart-title">Kategori Dağılımı ({activeMonthLabel})</h3>
              <button
                type="button"
                class="btn-reset-month"
                onclick={() => (selectedMonth = null)}
              >
                ↺ Bu aya dön ({monthShort(currentMonthKey + '-01')})
              </button>
            </div>
          </div>
          <div class="detail-empty">
            <p>{activeMonthLabel} döneminde harcama kaydı bulunamadı.</p>
          </div>
        </section>
      {/if}

      {#if hasInstalments}
        <section class="instalment-card">
          <h3 class="chart-title">Önümüzdeki 3 Ay Taksit Yükü (₺)</h3>
          <BarChart bars={instBars} height={180} fmt={(v) => tryFmt(v, { whole: true })} />
        </section>
      {/if}
    </div>
  {/if}
</div>

<style>
  .empty-banner {
    padding: var(--space-05) 0;
  }
  .ozet-container {
    padding: var(--space-05) var(--space-05);
    display: flex;
    flex-direction: column;
    gap: var(--space-05);
    max-width: 1000px;
    margin: 0 auto;
  }
  .dimension-selector-row {
    display: flex;
    align-items: center;
    gap: var(--space-03);
    justify-content: flex-end;
  }
  .selector-label {
    font-size: var(--font-12);
    color: var(--ink-soft);
  }
  .seg {
    display: inline-flex;
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    overflow: hidden;
  }
  .seg button {
    appearance: none;
    border: 0;
    background: var(--surface);
    color: var(--ink-soft);
    font: inherit;
    font-size: var(--font-12);
    padding: var(--space-02) var(--space-04);
    cursor: pointer;
  }
  .seg button + button {
    border-left: 1px solid var(--hairline);
  }
  .seg button.on {
    background: var(--surface-2);
    color: var(--ink);
    font-weight: 600;
  }
  .dimension-groups {
    display: flex;
    flex-direction: column;
    gap: var(--space-06);
  }
  .dimension-group-card {
    background: var(--surface);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-md);
    padding: var(--space-05);
    display: flex;
    flex-direction: column;
    gap: var(--space-05);
  }
  .group-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    border-bottom: 1px solid var(--hairline);
    padding-bottom: var(--space-03);
  }
  .group-title {
    margin: 0;
    font-size: var(--font-18);
    font-weight: 600;
    color: var(--ink);
  }
  .summary-card {
    background: var(--surface);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-md);
    padding: var(--space-05) var(--space-05);
  }
  .card-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: var(--space-04);
  }
  .card-header h2 {
    font-size: var(--font-18);
    margin: 0;
    font-weight: 600;
  }
  .count-badge {
    font-size: var(--font-12);
    color: var(--ink-soft);
    background: var(--surface-2);
    padding: var(--space-02) var(--space-03);
    border-radius: var(--radius-md);
  }
  .summary-figures {
    display: flex;
    gap: var(--space-07);
    flex-wrap: wrap;
  }
  .figure-block {
    display: flex;
    flex-direction: column;
    gap: var(--space-02);
  }
  .figure-label {
    font-size: var(--font-12);
    color: var(--ink-soft);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .figure-value {
    font-size: var(--font-24);
    font-weight: 700;
  }
  .figure-sub {
    font-size: var(--font-14);
    color: var(--ink-soft);
  }
  .gain {
    color: var(--gain);
  }
  .charts-row,
  .detail-row {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
    gap: var(--space-05);
  }
  .chart-card,
  .breakdown-card,
  .instalment-card {
    background: var(--surface);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-md);
    padding: var(--space-05);
    display: flex;
    flex-direction: column;
  }
  .chart-card-header {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    margin-bottom: var(--space-03);
    gap: var(--space-03);
    flex-wrap: wrap;
  }
  .chart-card-header .chart-title {
    margin: 0;
  }
  .chart-hint {
    font-size: var(--font-12);
    color: var(--ink-soft);
    font-style: italic;
  }
  .breakdown-card {
    grid-column: 1 / -1;
    gap: var(--space-05);
  }
  .breakdown-card-header {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    flex-wrap: wrap;
    gap: var(--space-03);
    border-bottom: 1px solid var(--hairline);
    padding-bottom: var(--space-03);
  }
  .breakdown-card-header .chart-title {
    margin: 0;
  }
  .breakdown-title-group {
    display: flex;
    align-items: center;
    gap: var(--space-04);
    flex-wrap: wrap;
  }
  .btn-reset-month {
    background: var(--surface-2);
    border: 1px solid var(--accent-defter, #c9a86a);
    color: var(--accent-defter, #c9a86a);
    font-size: var(--font-12);
    padding: var(--space-01) var(--space-03);
    border-radius: var(--radius-md);
    cursor: pointer;
    font-weight: 500;
    transition: all 0.15s ease;
  }
  .btn-reset-month:hover {
    background: rgba(201, 168, 106, 0.2);
  }
  .empty-card {
    min-height: 120px;
  }
  .breakdown-hint {
    font-size: var(--font-12);
    color: var(--ink-soft);
    font-style: italic;
  }
  .breakdown-split {
    display: flex;
    gap: var(--space-06);
    align-items: flex-start;
  }
  @media (max-width: 671px) {
    .breakdown-split {
      flex-direction: column;
    }
  }
  .breakdown-left {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-04);
    flex: 0 0 320px;
    max-width: 100%;
  }
  .cat-chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-03);
    justify-content: center;
    width: 100%;
  }
  .cat-chip {
    background: var(--surface-2);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    padding: var(--space-02) var(--space-03);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: var(--space-02);
    font-size: var(--font-12);
    color: var(--ink-soft);
    transition: all 0.15s ease;
  }
  .cat-chip:hover {
    border-color: var(--accent-defter, #c9a86a);
    color: var(--ink);
  }
  .cat-chip.active {
    background: rgba(201, 168, 106, 0.18);
    border-color: var(--accent-defter, #c9a86a);
    color: var(--ink);
    font-weight: 600;
  }
  .chip-amount {
    font-size: var(--font-12);
    font-weight: 600;
    color: var(--ink);
  }
  .chip-pct {
    font-size: var(--font-12);
    color: var(--ink-soft);
  }
  .breakdown-right {
    flex: 1;
    min-width: 0;
    background: var(--surface-2);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    padding: var(--space-04) var(--space-05);
    display: flex;
    flex-direction: column;
    gap: var(--space-04);
  }
  .dimension-group-card .breakdown-right {
    background: var(--surface);
  }
  .detail-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    border-bottom: 1px solid var(--hairline);
    padding-bottom: var(--space-03);
    gap: var(--space-03);
    flex-wrap: wrap;
  }
  .detail-title-row {
    display: flex;
    align-items: center;
    gap: var(--space-03);
  }
  .detail-cat-title {
    margin: 0;
    font-size: var(--font-16);
    font-weight: 600;
    color: var(--ink);
  }
  .detail-count {
    font-size: var(--font-12);
    background: var(--surface);
    color: var(--ink-soft);
    padding: var(--space-01) var(--space-03);
    border-radius: var(--radius-md);
    border: 1px solid var(--hairline);
  }
  .dimension-group-card .detail-count {
    background: var(--surface-2);
  }
  .detail-total-row {
    display: flex;
    align-items: center;
    gap: var(--space-03);
  }
  .detail-total-label {
    font-size: var(--font-12);
    color: var(--ink-soft);
  }
  .detail-total-val {
    font-size: var(--font-16);
    font-weight: 700;
    color: var(--ink);
  }
  .detail-tx-list {
    display: flex;
    flex-direction: column;
    gap: var(--space-03);
    max-height: 360px;
    overflow-y: auto;
    padding-right: var(--space-02);
  }
  .detail-tx-item {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: var(--space-03) var(--space-04);
    background: var(--surface);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    gap: var(--space-04);
  }
  .dimension-group-card .detail-tx-item {
    background: var(--surface-2);
  }
  .tx-item-left {
    display: flex;
    flex-direction: column;
    gap: var(--space-01);
    min-width: 0;
    overflow: hidden;
  }
  .tx-date-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-03);
    font-size: var(--font-12);
    color: var(--ink-soft);
  }
  .tx-desc {
    font-size: var(--font-14);
    font-weight: 500;
    color: var(--ink);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .tx-instalment-badge {
    font-size: var(--font-12);
    color: var(--gold, #c9a86a);
    background: rgba(201, 168, 106, 0.15);
    padding: var(--space-01) var(--space-02);
    border-radius: var(--radius-sm);
    border: 1px solid rgba(201, 168, 106, 0.3);
  }
  .tx-account-badge {
    font-size: var(--font-12);
    color: var(--ink-soft);
    background: var(--surface-2);
    padding: var(--space-01) var(--space-02);
    border-radius: var(--radius-sm);
    border: 1px solid var(--hairline);
  }
  .dimension-group-card .tx-account-badge {
    background: var(--surface);
  }
  .tx-item-right {
    flex-shrink: 0;
  }
  .tx-amount {
    font-size: var(--font-14);
    font-weight: 600;
    color: var(--ink);
  }
  .detail-empty {
    padding: var(--space-07) var(--space-05);
    text-align: center;
    font-size: var(--font-14);
    color: var(--ink-soft);
    font-style: italic;
  }
  .dimension-group-card .chart-card,
  .dimension-group-card .breakdown-card,
  .dimension-group-card .instalment-card {
    background: var(--surface-2);
  }
  .chart-title {
    font-size: var(--font-14);
    font-weight: 600;
    margin: 0 0 var(--space-04) 0;
    color: var(--ink-soft);
  }
  .donut-wrap {
    display: flex;
    justify-content: center;
    align-items: center;
    min-height: 180px;
  }
  .num {
    font-family: var(--font-num);
    font-variant-numeric: tabular-nums;
  }

  .card-debt-alerts {
    background: var(--surface);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-md);
    padding: var(--space-04) var(--space-05);
    display: flex;
    flex-direction: column;
    gap: var(--space-03);
  }
  .alerts-title {
    font-size: var(--font-12);
    font-weight: 600;
    color: var(--ink-soft);
  }
  .debt-pills {
    display: flex;
    flex-direction: column;
    gap: var(--space-03);
  }
  .debt-pill {
    display: flex;
    justify-content: space-between;
    align-items: center;
    background: var(--surface-2);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    padding: var(--space-03) var(--space-04);
    gap: var(--space-03);
  }
  .debt-pill.due {
    border-color: rgba(220, 53, 69, 0.4);
    background: rgba(220, 53, 69, 0.05);
  }
  .pill-info {
    display: flex;
    align-items: center;
    gap: var(--space-03);
    flex-wrap: wrap;
    font-size: var(--font-14);
  }
  .pill-type {
    font-size: var(--font-12);
    color: var(--ink-soft);
  }
  .pill-amount {
    font-size: var(--font-14);
    font-weight: 600;
  }
  .pill-card-link {
    color: var(--ink);
    text-decoration: none;
    border-radius: var(--radius-sm);
  }
  .pill-card-link:hover {
    color: var(--accent-defter);
    text-decoration: underline;
  }
  .pill-card-link:focus-visible,
  .btn-pill-copy:focus-visible {
    outline: 2px solid var(--accent-defter);
    outline-offset: 2px;
  }
  .pill-right {
    display: flex;
    align-items: center;
    gap: var(--space-03);
    flex-shrink: 0;
  }
  .btn-pill-copy {
    min-inline-size: 24px;
    min-block-size: 24px;
    padding: var(--space-02) var(--space-03);
    font-size: var(--font-12);
    font-weight: 500;
    background: var(--surface);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    color: var(--ink);
    cursor: pointer;
    transition: border-color 0.15s ease, color 0.15s ease, background 0.15s ease;
  }
  .btn-pill-copy:hover {
    border-color: var(--accent-defter);
  }
  .btn-pill-copy[data-copied] {
    border-color: var(--gain);
    color: var(--gain);
  }
  .btn-pill-copy[data-failed] {
    border-color: var(--loss);
    color: var(--loss);
  }
  .sr-only {
    position: absolute;
    clip-path: inset(50%);
    overflow: hidden;
    width: 1px;
    height: 1px;
    margin: -1px;
    padding: 0;
    border: 0;
    white-space: nowrap;
  }
  @media (prefers-reduced-motion: reduce) {
    .btn-pill-copy {
      transition: none;
    }
  }

  /* =========================================================================
     V2 KOMUTA MERKEZİ (OBSİDYEN & KEHRİBAR) STİLLERİ
     ========================================================================= */
  .v2-ozet-top-deck {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-05);
    margin-bottom: var(--space-03);
  }
  @media (max-width: 671px) {
    .v2-ozet-top-deck {
      grid-template-columns: 1fr;
    }
  }
  .v2-month-navigator {
    background: var(--surface, #12141a);
    border: 1px solid rgba(245, 158, 11, 0.25);
    border-radius: var(--radius-lg);
    padding: var(--space-05);
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.28);
    display: flex;
    flex-direction: column;
    gap: var(--space-05);
  }
  .v2-nav-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--space-04);
    flex-wrap: wrap;
  }
  .v2-nav-title-group {
    display: flex;
    flex-direction: column;
    gap: var(--space-02);
  }
  .v2-section-badge {
    font-size: var(--font-12);
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--gold, #f59e0b);
  }
  .v2-nav-title {
    margin: 0;
    font-size: var(--font-20);
    font-weight: 800;
    color: var(--ink);
  }
  .v2-btn-reset-now {
    appearance: none;
    background: rgba(245, 158, 11, 0.15);
    border: 1px solid var(--gold, #f59e0b);
    color: var(--gold, #f59e0b);
    padding: var(--space-02) var(--space-04);
    border-radius: var(--radius-md);
    font-size: var(--font-14);
    font-weight: 700;
    cursor: pointer;
    transition: all 0.18s ease;
  }
  .v2-btn-reset-now:hover {
    background: var(--gold, #f59e0b);
    color: #0b0d11;
  }
  .v2-month-pills-strip {
    display: flex;
    align-items: center;
    gap: var(--space-03);
    flex-wrap: wrap;
  }
  .v2-month-pill {
    appearance: none;
    background: var(--surface-2, #181b22);
    border: 1px solid var(--hairline, rgba(255, 255, 255, 0.08));
    color: var(--ink-soft);
    padding: var(--space-03) var(--space-04);
    border-radius: var(--radius-full);
    font-size: var(--font-14);
    font-weight: 600;
    cursor: pointer;
    transition: all 0.18s ease;
  }
  .v2-month-pill:hover {
    color: var(--ink);
    border-color: rgba(245, 158, 11, 0.4);
    background: rgba(245, 158, 11, 0.08);
  }
  .v2-month-pill.active {
    background: var(--gold, #f59e0b);
    color: #0b0d11;
    border-color: var(--gold, #f59e0b);
    font-weight: 700;
    box-shadow: 0 0 12px rgba(245, 158, 11, 0.4);
  }

  .v2-savings-card {
    background: var(--surface, #12141a);
    border: 1px solid var(--hairline, rgba(255, 255, 255, 0.08));
    border-radius: var(--radius-lg);
    padding: var(--space-05);
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.28);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: var(--space-04);
  }
  .v2-savings-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--space-03);
    flex-wrap: wrap;
  }
  .v2-savings-title {
    font-size: var(--font-16);
    font-weight: 700;
    color: var(--ink);
  }
  .v2-savings-badge {
    font-size: var(--font-14);
    font-weight: 700;
    padding: var(--space-02) var(--space-04);
    border-radius: var(--radius-md);
    font-family: var(--font-num);
    background: rgba(255, 255, 255, 0.05);
  }
  .v2-savings-badge.gain {
    background: rgba(16, 185, 129, 0.15);
    color: var(--gain, #10b981);
    border: 1px solid rgba(16, 185, 129, 0.3);
  }
  .v2-savings-badge.loss {
    background: rgba(239, 68, 68, 0.15);
    color: var(--loss, #ef4444);
    border: 1px solid rgba(239, 68, 68, 0.3);
  }

  .v2-cashflow-grid {
    display: grid;
    grid-template-columns: 1fr 1fr 1fr;
    gap: var(--space-03);
    padding: var(--space-03) 0;
  }
  .v2-cf-item {
    display: flex;
    flex-direction: column;
    gap: var(--space-02);
  }
  .v2-cf-label {
    font-size: var(--font-12);
    text-transform: uppercase;
    color: var(--ink-soft);
    font-weight: 600;
    letter-spacing: 0.04em;
  }
  .v2-cf-val {
    font-size: var(--font-18);
    font-weight: 700;
  }
  .v2-savings-bar-container {
    display: flex;
    flex-direction: column;
    gap: var(--space-02);
  }
  .v2-savings-bar-track {
    width: 100%;
    height: 8px;
    background: rgba(255, 255, 255, 0.08);
    border-radius: var(--radius-full);
    overflow: hidden;
  }
  .v2-savings-bar-fill {
    height: 100%;
    transition: width 0.35s ease;
    border-radius: var(--radius-full);
  }
  .v2-savings-bar-fill.gain {
    background: linear-gradient(90deg, #10b981, #f59e0b);
  }
  .v2-savings-bar-fill.loss {
    background: linear-gradient(90deg, #ef4444, #dc2626);
  }
  .v2-savings-bar-hint {
    font-size: var(--font-12);
    color: var(--ink-soft);
    font-style: italic;
  }

  /* .ozet-container.v2-mode specific overrides */
  .ozet-container.v2-mode {
    max-width: 1100px;
    gap: var(--space-06);
    padding: var(--space-06);
  }
  .ozet-container.v2-mode .summary-card,
  .ozet-container.v2-mode .chart-card,
  .ozet-container.v2-mode .breakdown-card,
  .ozet-container.v2-mode .dimension-group-card,
  .ozet-container.v2-mode .instalment-card {
    border-radius: var(--radius-lg);
    padding: var(--space-06);
    background: var(--surface);
    border: 1px solid rgba(255, 255, 255, 0.08);
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.25);
    transition: box-shadow 0.2s ease, border-color 0.2s ease;
  }
  .ozet-container.v2-mode .summary-card:hover,
  .ozet-container.v2-mode .chart-card:hover,
  .ozet-container.v2-mode .breakdown-card:hover,
  .ozet-container.v2-mode .dimension-group-card:hover,
  .ozet-container.v2-mode .instalment-card:hover {
    border-color: rgba(245, 158, 11, 0.3);
    box-shadow: 0 10px 32px rgba(0, 0, 0, 0.36);
  }
  .ozet-container.v2-mode .chart-title {
    font-size: var(--font-20);
    font-weight: 800;
  }
  .ozet-container.v2-mode .card-header h2 {
    font-size: var(--font-24);
    font-weight: 800;
  }
  .ozet-container.v2-mode .figure-label {
    font-size: var(--font-14);
  }
  .ozet-container.v2-mode .figure-value {
    font-size: var(--font-24);
    font-weight: 800;
  }
  .ozet-container.v2-mode .cat-chip {
    padding: var(--space-04) var(--space-05);
    border-radius: var(--radius-md);
    font-size: var(--font-16);
  }
  .ozet-container.v2-mode .chip-name {
    font-size: var(--font-16);
    font-weight: 600;
  }
  .ozet-container.v2-mode .chip-amount {
    font-size: var(--font-16);
    font-weight: 700;
  }
  .ozet-container.v2-mode .chip-pct {
    font-size: var(--font-14);
  }
  .ozet-container.v2-mode .detail-cat-title {
    font-size: var(--font-20);
    font-weight: 800;
  }
  .ozet-container.v2-mode .detail-total-val {
    font-size: var(--font-20);
    font-weight: 800;
  }
  .ozet-container.v2-mode .detail-tx-item {
    padding: var(--space-04) var(--space-05);
    border-radius: var(--radius-md);
    font-size: var(--font-16);
  }
  .ozet-container.v2-mode .tx-desc {
    font-size: var(--font-16);
    font-weight: 600;
  }
  .ozet-container.v2-mode .tx-amount {
    font-size: var(--font-18);
    font-weight: 700;
  }
  .ozet-container.v2-mode .tx-date {
    font-size: var(--font-14);
  }
  @media (max-width: 671px) {
    .breakdown-split {
      align-items: stretch;
    }
    .breakdown-left {
      flex: none;
    }
  }
  .tx-item-left > *,
  .tx-date-row > * {
    min-width: 0;
    max-width: 100%;
    overflow-wrap: anywhere;
  }
  @media (max-width: 1055px) {
    .v2-ozet-top-deck {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
