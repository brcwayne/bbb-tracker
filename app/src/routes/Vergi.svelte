<script lang="ts">
  import type { Dataset } from '../lib/data/types'
  import type { DerivedBundle } from '../lib/data/store'
  import { money, settings, levhaModu } from '../lib/settings.svelte'
  import Kapak from '../lib/v3/Kapak.svelte'
  import Plaka from '../lib/v3/Plaka.svelte'
  import { dateShort, DASH, tryFmt } from '../lib/format'
  import SectionHeader from '../lib/ui/SectionHeader.svelte'
  import DataTable from '../lib/ui/DataTable.svelte'
  import EmptyState from '../lib/ui/EmptyState.svelte'
  import { buildVergiOzeti, exportVergiCsv, getMevcutYillar } from '../lib/data/vergi'

  let { dataset, derived: bundle }: { dataset?: Dataset; derived?: DerivedBundle } = $props()

  const sales = $derived(bundle?.positions?.sales ?? [])
  const yillar = $derived(dataset ? getMevcutYillar(dataset, sales) : [2026])

  let seciliYil = $state(2026)

  const ozet = $derived(
    dataset && bundle ? buildVergiOzeti(dataset, sales, seciliYil) : null,
  )

  const sinifCols = [
    { key: 'sinifEtiket', label: 'Varlık Sınıfı', sortable: true },
    { key: 'satisSayisi', label: 'Satış Adedi', align: 'right' as const, sortable: true },
    { key: 'toplamMaliyetUsd', label: 'Toplam Maliyet', align: 'right' as const, sortable: true, fmt: (v: number) => money(v) },
    { key: 'toplamHasilatUsd', label: 'Toplam Hasılat', align: 'right' as const, sortable: true, fmt: (v: number) => money(v) },
    { key: 'toplamKarUsd', label: 'Toplam Kâr', align: 'right' as const, sortable: true, fmt: (v: number) => money(v) },
    { key: 'toplamZararUsd', label: 'Toplam Zarar', align: 'right' as const, sortable: true, fmt: (v: number) => money(v) },
    { key: 'netKzUsd', label: 'Net K/Z', align: 'right' as const, sortable: true, fmt: (v: number) => money(v, { sign: true }) },
    { key: 'komisyonUsd', label: 'Komisyon', align: 'right' as const, sortable: true, fmt: (v: number) => money(v) },
  ]

  const satisCols = [
    { key: 'tarih', label: 'Tarih', sortable: true, fmt: (v: string) => dateShort(v) },
    { key: 'kod', label: 'Kod', sortable: true },
    { key: 'ad', label: 'Ad', sortable: true },
    { key: 'sinifEtiket', label: 'Sınıf', sortable: true },
    { key: 'lot', label: 'Lot', align: 'right' as const, sortable: true, fmt: (v: number) => v.toLocaleString('tr-TR') },
    { key: 'maliyetUsd', label: 'Maliyet', align: 'right' as const, sortable: true, fmt: (v: number) => money(v) },
    { key: 'hasilatUsd', label: 'Hasılat', align: 'right' as const, sortable: true, fmt: (v: number) => money(v) },
    { key: 'kzUsd', label: 'K/Z', align: 'right' as const, sortable: true, fmt: (v: number) => money(v, { sign: true }) },
    { key: 'tutmaGunu', label: 'Tutma Süresi', align: 'right' as const, sortable: true, fmt: (v: number | null) => (v != null ? `${v} gün` : DASH) },
  ]

  function indirCsv() {
    if (!ozet || ozet.satislar.length === 0) return
    const csvContent = exportVergiCsv(ozet.satislar)
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `vergi-ozeti-${seciliYil}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }
</script>

{#if dataset && bundle && ozet}
  <section class="vergi">
    <!-- Kalıcı yasal sınır notu -->
    <div class="disclaimer-banner" data-testid="vergi-disclaimer">
      <p class="disclaimer-text">
        Bu sayfa bir vergi beyanı değil, defterden çıkarılmış bir özettir. Stopaj, istisna ve mahsup kuralları hesaplanmaz.
      </p>
    </div>

    <!-- Başlık ve Yıl Seçici Kontrolü -->
    <div class="vergi-toolbar">
      <div class="toolbar-left">
        <label for="vergi-yil-select" class="yil-label">Vergilendirme Yılı:</label>
        <select
          id="vergi-yil-select"
          class="yil-select"
          value={seciliYil}
          onchange={(e) => (seciliYil = Number((e.currentTarget as HTMLSelectElement).value))}
        >
          {#each yillar as y}
            <option value={y}>{y}</option>
          {/each}
        </select>
      </div>
      <div class="toolbar-right">
        {#if ozet.satislar.length > 0}
          <button class="csv-btn" onclick={indirCsv} data-testid="vergi-csv-btn">
            CSV İndir ({ozet.satislar.length} işlem)
          </button>
        {/if}
      </div>
    </div>

    <!-- Yıllık Özet Kartları -->
    {#if levhaModu()}
      <Kapak
        baslik={`${seciliYil} yılında gerçekleşen net ${ozet.gerceklesenKzUsd < 0 ? 'zarar' : 'kâr'}`}
        buyuk={money(ozet.gerceklesenKzUsd, { sign: true, whole: true })}
        alt={`${ozet.satisSayisi} satış: hasılat ${money(ozet.toplamHasilatUsd, { whole: true })}, maliyet ${money(ozet.toplamMaliyetUsd, { whole: true })}`}
      />
      <p class="v3-ara-satir">
        Kârlı satışlar <b class="num">{money(ozet.toplamKarUsd, { whole: true })}</b>, zararlılar
        <b class="num">{money(ozet.toplamZararUsd, { whole: true })}</b>, komisyon
        <b class="num">{money(ozet.komisyonUsd)}</b>, temettü <b class="num">{money(ozet.temettuUsd)}</b>.
      </p>
      <Plaka
        etiket="Sınıflara göre gerçekleşen kâr ve zarar haritası"
        yukseklik={280}
        dilimler={ozet.siniflar.map((c) => ({
          key: c.sinifEtiket,
          ad: c.sinifEtiket,
          deger: Math.abs(c.netKzUsd),
          yazi: money(c.netKzUsd, { sign: true, whole: true }),
          alt: `${c.satisSayisi} satış`,
          renk: c.netKzUsd < 0 ? 3 : 2,
        }))}
      />
      <p class="v3-ara-satir">Karonun büyüklüğü tutarı, rengi kâr mı zarar mı olduğunu gösterir; zararlılar eksi işaretli.</p>
    {:else}
    <SectionHeader title={`${seciliYil} Yılı Özeti`} note={`${ozet.satisSayisi} satış işlemi`} />
    <dl class="mini">
      <div>
        <dt>Satış Sayısı <span class="scope">{seciliYil}</span></dt>
        <dd class="num strong">{ozet.satisSayisi}</dd>
      </div>
      <div>
        <dt>Toplam Hasılat <span class="scope">{seciliYil}</span></dt>
        <dd class="num">{money(ozet.toplamHasilatUsd)}</dd>
      </div>
      <div>
        <dt>Toplam Maliyet <span class="scope">{seciliYil}</span></dt>
        <dd class="num">{money(ozet.toplamMaliyetUsd)}</dd>
      </div>
      <div>
        <dt>Gerçekleşen Net K/Z <span class="scope">{seciliYil}</span></dt>
        <dd
          class="num strong"
          class:pos={ozet.gerceklesenKzUsd > 0}
          class:neg={ozet.gerceklesenKzUsd < 0}
        >
          {money(ozet.gerceklesenKzUsd, { sign: true })}
        </dd>
      </div>
      <div>
        <dt>Toplam Kâr <span class="scope">{seciliYil} kârlı işlemler</span></dt>
        <dd class="num pos">{money(ozet.toplamKarUsd, { sign: true })}</dd>
      </div>
      <div>
        <dt>Toplam Zarar <span class="scope">{seciliYil} zararlı işlemler</span></dt>
        <dd class="num neg">{money(ozet.toplamZararUsd)}</dd>
      </div>
      <div>
        <dt>Ödenen Komisyon <span class="scope">{seciliYil}</span></dt>
        <dd class="num">{money(ozet.komisyonUsd)}</dd>
      </div>
      <div>
        <dt>Alınan Temettü <span class="scope">{seciliYil}</span></dt>
        <dd class="num">{money(ozet.temettuUsd)}</dd>
      </div>
    </dl>
    {/if}

    {#if ozet.satislar.length === 0}
      <div class="empty-year" data-testid="empty-year-msg">
        <p>Bu yılda satış işlemi bulunmuyor.</p>
      </div>
    {:else}
      <!-- Varlık Sınıfı Kırılımı -->
      <SectionHeader
        title="Varlık Sınıfı Kırılımı"
        note="GVK mükerrer 80 / geçici 67 uyarınca sınıflar ayrı vergilendirilir"
      />
      <div class="table-container">
        <DataTable columns={sinifCols} rows={ozet.siniflar} initialSort={{ key: 'toplamHasilatUsd', dir: 'desc' }} />
      </div>

      {#if ozet.fifoTl}
        {@const endeksli = ozet.fifoTl.satislar.some((s) => s.endekslemeUygulandi)}
        <!-- TL Bazlı Değer Artış Özeti (TCMB İşlem Günü Kuru + Yİ-ÜFE) -->
        <SectionHeader
          title="TL Bazlı Kazanç Özeti (FIFO + Yİ-ÜFE)"
          note="GVK mükerrer 80 uyarınca işlem tarihindeki TCMB döviz alış kurları ve %10+ Yİ-ÜFE endekslemesi esas alınmıştır"
        />
        <dl class="mini">
          <div>
            <dt>TL Hasılat <span class="scope">İşlem Günü TCMB</span></dt>
            <dd class="num">{tryFmt(ozet.fifoTl.toplamHasilatTl)} ₺</dd>
          </div>
          <div>
            <dt>TL Maliyet <span class="scope">{endeksli ? 'Yİ-ÜFE Endeksli' : 'TCMB Alış'}</span></dt>
            <dd class="num">{tryFmt(endeksli ? ozet.fifoTl.toplamEndeksliMaliyetTl : ozet.fifoTl.toplamMaliyetTl)} ₺</dd>
          </div>
          <div>
            <dt>Net Değer Artış Kazancı <span class="scope">TL</span></dt>
            <dd
              class="num strong"
              class:pos={ozet.fifoTl.toplamEndeksliKzTl > 0}
              class:neg={ozet.fifoTl.toplamEndeksliKzTl < 0}
            >
              {tryFmt(ozet.fifoTl.toplamEndeksliKzTl, { sign: true })} ₺
            </dd>
          </div>
          <div>
            <dt>Endeksleme Durumu <span class="scope">Yİ-ÜFE &gt;= %10</span></dt>
            <dd class="num">{endeksli ? 'Uygulandı' : 'Uygulanmadı'}</dd>
          </div>
        </dl>
      {/if}

      <!-- Kapanan Satış İşlemleri Dökümü -->
      <SectionHeader title="Satış İşlemleri Dökümü" note={`${ozet.satislar.length} satır`} />
      <div class="table-container">
        <DataTable columns={satisCols} rows={ozet.satislar} initialSort={{ key: 'tarih', dir: 'desc' }} />
      </div>
    {/if}
  </section>
{:else}
  <EmptyState title="Vergi Raporu" detail="Veri bekleniyor." />
{/if}

<style>
  .vergi {
    padding: var(--space-05) var(--space-05) var(--space-08);
    max-width: min(1100px, 96vw);
    margin: 0 auto;
  }

  .disclaimer-banner {
    background: var(--surface);
    border: 1px solid var(--hairline);
    border-left: 4px solid var(--gold);
    border-radius: var(--radius-sm);
    padding: var(--space-04) var(--space-05);
    margin-bottom: var(--space-05);
  }

  .disclaimer-text {
    margin: 0;
    font-size: var(--font-14);
    line-height: 1.4;
    color: var(--ink-soft);
  }

  .vergi-toolbar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--space-05);
    margin-bottom: var(--space-05);
    flex-wrap: wrap;
  }

  .toolbar-left {
    display: flex;
    align-items: center;
    gap: var(--space-03);
  }

  .yil-label {
    font-size: var(--font-14);
    font-weight: 500;
    color: var(--ink);
  }

  .yil-select {
    padding: var(--space-02) var(--space-04);
    font-size: var(--font-14);
    font-weight: 600;
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--ink);
    cursor: pointer;
  }

  .csv-btn {
    padding: var(--space-02) var(--space-04);
    font-size: var(--font-14);
    font-weight: 500;
    border-radius: var(--radius-sm);
    border: 1px solid var(--hairline);
    background: var(--surface);
    color: var(--ink);
    cursor: pointer;
    transition: background 0.15s ease;
  }

  .csv-btn:hover {
    background: var(--row-hover);
  }

  .empty-year {
    padding: var(--space-08) var(--space-05);
    text-align: center;
    color: var(--ink-soft);
    background: var(--surface);
    border: 1px dashed var(--hairline);
    border-radius: var(--radius-sm);
    margin: var(--space-06) 0;
  }

  .empty-year p {
    margin: 0;
    font-size: var(--font-14);
  }

  .table-container {
    margin-bottom: var(--space-06);
  }

  dl.mini {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
    gap: var(--space-03);
    margin-bottom: var(--space-06);
  }

  dl.mini > div {
    background: var(--surface);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    padding: var(--space-03) var(--space-04);
  }

  dl.mini dt {
    font-size: var(--font-12);
    color: var(--ink-soft);
    margin-bottom: var(--space-02);
  }

  dl.mini dt .scope {
    font-size: var(--font-12);
    opacity: 0.8;
    display: block;
  }

  dl.mini dd {
    margin: 0;
    font-size: var(--font-18);
    font-weight: 600;
    color: var(--ink);
  }

  .pos {
    color: var(--gain);
  }

  .neg {
    color: var(--loss);
  }
</style>
