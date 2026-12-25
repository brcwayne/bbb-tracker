<script lang="ts">
  import type { Writable } from 'svelte/store'
  import type { Dataset, Transaction } from '../../lib/data/types'
  import type { DerivedBundle, AppState } from '../../lib/data/store'
  import type { DataSource } from '../../lib/data/source'
  import { appendRecord, updateRecord } from '../../lib/data/store'
  import { derivePositions } from '../../lib/data/derive'
  import { money, settings } from '../../lib/settings.svelte'
  import { validateSaleScope, secButtonLabel, type ScopeWarning } from '../../lib/data/validation'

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
    editing?: Transaction
  } = $props()

  function todayIso() {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }

  function instrumentOf(kod: string) {
    return dataset.instruments.find((i) => i.kod === kod)
  }

  // Each instrument is quoted in its own market currency (BIST/gold in TL, US listings in
  // USD) — the form asks for the price in that currency and converts to USD internally, so
  // the user never has to do the TL→USD conversion in their head.
  function initialPriceInput(): string {
    if (!editing) return ''
    if (instrumentOf(editing.enstruman)?.girisParaBirimi === 'USD') return String(editing.fiyat_usd)
    if (editing.fiyat_tl != null) return String(editing.fiyat_tl)
    return String(Math.round(editing.fiyat_usd * (editing.kur ?? settings.rate) * 100) / 100)
  }

  let yon = $state<'AL' | 'SAT'>(editing?.yon ?? 'AL')
  let enstruman = $state(editing?.enstruman ?? '')
  let hesap = $state(editing?.hesap ?? '')
  let portfoy = $state(editing?.portfoy ?? '')
  let lot = $state(editing ? String(editing.lot) : '')
  let fiyatInput = $state(initialPriceInput())
  let not_ = $state(editing?.not ?? '')
  let tarih = $state(editing?.tarih ?? todayIso())
  let step = $state<'form' | 'confirm'>('form')
  let error = $state<string | null>(null)
  let saving = $state(false)
  let scopeWarnings = $state<ScopeWarning[]>([])

  const priceCurrency = $derived(instrumentOf(enstruman)?.girisParaBirimi === 'USD' ? 'USD' : 'TL')
  const activeKur = $derived.by(() => {
    if (priceCurrency !== 'TL') return null
    if (editing && editing.kur != null && editing.kur > 0 && tarih === editing.tarih) {
      return editing.kur
    }
    const hist = dataset.fxrates?.[tarih]
    if (typeof hist === 'number' && Number.isFinite(hist) && hist > 0) return hist
    return settings.rate
  })
  const fiyatUsd = $derived(
    priceCurrency === 'USD'
      ? Number(fiyatInput || 0)
      : Number(fiyatInput || 0) / (activeKur && activeKur > 0 ? activeKur : settings.rate),
  )
  const brutUsd = $derived(Number(lot || 0) * fiyatUsd)
  const komisyonUsd = $derived(editing ? (editing.komisyon_usd || 0) : 0)
  const netUsd = $derived(yon === 'AL' ? brutUsd + komisyonUsd : brutUsd - komisyonUsd)

  function review(ignoreWarnings = false) {
    error = null
    if (!enstruman || !hesap || !portfoy || !lot || !fiyatInput) {
      error = 'Tüm alanları doldurun.'
      return
    }
    if (tarih > todayIso()) {
      error = 'Tarih gelecekte olamaz.'
      return
    }
    const lotNum = Number(lot)
    const fiyatVal = Number(fiyatInput)
    if (!Number.isFinite(lotNum) || lotNum <= 0 || !Number.isFinite(fiyatVal) || fiyatVal <= 0) {
      error = 'Lot ve fiyat sıfırdan büyük olmalı.'
      return
    }
    const transfers = dataset.assetTransfers ?? []
    if (yon === 'SAT') {
      const openPositions = editing
        ? derivePositions(
            dataset.transactions.filter((t) => t.id !== editing!.id),
            transfers,
          ).open
        : view.positions.open
      const open = openPositions.find((p) => p.kod === enstruman)?.lot ?? 0
      if (lotNum > open + 1e-9) {
        error = `Bu enstrümanda açık pozisyondan fazla satamazsınız (açık: ${open}).`
        return
      }

      if (!ignoreWarnings) {
        const currentTxns = editing
          ? dataset.transactions.filter((t) => t.id !== editing!.id)
          : dataset.transactions
        const check = validateSaleScope(
          currentTxns,
          transfers,
          enstruman,
          lotNum,
          portfoy,
          hesap,
        )
        if (!check.valid) {
          scopeWarnings = check.warnings
          return
        }
      }
    }

    scopeWarnings = []
    if (editing) {
      const draftPatch: Transaction = {
        ...editing,
        tarih,
        hesap,
        portfoy,
        enstruman,
        yon,
        lot: lotNum,
        girisParaBirimi: priceCurrency,
        fiyat_tl: priceCurrency === 'TL' ? fiyatVal : null,
        fiyat_usd: fiyatUsd,
        kur: activeKur,
        komisyon_usd: komisyonUsd,
        brut_usd: brutUsd,
        net_usd: netUsd,
        not: not_,
      }
      const prospective = dataset.transactions.map((t) => (t.id === editing!.id ? draftPatch : t))
      const baselineErrors = derivePositions(dataset.transactions, transfers).errors.length
      const prospectiveErrors = derivePositions(prospective, transfers).errors.length
      if (prospectiveErrors > baselineErrors) {
        error = 'Bu değişiklik daha sonraki bir satışı geçersiz kılar (yetersiz pozisyon oluşturur).'
        return
      }
    }
    step = 'confirm'
  }

  function selectAlternative(w: ScopeWarning) {
    if (!w.alternative) return
    if (w.kind === 'portfoy') {
      portfoy = w.alternative.scope
    } else if (w.kind === 'hesap') {
      hesap = w.alternative.scope
    }
    scopeWarnings = scopeWarnings.filter((item) => item !== w)
    if (scopeWarnings.length === 0) {
      review()
    }
  }

  function proceedAnyway() {
    scopeWarnings = []
    review(true)
  }

  function cancelWarning() {
    scopeWarnings = []
  }

  async function confirmSave() {
    saving = true
    error = null
    try {
      if (editing) {
        const patch: Transaction = {
          ...editing,
          tarih,
          hesap,
          portfoy,
          enstruman,
          yon,
          lot: Number(lot),
          girisParaBirimi: priceCurrency,
          fiyat_tl: priceCurrency === 'TL' ? Number(fiyatInput) : null,
          fiyat_usd: fiyatUsd,
          kur: activeKur,
          komisyon_usd: komisyonUsd,
          brut_usd: brutUsd,
          net_usd: netUsd,
          not: not_,
        }
        // Log page can route an Excel-imported row here; allow the write past the
        // manual-only gate (the Log page shows a warning before this point).
        await updateRecord<Transaction>(
          store,
          source,
          'transactions',
          (t) => t.id === editing!.id,
          patch,
          {
            allowImported: editing!.kaynak !== 'manual' && editing!.kaynak !== 'telegram',
            allowKaynak: ['telegram', 'manual'],
          },
        )
      } else {
        const rand = crypto.getRandomValues(new Uint8Array(8))
        const id = 't_' + Array.from(rand, (b) => b.toString(16).padStart(2, '0')).join('')
        await appendRecord(store, source, 'transactions', {
          id,
          tarih,
          hesap,
          portfoy,
          enstruman,
          yon,
          lot: Number(lot),
          girisParaBirimi: priceCurrency,
          fiyat_tl: priceCurrency === 'TL' ? Number(fiyatInput) : null,
          fiyat_usd: fiyatUsd,
          kur: activeKur,
          komisyon_usd: 0,
          brut_usd: brutUsd,
          net_usd: netUsd,
          not: not_,
          kaynak: 'manual',
          olusturulma: new Date().toISOString(),
        })
      }
      onSaved()
      if (!editing) {
        yon = 'AL'
        enstruman = hesap = portfoy = lot = fiyatInput = not_ = ''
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
      Yön
      <select bind:value={yon} aria-label="Yön">
        <option value="AL">AL</option>
        <option value="SAT">SAT</option>
      </select>
    </label>
    <label>
      Enstrüman
      <select bind:value={enstruman} aria-label="Enstrüman">
        <option value="">—</option>
        {#each dataset.instruments as i}<option value={i.kod}>{i.kod}</option>{/each}
      </select>
    </label>
    <label>
      Hesap
      <select bind:value={hesap} aria-label="Hesap">
        <option value="">—</option>
        {#each dataset.brokers as b}<option value={b.kod}>{b.ad}</option>{/each}
      </select>
    </label>
    <label>
      Portföy
      <select bind:value={portfoy} aria-label="Portföy">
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
      Fiyat ({priceCurrency})
      <input type="number" bind:value={fiyatInput} aria-label={`Fiyat (${priceCurrency})`} min="0" step="any" />
    </label>
    <label class="wide">
      Not
      <input type="text" bind:value={not_} aria-label="Not" />
    </label>
    <label>
      Tarih
      <input type="date" bind:value={tarih} aria-label="Tarih" max={todayIso()} />
    </label>
  </div>
  {#if scopeWarnings.length > 0}
    <div class="scope-warning-card" data-testid="scope-warning-card">
      {#each scopeWarnings as w}
        <div class="scope-warning-item">
          <p class="scope-warning-msg">{w.mesaj}</p>
          <div class="scope-warning-actions">
            {#if w.alternative}
              <button
                type="button"
                class="btn-select-alt"
                onclick={() => selectAlternative(w)}
              >
                {secButtonLabel(w.alternative.scope)}
              </button>
            {/if}
            <button
              type="button"
              class="btn-proceed-anyway"
              onclick={proceedAnyway}
            >
              Yine de {w.currentScope} ile kaydet
            </button>
            <button
              type="button"
              class="btn-cancel-warning"
              onclick={cancelWarning}
            >
              İptal
            </button>
          </div>
        </div>
      {/each}
    </div>
  {/if}
  {#if error}<p class="error">{error}</p>{/if}
  <button onclick={() => review(false)}>İncele</button>
{:else}
  <div class="summary">
    <p><strong>{yon}</strong> — {enstruman} · {lot} lot · {fiyatInput} {priceCurrency}/lot · toplam {money(netUsd)}</p>
    <p>{hesap} / {portfoy}</p>
  </div>
  {#if error}<p class="error">{error}</p>{/if}
  <button onclick={() => (step = 'form')} disabled={saving}>Geri</button>
  <button onclick={confirmSave} disabled={saving}>
    {saving ? 'Kaydediliyor…' : editing ? 'Onayla ve Güncelle' : 'Onayla ve Kaydet'}
  </button>
{/if}

<style>
  .scope-warning-card {
    margin-top: var(--space-04);
    padding: var(--space-04) var(--space-05);
    border-radius: var(--radius-sm);
    background: rgba(234, 179, 8, 0.08);
    border: 1px solid rgba(234, 179, 8, 0.35);
    display: flex;
    flex-direction: column;
    gap: var(--space-03);
  }
  .scope-warning-item {
    display: flex;
    flex-direction: column;
    gap: var(--space-03);
  }
  .scope-warning-msg {
    margin: 0;
    font-size: var(--font-14);
    color: var(--ink);
    line-height: 1.4;
  }
  .scope-warning-actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-03);
    margin-top: var(--space-02);
  }
  .scope-warning-actions button {
    margin: 0;
    padding: var(--space-02) var(--space-04);
    font-size: var(--font-12);
    border-radius: var(--radius-sm);
    cursor: pointer;
  }
  .btn-select-alt {
    background: var(--ink);
    color: var(--bg);
    border: 1px solid var(--ink);
    font-weight: 600;
  }
  .btn-proceed-anyway {
    background: var(--surface);
    color: var(--ink);
    border: 1px solid var(--hairline);
  }
  .btn-cancel-warning {
    background: transparent;
    color: var(--ink-soft);
    border: 1px solid transparent;
  }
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
