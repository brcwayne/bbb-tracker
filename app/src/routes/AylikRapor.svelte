<script lang="ts">
  import type { Dataset, Snapshot } from '../lib/data/types'
  import type { DerivedBundle } from '../lib/data/store'
  import { pct, monthLabel, DASH } from '../lib/format'
  import { money, levhaModu } from '../lib/settings.svelte'
  import SectionHeader from '../lib/ui/SectionHeader.svelte'
  import DataTable from '../lib/ui/DataTable.svelte'
  import EmptyState from '../lib/ui/EmptyState.svelte'
  import BarChart from '../lib/charts/BarChart.svelte'
  import LineChart from '../lib/charts/LineChart.svelte'
  import Kapak from '../lib/v3/Kapak.svelte'
  import { yilIzgarasi } from '../lib/v3/ozet'
  import { settings } from '../lib/settings.svelte'

  // RULING P1-3: annotation form, optional + guarded. The bundle prop is named
  // `view` (not `derived`) so the $derived runes below stay legal (P1-10).
  let { dataset, view }: { dataset?: Dataset; view?: DerivedBundle } = $props()

  // Selected row for the month card; null falls back to the newest month.
  let selectedMonth = $state.raw<Snapshot | null>(null)

  const snaps = $derived(view?.snapshots ?? dataset?.snapshots ?? [])
  // Newest month first for the table.
  const rows = $derived([...snaps].sort((a, b) => (b.tarih < a.tarih ? -1 : 1)))
  // Ascending by date for the left-to-right chart timelines.
  const sortedAsc = $derived([...snaps].sort((a, b) => (a.tarih < b.tarih ? -1 : 1)))
  const current = $derived(selectedMonth ?? rows[0])

  const bars = $derived(
    sortedAsc.map((s) => ({ label: monthLabel(s.tarih), value: s.netKZ_usd })),
  )
  // V3: yıl × ay ızgarası. Hiç kâr/zarar olmayan yıllar gösterilmez.
  const isV3 = $derived(levhaModu())
  const izgara = $derived(yilIzgarasi(snaps))
  const enBuyukAy = $derived(Math.max(1e-9, ...snaps.map((s) => Math.abs(s.netKZ_usd))))
  const enIyiAy = $derived([...snaps].sort((a, b) => b.netKZ_usd - a.netKZ_usd)[0])
  const boya = (v: number) =>
    Math.abs(v) < 0.005
      ? 'var(--surface-2)'
      : `color-mix(in srgb, var(--${v > 0 ? 'p1' : 'p2'}) ${Math.round(45 + 55 * Math.sqrt(Math.abs(v) / enBuyukAy))}%, var(--surface))`
  const AYLAR = Array.from({ length: 12 }, (_, i) => monthLabel(`2000-${String(i + 1).padStart(2, '0')}-01`).split(' ')[0])
  // Eğri, ilk paranın girdiği aydan başlar.
  const egri = $derived.by(() => {
    const i = sortedAsc.findIndex((s) => Math.abs(s.toplamOzkaynak_usd) >= 0.005)
    return isV3 && i > 0 ? sortedAsc.slice(i) : sortedAsc
  })

  function getiri(s: Snapshot): string {
    const b = s.baslangicSermayesi_usd
    return b == null || b === 0 ? DASH : pct(s.netKZ_usd / b)
  }

  // Group the flat month list by year so the default view is ~10 rows, not 124 — each
  // year expands (DataTable's built-in detail mechanism) into its own months, still with
  // every original column.
  type YearGroup = {
    year: string
    months: Snapshot[]
    startCapital: number | null
    endCapital: number
    netMevduatCekim: number
    netKZ: number
    nakitTemettu: number
    vergiKomisyon: number
  }

  const yearGroups = $derived.by<YearGroup[]>(() => {
    const byYear = new Map<string, Snapshot[]>()
    for (const s of rows) {
      const arr = byYear.get(s.tarih.slice(0, 4)) ?? []
      arr.push(s)
      byYear.set(s.tarih.slice(0, 4), arr)
    }
    // `rows` is newest-first, so years come out of the map newest-first too.
    return [...byYear.entries()].map(([year, months]) => {
      const ascInYear = [...months].sort((a, b) => (a.tarih < b.tarih ? -1 : 1))
      const first = ascInYear[0]
      const last = ascInYear[ascInYear.length - 1]
      return {
        year,
        months,
        startCapital: first.baslangicSermayesi_usd,
        endCapital: last.toplamOzkaynak_usd,
        netMevduatCekim: months.reduce((s, m) => s + m.netMevduatCekim_usd, 0),
        netKZ: months.reduce((s, m) => s + m.netKZ_usd, 0),
        nakitTemettu: months.reduce((s, m) => s + m.nakitTemettu_usd, 0),
        vergiKomisyon: months.reduce((s, m) => s + m.vergiKomisyon_usd, 0),
      }
    })
  })

  function yearGetiri(g: YearGroup): string {
    return g.startCapital == null || g.startCapital === 0 ? DASH : pct(g.netKZ / g.startCapital)
  }

  const yearColumns = [
    { key: 'year', label: 'Yıl', sortable: true },
    {
      key: 'startCapital',
      label: 'Başlangıç Sermaye',
      align: 'right' as const,
      sortable: true,
      fmt: (v: number | null) => money(v as number),
    },
    {
      key: 'endCapital',
      label: 'Dönem Sonu',
      align: 'right' as const,
      sortable: true,
      fmt: (v: number) => money(v),
    },
    {
      key: 'netKZ',
      label: 'Net K/Z',
      align: 'right' as const,
      sortable: true,
      tone: 'sign' as const,
      fmt: (v: number) => money(v, { sign: true }),
    },
    {
      key: '_getiri',
      label: '% Getiri',
      align: 'right' as const,
      fmt: (_v: unknown, row: YearGroup) => yearGetiri(row),
    },
  ]

  const columns = [
    { key: 'tarih', label: 'Ay', fmt: (v: string) => monthLabel(v) },
    {
      key: 'baslangicSermayesi_usd',
      label: 'Başlangıç Sermaye',
      align: 'right' as const,
      fmt: (v: number | null) => money(v as number),
    },
    {
      key: 'netMevduatCekim_usd',
      label: 'Net Mevduat/Çekim',
      align: 'right' as const,
      fmt: (v: number) => money(v),
    },
    {
      key: 'netKZ_usd',
      label: 'Kazanç',
      align: 'right' as const,
      fmt: (v: number) => (v > 0 ? money(v) : DASH),
    },
    {
      key: 'netKZ_usd',
      label: 'Kayıp',
      align: 'right' as const,
      fmt: (v: number) => (v < 0 ? money(v) : DASH),
    },
    {
      key: 'nakitTemettu_usd',
      label: 'Nakit Temettü',
      align: 'right' as const,
      fmt: (v: number) => money(v),
    },
    {
      key: 'toplamOzkaynak_usd',
      label: 'Dönem Sonu',
      align: 'right' as const,
      fmt: (v: number) => money(v),
    },
    {
      key: 'vergiKomisyon_usd',
      label: 'Vergi & Komisyon',
      align: 'right' as const,
      fmt: (v: number) => money(v),
    },
    {
      key: '_getiri',
      label: '% Getiri',
      align: 'right' as const,
      fmt: (_v: unknown, row: Snapshot) => getiri(row),
    },
  ]
