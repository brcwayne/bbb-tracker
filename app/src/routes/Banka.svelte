<script lang="ts">
  import type { DerivedBundle } from '../lib/data/store'
  import { money, settings, levhaModu } from '../lib/settings.svelte'
  import Kapak from '../lib/v3/Kapak.svelte'
  import Sutunlar from '../lib/v3/Sutunlar.svelte'
  import { yillikToplam } from '../lib/v3/ozet'
  import { dateShort, lot } from '../lib/format'
  import KpiBand from '../lib/ui/KpiBand.svelte'
  import SectionHeader from '../lib/ui/SectionHeader.svelte'
  import DataTable from '../lib/ui/DataTable.svelte'
  import EmptyState from '../lib/ui/EmptyState.svelte'

  let { view }: { view?: DerivedBundle } = $props()

  const kpi = $derived([
    { label: 'Toplam Yatan', value: money(view?.transfers.totalIn ?? 0), num: view?.transfers.totalIn ?? 0, fmt: (n: number) => money(n) },
    { label: 'Toplam Çekilen', value: money(view?.transfers.totalOut ?? 0), num: view?.transfers.totalOut ?? 0, fmt: (n: number) => money(n) },
    { label: 'Net', value: money(view?.transfers.net ?? 0), num: view?.transfers.net ?? 0, fmt: (n: number) => money(n) },
  ])

  const cols = [
    { key: 'tarih', label: 'Tarih', sortable: true, fmt: (v: string) => dateShort(v) },
    { key: 'tur', label: 'Tür', sortable: true, fmt: (v: string) => (levhaModu() ? (v === 'YATIRMA' ? 'Yatırma' : v === 'CEKME' ? 'Çekme' : v) : v) },
    { key: 'tutarUsd', label: 'Tutar', align: 'right' as const, sortable: true, fmt: (v: number) => money(v) },
    { key: 'hesap', label: 'Hesap' },
    { key: 'aciklama', label: 'Açıklama' },
  ]
  const mmCols = [
    { key: 'tarih', label: 'Tarih', sortable: true, fmt: (v: string) => dateShort(v) },
    { key: 'kod', label: 'Fon', sortable: true },
    { key: 'yon', label: 'Yön' },
    { key: 'lot', label: 'Lot', align: 'right' as const, fmt: (v: number) => lot(v) },
    { key: 'tutarUsd', label: 'Tutar', align: 'right' as const, sortable: true, fmt: (v: number) => money(v) },
  ]
  const transferCols = [
    { key: 'tarih', label: 'Tarih', sortable: true, fmt: (v: string) => dateShort(v) },
    { key: 'kaynakHesap', label: 'Kaynak' },
    { key: 'hedefHesap', label: 'Hedef' },
    { key: 'tutarUsd', label: 'Tutar', align: 'right' as const, sortable: true, fmt: (v: number) => money(v) },
    { key: 'aciklama', label: 'Açıklama' },
  ]

  const isV3 = $derived(levhaModu())
  const yillar = $derived.by(() => {
    const rows = view?.transfers.rows ?? []
    const topla = (tur: string) =>
      new Map(yillikToplam(rows.filter((r) => r.tur === tur), (r) => r.tarih, (r) => Math.abs(r.tutarUsd)).map((y) => [y.yil, y.toplam]))
    const giren = topla('YATIRMA')
    const cikan = topla('CEKME')
    return [...new Set([...giren.keys(), ...cikan.keys()])].sort().map((yil) => {
      const g = giren.get(yil) ?? 0
      const c = cikan.get(yil) ?? 0
      return {
        key: yil,
        etiket: yil,
        deger: g,
        eksi: c,
        yazi: `${yil}: ${money(g, { whole: true })} yatırdın, ${money(c, { whole: true })} çektin`,
      }
    })
  })
</script>

{#if view}
  <section class="banka">
    {#if isV3}
      <Kapak
        baslik="Yatırıma net yatırdığın para"
        buyuk={money(view.transfers.net, { whole: true })}
        alt={`Yatırdığın ${money(view.transfers.totalIn, { whole: true })}, çektiğin ${money(view.transfers.totalOut, { whole: true })}`}
      />
      <Sutunlar sutunlar={yillar} anahtar={['Yatırdığın', 'Çektiğin']} />
    {:else}
      <SectionHeader title="Banka" />
      <KpiBand items={kpi} />
    {/if}
    <SectionHeader title="Para yatırma / çekme" note={`${view.transfers.rows.length} kayıt`} />
    <DataTable columns={cols} rows={view.transfers.rows} initialSort={{ key: 'tarih', dir: 'desc' }} />
    {#snippet digerleri()}
      <SectionHeader title="Para piyasası hareketleri" note={`${view.mmMoves.length} işlem`} />
      <DataTable columns={mmCols} rows={view.mmMoves} initialSort={{ key: 'tarih', dir: 'desc' }} />
      <SectionHeader title="Transferler" note={`${view.moneyTransfers.length} kayıt`} />
      <DataTable columns={transferCols} rows={view.moneyTransfers} initialSort={{ key: 'tarih', dir: 'desc' }} />
      <p class="muted">
        Para piyasası fonu alım/satımları bilgi amaçlı listelenir; yatan/çekilen toplamına dahil değildir.
      </p>
    {/snippet}
    {#if isV3}
      <details class="v3-ek">
        <summary>Para piyasası ve transferler</summary>
        {@render digerleri()}
      </details>
    {:else}
      {@render digerleri()}
    {/if}
  </section>
{:else}
  <EmptyState title="Banka" detail="Veri bekleniyor." />
{/if}

<style>
  .banka {
    padding: var(--space-05) var(--space-05) var(--space-07);
    max-width: min(1100px, 96vw);
    margin: 0 auto;
  }
  .muted {
    color: var(--ink-soft);
    font-size: max(var(--font-12), 0.85em);
    margin: var(--space-03) 0 0;
  }
</style>
