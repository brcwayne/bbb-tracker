<script lang="ts">
  import type { Writable } from 'svelte/store'
  import type { Dataset, Broker } from '../lib/data/types'
  import type { AppState, DerivedBundle } from '../lib/data/store'
  import type { DataSource } from '../lib/data/source'
  import { holdingsByBroker, type HoldingGroup } from '../lib/data/breakdowns'
  import {
    cashSplitByHesap,
    type BrokerCashSplit,
    formatBrokerCash,
    formatBrokerCashTable,
  } from '../lib/data/cashBalances'
  import { prices } from '../lib/prices.svelte'
  import { money, settings, levhaModu } from '../lib/settings.svelte'
  import { pct, lot, tryFmt, usd, DASH } from '../lib/format'
  import SectionHeader from '../lib/ui/SectionHeader.svelte'
  import DataTable from '../lib/ui/DataTable.svelte'
  import EmptyState from '../lib/ui/EmptyState.svelte'
  import KurumNakitDuzelt from './KurumNakitDuzelt.svelte'
  import Kapak from '../lib/v3/Kapak.svelte'
  import Plaka from '../lib/v3/Plaka.svelte'

  let {
    dataset,
    view,
    source,
    store,
  }: { dataset?: Dataset; view?: DerivedBundle; source?: DataSource; store?: Writable<AppState> } = $props()

  function findBrokerKod(ad: string, brokers: Broker[]): string {
    return brokers.find((b) => b.ad === ad)?.kod ?? ad
  }

  function formatBrokerCashTableHtml(split: BrokerCashSplit | undefined): string {
    if (!split) return `<span class="cash-zero">${settings.currency === 'TRY' ? tryFmt(0) : usd(0)}</span>`
    const hasTl = Math.abs(split.tl) >= 0.005
    const hasUsd = Math.abs(split.usd) >= 0.005

    if (hasTl && hasUsd) {
      return `<span class="cash-tl">${tryFmt(split.tl)}</span><span class="cash-sep"> · </span><span class="cash-usd">${usd(split.usd)}</span>`
    }
    if (hasTl) return `<span class="cash-tl">${tryFmt(split.tl)}</span>`
    if (hasUsd) return `<span class="cash-usd">${usd(split.usd)}</span>`
    return `<span class="cash-zero">${settings.currency === 'TRY' ? tryFmt(0) : usd(0)}</span>`
  }

  let duzeltHesap = $state<string | null>(null)
  let selectedBroker = $state<string>('ALL')
  let brokerSearch = $state('')
  const isDrive = $derived(Boolean(source?.save))
  const isV2 = $derived(Boolean(settings.uiMode !== 'classic'))

  const splits = $derived(
    dataset ? cashSplitByHesap(dataset, settings.rate) : {},
  )

  const totalNakitUsd = $derived(
    Object.values(splits).reduce((sum, s) => sum + s.totalUsd, 0),
  )

  const groups = $derived.by<HoldingGroup[]>(() => {
    if (!dataset || !view) return []
    void prices.status
    return holdingsByBroker(
      view.positions.open,
      dataset.transactions,
      dataset.instruments,
      dataset.brokers,
      dataset.assetTransfers,
      {
        bySymbol: prices.bySymbol,
        usdPerGram: prices.usdPerGram,
        usdPerSilverGram: prices.usdPerSilverGram,
      },
    )
  })

  const visibleGroups = $derived.by<HoldingGroup[]>(() => {
    if (!isV2) return groups
    let res = groups
    if (selectedBroker !== 'ALL') {
      res = res.filter((g) => {
        const kod = g.kod ?? findBrokerKod(g.key, dataset?.brokers ?? [])
        return kod === selectedBroker || g.key === selectedBroker
      })
    }
    if (brokerSearch.trim()) {
      const q = brokerSearch.trim().toLowerCase()
      res = res
        .map((g) => ({
          ...g,
          rows: g.rows.filter(
            (r) =>
              r.kod.toLowerCase().includes(q) ||
              (r.sinif && r.sinif.toLowerCase().includes(q)),
          ),
        }))
        .filter((g) => g.rows.length > 0 || selectedBroker !== 'ALL')
    }
    return res
  })

  const topluSplit = $derived(splits['TOPLU'])

  const summaryRows = $derived.by(() => {
    const base = groups.map((g) => {
      const kod = g.kod ?? findBrokerKod(g.key, dataset?.brokers ?? [])
      const split = splits[kod] ?? { tl: 0, usd: 0, totalUsd: 0 }
      return {
        kod,
        kurum: g.key,
        sahip: g.sahip ?? '',
        nakit: split.totalUsd,
        nakitSplit: split,
        maliyet: g.totalCostUsd,
        deger: g.totalValueUsd,
        kz: g.unrealUsd,
      }
    })
    if (
      topluSplit &&
      Math.abs(topluSplit.totalUsd) >= 0.005 &&
      !base.some((r) => r.kod === 'TOPLU')
    ) {
      base.push({
        kod: 'TOPLU',
        kurum: 'TOPLU (Göç Havuzu)',
        sahip: '—',
        nakit: topluSplit.totalUsd,
        nakitSplit: topluSplit,
        maliyet: 0,
        deger: 0,
        kz: null,
      })
    }
    return base
  })
  const summaryCols = [
    { key: 'kurum', label: 'Kurum', sortable: true },
    { key: 'sahip', label: 'Sahip' },
    {
      key: 'nakit',
      label: 'Nakit',
      align: 'right' as const,
      sortable: true,
      html: true,
      fmt: (_: number, r: any) => formatBrokerCashTableHtml(r.nakitSplit),
    },
    { key: 'maliyet', label: 'Maliyet', align: 'right' as const, sortable: true, fmt: (v: number) => money(v) },
    { key: 'deger', label: 'Değer', align: 'right' as const, fmt: (v: number | null) => (v == null ? DASH : money(v)) },
    { key: 'kz', label: 'K/Z', align: 'right' as const, tone: 'sign' as const, fmt: (v: number | null) => (v == null ? DASH : money(v, { sign: true })) },
  ]
  const cols = [
    { key: 'kod', label: 'Hisse', sortable: true },
    { key: 'sinif', label: 'Sınıf', sortable: true },
    { key: 'lot', label: 'Lot', align: 'right' as const, sortable: true, fmt: (v: number) => lot(v) },
    { key: 'ortMaliyetUsd', label: 'Ort. Maliyet', align: 'right' as const, sortable: true, fmt: (v: number) => money(v) },
    { key: 'toplamMaliyetUsd', label: 'Toplam Maliyet', align: 'right' as const, sortable: true, fmt: (v: number) => money(v) },
    { key: 'guncelFiyatUsd', label: 'Güncel Fiyat', align: 'right' as const, fmt: (v: number | null) => (v == null ? DASH : money(v)) },
    { key: 'degerUsd', label: 'Değer', align: 'right' as const, sortable: true, fmt: (v: number | null) => (v == null ? DASH : money(v)) },
    { key: 'kzUsd', label: 'Gerç.mmiş K/Z', align: 'right' as const, sortable: true, tone: 'sign' as const, fmt: (v: number | null) => (v == null ? DASH : money(v, { sign: true })) },
    { key: 'kzPct', label: '%', align: 'right' as const, sortable: true, tone: 'sign' as const, fmt: (v: number | null) => (v == null ? DASH : pct(v)) },
  ]