</script>

{#snippet monthDetail(g: YearGroup)}
  <div class="year-detail">
    <DataTable {columns} rows={g.months} onRowClick={(row) => (selectedMonth = row)} />
  </div>
{/snippet}

{#if dataset}
  <section class="aylik">
    {#snippet yilTablosu()}
      <DataTable
        columns={yearColumns}
        rows={yearGroups}
        rowKey={(g) => g.year}
        detail={monthDetail}
        initialSort={{ key: 'year', dir: 'desc' }}
      />
    {/snippet}

    {#if isV3}
      <Kapak
        baslik={izgara.length ? `${izgara[0].yil} yılında net kâr/zarar` : 'Aylık rapor'}
        buyuk={izgara.length ? money(izgara[0].toplam, { sign: true, whole: true }) : DASH}
        alt={enIyiAy && enIyiAy.netKZ_usd > 0
          ? `En iyi ayın ${monthLabel(enIyiAy.tarih)}: ${money(enIyiAy.netKZ_usd, { sign: true, whole: true })}`
          : 'Henüz kârla kapanan ay yok'}
      />
      {#if izgara.length}
        <table class="isi">
          <thead>
            <tr>
              <td></td>
              {#each AYLAR as a}<th scope="col">{a}</th>{/each}
            </tr>
          </thead>
          <tbody>
            {#each izgara as g (g.yil)}
              <tr>
                <th scope="row">{g.yil}</th>
                {#each g.aylar as s, i (i)}
                  <td>
                    {#if s}
                      <button
                        type="button"
                        class:secili={current === s}
                        style:background={boya(s.netKZ_usd)}
                        aria-label={`${monthLabel(s.tarih)} net ${money(s.netKZ_usd, { sign: true })}`}
                        aria-pressed={current === s}
                        onclick={() => (selectedMonth = s)}
                      ></button>
                    {/if}
                  </td>
                {/each}
              </tr>
            {/each}
          </tbody>
        </table>
        <p class="anahtar">
          <span><i class="kar" aria-hidden="true"></i>Kârlı ay</span>
          <span><i class="zarar" aria-hidden="true"></i>Zararlı ay</span>
          <span>Koyu olan daha büyük</span>
        </p>
      {/if}
    {:else}
      <SectionHeader title="Aylık Rapor" note={`${rows.length} ay · ${yearGroups.length} yıl — bir yıla tıklayın`} />
      {@render yilTablosu()}
    {/if}

    {#if current}
      <SectionHeader title="Seçili ay" />
      <dl class="month-card" data-testid="month-card">
        <div><dt>Ay</dt><dd>{monthLabel(current.tarih)}</dd></div>
        <div>
          <dt>Başlangıç Sermaye</dt>
          <dd class="num">{money(current.baslangicSermayesi_usd as number)}</dd>
        </div>
        <div>
          <dt>Net Mevduat/Çekim</dt>
          <dd class="num">{money(current.netMevduatCekim_usd)}</dd>
        </div>
        <div>
          <dt>Net K/Z</dt>
          <dd class="num">{money(current.netKZ_usd, { sign: true })}</dd>
        </div>
        <div>
          <dt>Nakit Temettü</dt>
          <dd class="num">{money(current.nakitTemettu_usd)}</dd>
        </div>
        <div>
          <dt>Dönem Sonu</dt>
          <dd class="num">{money(current.toplamOzkaynak_usd)}</dd>
        </div>
        <div>
          <dt>Vergi & Komisyon</dt>
          <dd class="num">{money(current.vergiKomisyon_usd)}</dd>
        </div>
        <div><dt>% Getiri</dt><dd class="num">{getiri(current)}</dd></div>
      </dl>
    {/if}

    {#if !isV3}
      <SectionHeader title="Aylık net K/Z" />
      <BarChart {bars} orient="v" fmt={(v) => money(v, { sign: true })} />
    {/if}

    <SectionHeader title="Özkaynak performans eğrisi" />
    <LineChart
      series={egri.map((s, i) => ({ x: i, y: s.toplamOzkaynak_usd }))}
      labels={egri.map((s) => monthLabel(s.tarih))}
      fmtY={(v) => money(v)}
    />
    {#if isV3}
      <details class="v3-ek">
        <summary>Yıl yıl tablo</summary>
        {@render yilTablosu()}
      </details>
    {/if}
  </section>
{:else}
  <EmptyState title="Aylık Rapor" detail="Veri bekleniyor." />
{/if}

<style>
  .anahtar {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-02) var(--space-05);
    font-size: var(--font-12);
    margin: 0 0 var(--space-04);
  }
  .anahtar i {
    display: inline-block;
    width: 0.8rem;
    height: 0.8rem;
    margin-right: var(--space-02);
  }
  .anahtar .kar {
    background: var(--p1);
  }
  .anahtar .zarar {
    background: var(--p2);
  }
  .isi {
    width: 100%;
    table-layout: fixed;
    border-collapse: separate;
    border-spacing: 2px;
    margin-bottom: var(--space-03);
  }
  :global(html[data-look='v3']) .isi th {
    border: 0;
    font-size: var(--font-12);
    font-weight: 500;
    color: var(--ink-soft);
    padding: 0;
    overflow: hidden;
  }
  .isi tr > :first-child {
    width: 3rem;
    text-align: left;
  }
  :global(html[data-look='v3']) .isi td {
    padding: 0;
    border: 0;
    background: transparent;
  }
  @media (max-width: 671px) {
    :global(html[data-look='v3']) .isi th {
      font-size: var(--font-12);
      letter-spacing: -0.03em;
    }
    .isi tr > :first-child {
      width: 2.25rem;
    }
  }
  .isi button {
    display: block;
    width: 100%;
    height: 2.75rem;
    border: 3px solid transparent;
    padding: 0;
    cursor: pointer;
  }
  .isi button.secili {
    border-color: var(--ink);
  }
  .aylik {
    padding: var(--space-05) var(--space-05) var(--space-07);
    max-width: min(1100px, 96vw);
    margin: 0 auto;
    font-size: var(--font-16);
  }
  .year-detail {
    margin: var(--space-03) 0 var(--space-03);
  }
  /* Slightly roomier cells than the shared DataTable default, scoped to this page only
     (other pages' tables are dense by design and shouldn't inherit this). */
  .aylik :global(.dt-wrap th),
  .aylik :global(.dt-wrap td) {
    padding: var(--space-03) var(--space-04);
  }
  .month-card {
    display: grid;
    grid-template-columns: 1fr;
    gap: var(--space-03) var(--space-06);
    margin: var(--space-03) 0 var(--space-04);
  }
  .month-card div {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-05);
    border-bottom: 1px solid var(--hairline);
    padding: var(--space-02) 0;
  }
  .month-card dt {
    color: var(--ink-soft);
    font-size: max(var(--font-12), 0.85em);
    letter-spacing: 0.02em;
  }
  .month-card dd {
    margin: 0;
    color: var(--ink);
    font-size: 1.1em;
    font-weight: 600;
  }
  .month-card dd.num {
    font-variant-numeric: tabular-nums;
    font-feature-settings: 'tnum' 1;
  }
  @media (min-width: 672px) {
    .month-card {
      grid-template-columns: 1fr 1fr;
    }
  }
</style>
