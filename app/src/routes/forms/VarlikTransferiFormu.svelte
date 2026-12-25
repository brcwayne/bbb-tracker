<script lang="ts">
  import type { Writable } from 'svelte/store'
  import type { Dataset, AssetTransfer } from '../../lib/data/types'
  import type { DerivedBundle, AppState } from '../../lib/data/store'
  import type { DataSource } from '../../lib/data/source'
  import { appendRecord, updateRecord } from '../../lib/data/store'
  import { buildLedger } from '../../lib/data/ledger'

  let {
    dataset,
    view,
    source,
    store,
    onSaved,
    editing,
  }: {
    dataset: Dataset
    view: DerivedBundle
    source: DataSource
    store: Writable<AppState>
    onSaved: () => void
    editing?: AssetTransfer
  } = $props()

  function todayIso() {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }

  let enstruman = $state(editing?.enstruman ?? '')
  let kaynakHesap = $state(editing?.kaynakHesap ?? '')
  let hedefHesap = $state(editing?.hedefHesap ?? '')
  let kaynakPortfoy = $state(editing?.kaynakPortfoy ?? '')
  let hedefPortfoy = $state(editing?.hedefPortfoy ?? '')
  let lot = $state(editing ? String(editing.lot) : '')
  let aciklama = $state(editing?.aciklama ?? '')
  let tarih = $state(editing?.tarih ?? todayIso())
  let step = $state<'form' | 'confirm'>('form')
  let error = $state<string | null>(null)
  let saving = $state(false)

  function review() {
    error = null
    if (!enstruman || !kaynakHesap || !hedefHesap || !lot) {
      error = 'Tüm alanları doldurun.'
      return
    }
    const lotNum = Number(lot)
    if (!Number.isFinite(lotNum) || lotNum <= 0) {
      error = 'Lot sıfırdan büyük olmalı.'
      return
    }
    if (tarih > todayIso()) {
      error = 'Tarih gelecekte olamaz.'
      return
    }
    const openLot = view.positions.open.find((p) => p.kod === enstruman)?.lot ?? 0
    if (lotNum > openLot + 1e-9) {
      error = `Bu enstrümanda açık pozisyondan (${openLot}) fazla transfer edemezsiniz.`
      return
    }
    const existingTransfers = (dataset.assetTransfers ?? []).filter(
      (a) => !editing || a.id !== editing.id,
    )
    const hesapLedger = buildLedger(dataset.transactions, existingTransfers, 'hesap')
    const hesapLot =
      hesapLedger.byScope.get(kaynakHesap)?.open.find((p) => p.kod === enstruman)?.lot ?? 0
    if (lotNum > hesapLot + 1e-9) {
      error = `Seçilen kaynak hesapta (${kaynakHesap}) yalnızca ${hesapLot} lot açık pozisyon var.`
      return
    }
    if (kaynakPortfoy) {
      const portLedger = buildLedger(dataset.transactions, existingTransfers, 'portfoy')
      const portLot =
        portLedger.byScope.get(kaynakPortfoy)?.open.find((p) => p.kod === enstruman)?.lot ?? 0
      if (lotNum > portLot + 1e-9) {
        error = `Seçilen kaynak portföyde (${kaynakPortfoy}) yalnızca ${portLot} lot açık pozisyon var.`
        return
      }
    }
    if (kaynakHesap === hedefHesap && kaynakPortfoy === hedefPortfoy) {
      error = 'Kaynak ve hedef aynı — transfer yapılacak bir şey yok.'
      return
    }
    step = 'confirm'
  }

  async function confirmSave() {
    saving = true
    error = null
    try {
      const base: AssetTransfer = {
        id: editing?.id ?? '',
        tarih,
        enstruman,
        lot: Number(lot),
        kaynakHesap,
        hedefHesap,
        kaynakPortfoy: kaynakPortfoy || null,
        hedefPortfoy: hedefPortfoy || null,
        aciklama,
        kaynak: editing?.kaynak ?? 'manual',
        olusturulma: editing?.olusturulma ?? new Date().toISOString(),
      }
      if (editing) {
        await updateRecord<AssetTransfer>(
          store,
          source,
          'assetTransfers',
          (a) => a.id === editing!.id,
          { ...base, id: editing.id },
          { allowKaynak: ['telegram', 'manual'] },
        )
      } else {
        const rand = crypto.getRandomValues(new Uint8Array(8))
        const id = 'at_' + Array.from(rand, (b) => b.toString(16).padStart(2, '0')).join('')
        await appendRecord(store, source, 'assetTransfers', { ...base, id })
      }
      onSaved()
      if (!editing) {
        enstruman = kaynakHesap = hedefHesap = kaynakPortfoy = hedefPortfoy = lot = aciklama = ''
        tarih = todayIso()
        step = 'form'
      }
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
    } finally {
      saving = false
    }
  }
