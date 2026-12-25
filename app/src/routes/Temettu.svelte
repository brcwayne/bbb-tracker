<script lang="ts">
  import type { DerivedBundle } from '../lib/data/store'
  import { money, settings, levhaModu } from '../lib/settings.svelte'
  import Kapak from '../lib/v3/Kapak.svelte'
  import Plaka from '../lib/v3/Plaka.svelte'
  import Sutunlar from '../lib/v3/Sutunlar.svelte'
  import { yillikToplam } from '../lib/v3/ozet'
  import { dateShort, DASH } from '../lib/format'
  import SectionHeader from '../lib/ui/SectionHeader.svelte'
  import DataTable from '../lib/ui/DataTable.svelte'
  import EmptyState from '../lib/ui/EmptyState.svelte'

  let { view }: { view?: DerivedBundle } = $props()

  const byInstCols = [
    { key: 'kod', label: 'Enstrüman', sortable: true },
    { key: 'toplamUsd', label: 'Toplam Temettü', align: 'right' as const, sortable: true, fmt: (v: number) => money(v) },
  ]
  const rowCols = [
    { key: 'tarih', label: 'Tarih', sortable: true, fmt: (v: string) => dateShort(v) },
    { key: 'enstruman', label: 'Enstrüman', sortable: true },
    { key: 'tutarUsd', label: 'Tutar', align: 'right' as const, sortable: true, fmt: (v: number) => money(v) },
    { key: 'aciklama', label: 'Açıklama' },
    {
      key: 'reinvestKod',
      label: 'Yeniden yatırım',
      fmt: (v: string | null) => (v == null ? DASH : `≈ ${v} alımı`),
    },
  ]
</script>

{#if view}
  <section class="temettu">
    {#if levhaModu()}
      <Kapak
        baslik="Temettüden kazandığın"
        buyuk={money(view.divs.total)}
        alt={`${view.divs.rows.length} ödeme, ${view.divs.byInstrument.length} varlıktan`}
      />
      <Sutunlar
        sutunlar={yillikToplam(view.divs.rows, (r) => r.tarih, (r) => r.tutarUsd).map((y) => ({
          key: y.yil,
          etiket: y.yil,
          deger: y.toplam,
          yazi: `${y.yil}: ${money(y.toplam)}`,
        }))}
      />
      <SectionHeader title="Kim ne kadar ödedi" />
      <Plaka
        etiket="Temettünün varlıklara göre haritası"
        yukseklik={300}
        dilimler={view.divs.byInstrument.map((r) => ({
          key: r.kod,
          ad: r.kod,
          deger: r.toplamUsd,
          yazi: money(r.toplamUsd),
          alt: view.divs.total > 0 ? `%${Math.round((r.toplamUsd / view.divs.total) * 100)}` : undefined,
        }))}
      />
    {:else}
      <SectionHeader title="Temettü" note={`toplam ${money(view.divs.total)}`} />
      <SectionHeader title="Enstrüman bazında" />
      <DataTable columns={byInstCols} rows={view.divs.byInstrument} initialSort={{ key: 'toplamUsd', dir: 'desc' }} />
    {/if}
    <SectionHeader title="Tüm temettüler" note={`${view.divs.rows.length} kayıt`} />
    <DataTable columns={rowCols} rows={view.divs.rows} initialSort={{ key: 'tarih', dir: 'desc' }} />
  </section>
{:else}
  <EmptyState title="Temettü" detail="Veri bekleniyor." />
{/if}

<style>
  .temettu {
    padding: var(--space-05) var(--space-05) var(--space-07);
    max-width: min(1000px, 96vw);
    margin: 0 auto;
  }
</style>