</script>

{#if dataset && view}
  <section class="kurumlar" class:v2-mode={settings.uiMode !== 'classic'}>
    <SectionHeader title="Kurumlar" />

    {#if levhaModu()}
      {@const liste = summaryRows.filter((r) => r.kod !== 'TOPLU')}
      <Kapak
        baslik="Kurumlarda duran"
        buyuk={money(liste.reduce((t, r) => t + (r.deger ?? r.maliyet), 0), { whole: true })}
        alt={`${liste.length} kurum, toplam nakit ${money(totalNakitUsd, { whole: true })}. Nakdin kurumlara dağılımı güvenilir değil.`}
      />
      <input
        type="search"
        class="v3-ara"
        placeholder="Hisse veya sınıf ara"
        aria-label="Hisse veya sınıf ara"
        bind:value={brokerSearch}
      />
      <Plaka
        etiket="Kurumların büyüklüğüne göre haritası"
        yukseklik={380}
        dilimler={liste.map((r) => {
          const n = r.nakitSplit
          const nakit = [
            Math.abs(n.tl) >= 0.005 ? tryFmt(n.tl) : '',
            Math.abs(n.usd) >= 0.005 ? usd(n.usd) : '',
          ].filter(Boolean)
          const ayniAd = liste.filter((x) => x.kurum === r.kurum).length > 1
          return {
            key: r.kod,
            ad: ayniAd ? `${r.kurum} ${r.sahip}` : r.kurum,
            deger: r.deger ?? r.maliyet,
            yazi: money(r.deger ?? r.maliyet, { whole: true }),
            alt: nakit.length ? `nakit ${nakit.join(' · ')}` : 'nakit yok',
          }
        })}
        secili={selectedBroker === 'ALL' ? null : selectedBroker}
        sec={(k) => (selectedBroker = selectedBroker === k ? 'ALL' : k)}
      />
    {:else if settings.uiMode !== 'classic'}
      <div class="v2-kurum-controls">
        <div class="v2-controls-header">
          <div class="v2-controls-title">
            <span class="v2-section-badge">⚡ OBSİDYEN & KEHRİBAR V2</span>
            <h3 class="v2-heading">Kurum Komuta & Pozisyon Filtresi</h3>
          </div>
          <div class="v2-search-box">
            <span class="v2-search-icon">🔍</span>
            <input
              type="search"
              class="v2-search-input"
              placeholder="Hisse veya sınıf ara..."
              bind:value={brokerSearch}
            />
            {#if brokerSearch}
              <button
                type="button"
                class="v2-clear-btn"
                onclick={() => (brokerSearch = '')}
                aria-label="Aramayı temizle"
              >✕</button>
            {/if}
          </div>
        </div>

        <!-- Quick Broker Pills -->
        <div class="v2-broker-pills">
          <button
            type="button"
            class="v2-broker-pill"
            class:active={selectedBroker === 'ALL'}
            onclick={() => (selectedBroker = 'ALL')}
          >
            <span class="pill-name">Tümü</span>
            <span class="pill-val num">{money(summaryRows.reduce((acc, r) => acc + (r.deger ?? r.maliyet), 0))}</span>
          </button>
          {#each groups as g}
            {@const kod = g.kod ?? findBrokerKod(g.key, dataset.brokers)}
            {@const val = g.totalValueUsd ?? g.totalCostUsd}
            <button
              type="button"
              class="v2-broker-pill"
              class:active={selectedBroker === kod || selectedBroker === g.key}
              onclick={() => (selectedBroker = (selectedBroker === kod || selectedBroker === g.key) ? 'ALL' : kod)}
            >
              <span class="pill-name">{g.key}</span>
              <span class="pill-val num">{money(val)}</span>
            </button>
          {/each}
        </div>
      </div>
    {/if}

    <!-- H7: Sayfa üstünde bir kez toplam nakit ve uyarı notu -->
    <div class="kurum-nakit-banner" data-testid="kurum-nakit-banner">
      <div class="banner-line">
        <span class="banner-title">Toplam Nakit: <strong>{money(totalNakitUsd)}</strong></span>
        <span class="banner-warn-tag">⚠ kurum bazlı dağılım güvenilir değil</span>
      </div>
      <p class="hint">
        göç kaynaklı: mevduatlar TOPLU altında toplu kaydedilmiş, alımlar kurum bazlı — kurum bazlı bakiye tek başına anlamlı değil
      </p>
    </div>

    {#snippet ozetTablo()}
      <DataTable columns={summaryCols} rows={summaryRows} initialSort={{ key: 'maliyet', dir: 'desc' }} />
    {/snippet}
    {#if levhaModu()}
      <details class="v3-ek">
        <summary>Tablo olarak</summary>
        {@render ozetTablo()}
      </details>
    {:else}
      {@render ozetTablo()}
    {/if}
    {#each visibleGroups as g}
      {@const kod = g.kod ?? findBrokerKod(g.key, dataset.brokers)}
      {@const split = splits[kod] ?? { tl: 0, usd: 0, totalUsd: 0 }}
      {@const isNegatif = split.totalUsd < -0.005}
      <div class="panel">
        <div class="panel-head">
          <div class="panel-title-area">
            <SectionHeader title={g.key} note={g.sahip} />
            <div class="broker-cash-box" title="Kurum Nakit Bakiyesi">
              <span class="cash-label">Nakit:</span>
              {#if Math.abs(split.tl) >= 0.005}
                <span class="cash-badge cash-tl" class:neg={split.tl < -0.005}>{tryFmt(split.tl)}</span>
              {/if}
              {#if Math.abs(split.tl) >= 0.005 && Math.abs(split.usd) >= 0.005}
                <span class="cash-sep">·</span>
              {/if}
              {#if Math.abs(split.usd) >= 0.005}
                <span class="cash-badge cash-usd" class:neg={split.usd < -0.005}>{usd(split.usd)}</span>
              {/if}
              {#if Math.abs(split.tl) < 0.005 && Math.abs(split.usd) < 0.005}
                <span class="cash-badge cash-zero">{settings.currency === 'TRY' ? tryFmt(0) : usd(0)}</span>
              {/if}
              {#if Math.abs(split.tl) >= 0.005 && Math.abs(split.usd) >= 0.005}
                <span class="cash-total">(Toplam: {settings.currency === 'TRY' ? tryFmt(split.tl + split.usd * settings.rate) : usd(split.usd + (settings.rate > 0 ? split.tl / settings.rate : 0))})</span>
              {/if}
            </div>
            {#if isNegatif}
              <button
                type="button"
                class="badge-neg-nakit"
                data-testid="badge-neg-nakit-{kod}"
                onclick={() => (duzeltHesap = kod)}
                title="Nakit düzeltmek için tıklayın"
              >
                ⚠ Negatif Bakiye
              </button>
            {/if}
          </div>
          <button
            type="button"
            class="btn-duzelt"
            disabled={!isDrive}
            title={isDrive ? undefined : 'Sadece Google Drive kaynağında düzenlenebilir'}
            onclick={() => (duzeltHesap = kod)}
          >
            ⚖ Nakit Düzelt
          </button>
        </div>
        {#if isNegatif}
          <p class="hint neg-nakit-hint" data-testid="neg-nakit-hint-{kod}">
            göç kaynaklı: mevduatlar TOPLU altında toplu kaydedilmiş, alımlar kurum bazlı — kurum bazlı bakiye tek başına anlamlı değil
          </p>
        {/if}
        {#if duzeltHesap === kod}
          <div class="form-modal">
            <KurumNakitDuzelt
              {source}
              {store}
              hesap={kod}
              hesapAdi={g.key}
              hesaplananTl={split.tl}
              hesaplananUsd={split.usd}
              onSaved={() => (duzeltHesap = null)}
              onCancel={() => (duzeltHesap = null)}
            />
          </div>
        {/if}
        {#if g.rows.length}
          <DataTable columns={cols} rows={g.rows} initialSort={{ key: 'toplamMaliyetUsd', dir: 'desc' }} />
        {:else}
          <p class="muted">Bu kurumda açık pozisyon yok.</p>
        {/if}
      </div>
    {/each}
    <p class="muted foot">Yeni kurum eklemek için "Ekle" sekmesini kullanın.</p>
  </section>
{:else}
  <EmptyState title="Kurumlar" detail="Veri bekleniyor." />
{/if}

<style>
  .kurumlar {
    padding: var(--space-05) var(--space-05) var(--space-07);
    max-width: min(1240px, 96vw);
    margin: 0 auto;
  }
  .kurum-nakit-banner {
    background: rgba(239, 68, 68, 0.06);
    border: 1px solid rgba(239, 68, 68, 0.25);
    border-radius: var(--radius-sm);
    padding: var(--space-04) var(--space-05);
    margin-bottom: var(--space-05);
    display: flex;
    flex-direction: column;
    gap: var(--space-02);
  }
  .banner-line {
    display: flex;
    align-items: center;
    gap: var(--space-04);
    flex-wrap: wrap;
  }
  .banner-title {
    font-size: var(--font-14);
    color: var(--ink);
  }
  .banner-warn-tag {
    font-size: var(--font-12);
    font-weight: 600;
    color: var(--loss);
    background: rgba(239, 68, 68, 0.1);
    padding: var(--space-02) var(--space-03);
    border-radius: var(--radius-sm);
  }
  .hint {
    font-size: var(--font-12);
    color: var(--ink-soft);
    margin: 0;
  }
  .badge-neg-nakit {
    appearance: none;
    border: 1px solid var(--loss);
    background: rgba(239, 68, 68, 0.12);
    color: var(--loss);
    font-weight: 600;
    font-size: var(--font-12);
    padding: var(--space-02) var(--space-03);
    border-radius: var(--radius-sm);
    cursor: pointer;
    transition: background 0.15s ease;
  }
  .badge-neg-nakit:hover {
    background: rgba(239, 68, 68, 0.22);
  }
  .neg-nakit-hint {
    margin: var(--space-03) 0 var(--space-02);
    font-size: var(--font-12);
  }
  .panel {
    background: var(--surface);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    padding: var(--space-02) var(--space-05) var(--space-05);
    margin-bottom: var(--space-05);
  }
  .panel-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-04);
    flex-wrap: wrap;
    padding: var(--space-02) 0 var(--space-03);
  }
  .panel-title-area {
    display: flex;
    align-items: center;
    gap: var(--space-05);
    flex-wrap: wrap;
  }
  .panel-title-area :global(.section-header) {
    margin: var(--space-03) 0;
  }
  .broker-cash-box {
    display: inline-flex;
    align-items: center;
    gap: var(--space-03);
    background: var(--surface-2);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    padding: var(--space-02) var(--space-04);
    font-size: var(--font-16);
    line-height: 1.25;
  }
  .cash-label {
    font-size: var(--font-12);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--ink-soft);
  }
  .cash-badge {
    font-family: var(--font-num);
    font-weight: 700;
    font-size: var(--font-16);
    letter-spacing: -0.01em;
  }
  .cash-tl,
  :global(.cash-tl) {
    color: var(--cash-tl);
  }
  .cash-usd,
  :global(.cash-usd) {
    color: var(--cash-usd);
  }
  .cash-zero,
  :global(.cash-zero) {
    color: var(--ink-soft);
    font-family: var(--font-num);
    font-weight: 600;
  }
  .cash-sep,
  :global(.cash-sep) {
    color: var(--hairline);
    font-weight: bold;
    margin: 0 var(--space-01);
  }
  :global(.dt-wrap table td[data-col="nakit"]) {
    font-size: var(--font-14);
  }
  :global(.dt-wrap table td[data-col="nakit"] .cash-tl),
  :global(.dt-wrap table td[data-col="nakit"] .cash-usd) {
    font-family: var(--font-num);
    font-weight: 600;
  }
  :global(.dt-wrap table td[data-col="nakit"] .cash-sep) {
    color: var(--ink-soft);
    opacity: 0.6;
    margin: 0 var(--space-02);
  }
  .cash-total {
    font-family: var(--font-num);
    font-size: var(--font-14);
    color: var(--ink-soft);
    margin-left: var(--space-02);
  }
  .btn-duzelt {
    appearance: none;
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--ink-soft);
    font: inherit;
    font-size: var(--font-12);
    padding: var(--space-02) var(--space-03);
    cursor: pointer;
    white-space: nowrap;
  }
  .btn-duzelt:hover:not(:disabled) {
    color: var(--ink);
    border-color: var(--gold);
  }
  .btn-duzelt:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .form-modal {
    margin: var(--space-03) 0 var(--space-04);
  }
  .muted {
    color: var(--ink-soft);
    font-size: max(var(--font-12), 0.85em);
    margin: var(--space-03) 0 0;
  }
  .foot {
    margin-top: var(--space-06);
  }

  /* =========================================================================
     V2 KOMUTA MERKEZİ (OBSİDYEN & KEHRİBAR) STİLLERİ
     ========================================================================= */
  .v2-kurum-controls {
    margin-bottom: var(--space-06);
    background: linear-gradient(180deg, rgba(245, 158, 11, 0.04) 0%, transparent 100%);
    border: 1px solid rgba(245, 158, 11, 0.2);
    border-radius: var(--radius-lg);
    padding: var(--space-05) var(--space-06);
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.3);
  }
  .v2-controls-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--space-05);
    margin-bottom: var(--space-05);
  }
  .v2-controls-title {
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
  .v2-heading {
    margin: 0;
    font-size: var(--font-20);
    font-weight: 800;
    color: var(--ink);
  }
  .v2-search-box {
    position: relative;
    display: flex;
    align-items: center;
    min-width: 260px;
  }
  .v2-search-icon {
    position: absolute;
    left: 0.75rem;
    font-size: var(--font-16);
    pointer-events: none;
    opacity: 0.6;
  }
  .v2-search-input {
    width: 100%;
    padding: var(--space-03) var(--space-07) var(--space-03) var(--space-07);
    background: var(--surface-2, #181b22);
    border: 1px solid var(--hairline, rgba(255, 255, 255, 0.08));
    border-radius: var(--radius-md);
    color: var(--ink);
    font-size: var(--font-16);
    outline: none;
    transition: all 0.18s ease;
  }
  .v2-search-input:focus {
    border-color: var(--gold, #f59e0b);
    box-shadow: 0 0 12px rgba(245, 158, 11, 0.3);
    background: var(--surface);
  }
  .v2-clear-btn {
    position: absolute;
    right: 0.6rem;
    background: none;
    border: none;
    color: var(--ink-soft);
    cursor: pointer;
    font-size: var(--font-14);
    padding: var(--space-02) var(--space-03);
  }
  .v2-clear-btn:hover {
    color: var(--ink);
  }

  .v2-broker-pills {
    display: flex;
    align-items: center;
    gap: var(--space-03);
    flex-wrap: wrap;
  }
  .v2-broker-pill {
    appearance: none;
    display: inline-flex;
    align-items: center;
    gap: var(--space-03);
    background: var(--surface, #12141a);
    border: 1px solid var(--hairline, rgba(255, 255, 255, 0.08));
    color: var(--ink);
    padding: var(--space-03) var(--space-05);
    border-radius: var(--radius-full);
    font-size: var(--font-14);
    font-weight: 600;
    cursor: pointer;
    transition: all 0.18s ease;
  }
  .v2-broker-pill:hover {
    border-color: rgba(245, 158, 11, 0.4);
    background: rgba(245, 158, 11, 0.08);
  }
  .v2-broker-pill.active {
    background: var(--gold, #f59e0b);
    color: #0b0d11;
    border-color: var(--gold, #f59e0b);
    box-shadow: 0 0 14px rgba(245, 158, 11, 0.4);
    font-weight: 700;
  }
  .v2-broker-pill.active .pill-val {
    color: #0b0d11;
    opacity: 0.9;
  }
  .pill-val {
    font-size: var(--font-14);
    color: var(--gold, #f59e0b);
    font-weight: 700;
  }

  /* .kurumlar.v2-mode specific overrides */
  .kurumlar.v2-mode .panel {
    border-radius: var(--radius-lg);
    padding: var(--space-05) var(--space-06) var(--space-06);
    background: var(--surface);
    border: 1px solid rgba(255, 255, 255, 0.08);
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.28);
    margin-bottom: var(--space-06);
    transition: box-shadow 0.2s ease, border-color 0.2s ease;
  }
  .kurumlar.v2-mode .panel:hover {
    border-color: rgba(245, 158, 11, 0.3);
    box-shadow: 0 10px 32px rgba(0, 0, 0, 0.38);
  }
  .kurumlar.v2-mode .broker-cash-box {
    border-radius: var(--radius-md);
    padding: var(--space-03) var(--space-05);
    background: var(--surface-2);
    border: 1px solid rgba(245, 158, 11, 0.25);
    font-size: var(--font-16);
    box-shadow: 0 3px 12px rgba(0, 0, 0, 0.25);
  }
  .kurumlar.v2-mode .cash-label {
    font-size: var(--font-14);
    font-weight: 700;
    color: var(--gold, #f59e0b);
  }
  .kurumlar.v2-mode .cash-badge {
    font-size: var(--font-18);
  }
  .kurumlar.v2-mode .cash-total {
    font-size: var(--font-16);
  }
  .kurumlar.v2-mode .kurum-nakit-banner {
    border-radius: var(--radius-lg);
    padding: var(--space-05) var(--space-06);
    border: 1px solid rgba(239, 68, 68, 0.35);
    background: rgba(239, 68, 68, 0.08);
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.25);
  }
  .kurumlar.v2-mode .banner-title {
    font-size: var(--font-18);
    font-weight: 700;
  }
  .kurumlar.v2-mode .banner-title strong {
    font-size: var(--font-20);
    color: var(--gold, #f59e0b);
  }
  .kurumlar.v2-mode .banner-warn-tag {
    font-size: var(--font-14);
    padding: var(--space-02) var(--space-04);
    border-radius: var(--radius-sm);
  }
  .kurumlar.v2-mode .btn-duzelt {
    font-size: var(--font-14);
    padding: var(--space-03) var(--space-04);
    border-radius: var(--radius-md);
    border-color: rgba(245, 158, 11, 0.3);
    background: rgba(245, 158, 11, 0.08);
    color: var(--ink);
    font-weight: 600;
  }
  .kurumlar.v2-mode .badge-neg-nakit {
    font-size: var(--font-14);
    padding: var(--space-02) var(--space-04);
    border-radius: var(--radius-md);
  }
  .kurumlar.v2-mode .hint,
  .kurumlar.v2-mode .muted,
  .kurumlar.v2-mode .foot {
    font-size: var(--font-16);
  }
  @media (max-width: 671px) {
    .panel-title-area,
    .broker-cash-box {
      min-width: 0;
      max-width: 100%;
      flex-wrap: wrap;
    }
  }
</style>