</script>

{#if step === 'form'}
  <div class="grid">
    <label>
      Enstrüman
      <select bind:value={enstruman} aria-label="Enstrüman">
        <option value="">—</option>
        {#each dataset.instruments as i}<option value={i.kod}>{i.kod}</option>{/each}
      </select>
    </label>
    <label>
      Kaynak Hesap
      <select bind:value={kaynakHesap} aria-label="Kaynak Hesap">
        <option value="">—</option>
        {#each dataset.brokers as b}<option value={b.kod}>{b.ad}</option>{/each}
      </select>
    </label>
    <label>
      Hedef Hesap
      <select bind:value={hedefHesap} aria-label="Hedef Hesap">
        <option value="">—</option>
        {#each dataset.brokers as b}<option value={b.kod}>{b.ad}</option>{/each}
      </select>
    </label>
    <label>
      Kaynak Portföy
      <select bind:value={kaynakPortfoy} aria-label="Kaynak Portföy">
        <option value="">—</option>
        {#each dataset.portfolios as p}
          <option value={p.kod}>{p.kod}{p.ad && p.ad !== p.kod ? ` — ${p.ad}` : ''}</option>
        {/each}
      </select>
    </label>
    <label>
      Hedef Portföy
      <select bind:value={hedefPortfoy} aria-label="Hedef Portföy">
        <option value="">—</option>
        {#each dataset.portfolios as p}
          <option value={p.kod}>{p.kod}{p.ad && p.ad !== p.kod ? ` — ${p.ad}` : ''}</option>
        {/each}
      </select>
    </label>
    <label>
      Lot
      <input type="number" bind:value={lot} aria-label="Lot" min="0" step="any" />
    </label>
    <label>
      Tarih
      <input type="date" bind:value={tarih} aria-label="Tarih" max={todayIso()} />
    </label>
    <label class="wide">
      Açıklama
      <input type="text" bind:value={aciklama} aria-label="Açıklama" />
    </label>
  </div>
  <p class="muted">
    Not: Transfer, girdiğiniz lot kadar pozisyonu ortalama maliyetiyle hedef kurum ve portföye taşır.
  </p>
  {#if error}<p class="error">{error}</p>{/if}
  <button onclick={review}>İncele</button>
{:else}
  <div class="summary">
    <p><strong>{enstruman}</strong> — {lot} lot</p>
    <p>{kaynakHesap} / {kaynakPortfoy || '—'} → {hedefHesap} / {hedefPortfoy || '—'}</p>
    {#if aciklama}<p>{aciklama}</p>{/if}
  </div>
  {#if error}<p class="error">{error}</p>{/if}
  <button onclick={() => (step = 'form')} disabled={saving}>Geri</button>
  <button onclick={confirmSave} disabled={saving}>
    {saving ? 'Kaydediliyor…' : editing ? 'Onayla ve Güncelle' : 'Onayla ve Kaydet'}
  </button>
{/if}

<style>
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
    gap: var(--space-04);
  }
  label {
    display: flex;
    flex-direction: column;
    gap: var(--space-02);
    font-size: var(--font-14);
    color: var(--ink-soft);
  }
  label.wide {
    grid-column: 1 / -1;
  }
  select,
  input {
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    padding: var(--space-03) var(--space-03);
  }
  .error {
    color: var(--loss);
    font-size: var(--font-14);
  }
  .muted {
    color: var(--ink-soft);
    font-size: var(--font-12);
    margin: var(--space-03) 0 0;
  }
  button {
    appearance: none;
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    padding: var(--space-03) var(--space-05);
    margin-top: var(--space-04);
    margin-right: var(--space-03);
    cursor: pointer;
  }
  .summary {
    margin-bottom: var(--space-04);
  }
</style>
