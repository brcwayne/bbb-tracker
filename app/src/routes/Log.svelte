<script lang="ts">
  import type { Dataset, Transaction } from '../lib/data/types'
  import type { DerivedBundle, AppState } from '../lib/data/store'
  import type { DataSource } from '../lib/data/source'
  import type { Writable } from 'svelte/store'
  import { deleteRecord } from '../lib/data/store'
  import { derivePositions } from '../lib/data/derive'
  import { lot, dateShort, DASH, usd, tryFmt, pct } from '../lib/format'
  import { money, settings, levhaModu } from '../lib/settings.svelte'
  import { aylaraBol } from '../lib/v3/ozet'
  import { monthLabel } from '../lib/format'
  import SectionHeader from '../lib/ui/SectionHeader.svelte'
  import EmptyState from '../lib/ui/EmptyState.svelte'
  import IslemFormu from './forms/IslemFormu.svelte'

  let {
    dataset,
    view,
    source,
    store,
  }: { dataset?: Dataset; view?: DerivedBundle; source?: DataSource; store?: Writable<AppState> } = $props()

  let editing = $state<Transaction | null>(null)
  let deleteTarget = $state<Transaction | null>(null)
  let deleteError = $state<string | null>(null)
  let deleting = $state(false)
  let message = $state<string | null>(null)

  let fVarlik = $state('')
  let fKurum = $state('')
  let fPortfoy = $state('')
  let fOnlySales = $state(false)
  let fAra = $state('')
  const isV3 = $derived(levhaModu())

  const instName = (kod: string) => dataset?.instruments.find((i) => i.kod === kod)?.ad ?? kod
  const distinct = (xs: string[]) => [...new Set(xs.filter(Boolean))].sort()
  const isImported = (t: Transaction | null) =>
    !!t && t.kaynak !== 'manual' && t.kaynak !== 'telegram'
  const isTelegram = (t: Transaction | null) => t?.kaynak === 'telegram'

  const varlikOptions = $derived(distinct((dataset?.transactions ?? []).map((t) => t.enstruman)))
  const kurumOptions = $derived(distinct((dataset?.transactions ?? []).map((t) => t.hesap)))
  const portfoyOptions = $derived(distinct((dataset?.transactions ?? []).map((t) => t.portfoy)))

  const salesByTxId = $derived(
    new Map((view?.positions.sales ?? []).map((s) => [s.txId, s])),
  )

  // Newest → oldest, by trade date then id for a stable order; then apply the filters.
  const rows = $derived(
    [...(dataset?.transactions ?? [])]
      .sort((a, b) =>
        a.tarih > b.tarih ? -1 : a.tarih < b.tarih ? 1 : a.id > b.id ? -1 : a.id < b.id ? 1 : 0,
      )
      .filter(
        (t) =>
          (!fOnlySales || t.yon === 'SAT') &&
          (!fVarlik || t.enstruman === fVarlik) &&
          (!fKurum || t.hesap === fKurum) &&
          (!fPortfoy || t.portfoy === fPortfoy) &&
          (!isV3 || !fAra.trim() ||
            `${t.enstruman} ${instName(t.enstruman)}`
              .toLocaleLowerCase('tr')
              .includes(fAra.trim().toLocaleLowerCase('tr'))),
      ),
  )

  const ayOzeti = $derived(
    new Map(
      aylaraBol(rows).map((g) => [
        g.ay,
        { adet: g.rows.length, kz: g.rows.reduce((s, t) => s + (salesByTxId.get(t.id)?.kzUsd ?? 0), 0) },
      ]),
    ),
  )

  const fiyatStr = (t: Transaction) =>
    t.girisParaBirimi !== 'USD' && t.fiyat_tl != null
      ? `₺${t.fiyat_tl.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      : money(t.fiyat_usd)

  // Net total (commission in): `net_usd` is already that day's-rate USD; the ₺
  // figure is reconstructed from it × the day's kur.
  const tutarUsdStr = (t: Transaction) => usd(t.net_usd)
  const tutarTlStr = (t: Transaction) => (t.kur != null ? tryFmt(t.net_usd * t.kur) : DASH)
  const kurStr = (t: Transaction) =>
    t.kur != null ? t.kur.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : null

  function requestEdit(t: Transaction) {
    deleteTarget = null
    message = null
    if (editing?.id === t.id) {
      editing = null
    } else {
      editing = t
    }
  }
  function requestDelete(t: Transaction) {
    editing = null
    message = null
    deleteError = null
    if (deleteTarget?.id === t.id) {
      deleteTarget = null
    } else {
      deleteTarget = t
    }
  }
  function editSaved() {
    editing = null
    message = 'İşlem güncellendi.'
  }

  async function confirmDelete() {
    if (!deleteTarget || !source || !store || !dataset) return
    deleting = true
    deleteError = null
    try {
      const id = deleteTarget.id
      const transfers = dataset.assetTransfers ?? []
      const prospective = dataset.transactions.filter((t) => t.id !== id)
      const baselineErrors = derivePositions(dataset.transactions, transfers).errors.length
      const prospectiveErrors = derivePositions(prospective, transfers).errors.length
      if (prospectiveErrors > baselineErrors) {
        deleteError = 'Bu kayıt silinirse daha sonraki bir satış geçersiz hale gelir.'
        deleting = false
        return
      }
      await deleteRecord<Transaction>(store, source, 'transactions', (t) => t.id === id, {
        allowImported: true,
      })
      deleteTarget = null
      message = 'İşlem silindi.'
    } catch (e) {
      deleteError = e instanceof Error ? e.message : String(e)
    } finally {
      deleting = false
    }
  }
</script>

{#if dataset && view}
  <section class="log">
    <SectionHeader title="Log" note={`${rows.length} işlem · yeni → eski`} />
    {#if message}<p class="ok">{message}</p>{/if}

    {#if isV3}
      <input type="search" class="v3-ara" placeholder="Hisse veya fon ara" aria-label="Hisse veya fon ara" bind:value={fAra} />
    {/if}
    <div class="filters">
      <div class="flt">
        <label for="flt-varlik">Varlık</label>
        <select id="flt-varlik" bind:value={fVarlik}>
          <option value="">(hepsi)</option>
          {#each varlikOptions as o}<option value={o}>{o}</option>{/each}
        </select>
      </div>
      <div class="flt">
        <label for="flt-kurum">Kurum</label>
        <select id="flt-kurum" bind:value={fKurum}>
          <option value="">(hepsi)</option>
          {#each kurumOptions as o}<option value={o}>{o}</option>{/each}
        </select>
      </div>
      <div class="flt">
        <label for="flt-portfoy">Portföy</label>
        <select id="flt-portfoy" bind:value={fPortfoy}>
          <option value="">(hepsi)</option>
          {#each portfoyOptions as o}<option value={o}>{o}</option>{/each}
        </select>
      </div>
      <div class="flt flt-toggle">
        <label class="toggle-label" for="flt-only-sales">
          <input id="flt-only-sales" type="checkbox" bind:checked={fOnlySales} />
          <span>Sadece satışlar</span>
        </label>
      </div>
    </div>

    <div class="tbl-wrap">
      <table>
        <thead>
          <tr>
            <th>Tarih</th>
            <th>Yön</th>
            <th>Varlık</th>
            <th>Kurum</th>
            <th class="col-portfoy">Portföy</th>
            <th class="r">Adet</th>
            <th class="r">Fiyat</th>
            <th class="r">Tutar ₺</th>
            <th class="r">Tutar $</th>
            <th class="r">K/Z</th>
            <th class="act" aria-label="işlemler"></th>
          </tr>
        </thead>
        <tbody>
          {#each rows as t, i (t.id)}
            {@const sale = salesByTxId.get(t.id)}
            {@const ay = t.tarih.slice(0, 7)}
            {#if isV3 && rows[i - 1]?.tarih.slice(0, 7) !== ay}
              {@const o = ayOzeti.get(ay)}
              <tr class="ay-satiri">
                <td colspan="11">
                  <strong>{monthLabel(t.tarih)}</strong>
                  <span>{o?.adet} işlem</span>
                  {#if o && Math.abs(o.kz) >= 0.005}
                    <span class="num" class:gain={o.kz > 0} class:loss={o.kz < 0}>{money(o.kz, { sign: true })}</span>
                  {/if}
                </td>
              </tr>
            {/if}
            <tr class:editing={editing?.id === t.id} class:deleting={deleteTarget?.id === t.id}>
              <td class="nowrap">{dateShort(t.tarih)}</td>
              <td class:pos={t.yon === 'AL'} class:neg={t.yon === 'SAT'}>{t.yon}</td>
              <td class="col-varlik">
                <span class="varlik-kod">{instName(t.enstruman)}</span>
                {#if instName(t.enstruman) !== t.enstruman}<span class="sub">{t.enstruman}</span>{/if}
              </td>
              <td class="col-kurum">
                <span>{t.hesap || DASH}</span>
                {#if t.portfoy && t.portfoy !== t.hesap}
                  <span class="sub-portfoy">{t.portfoy}</span>
                {/if}
              </td>
              <td class="col-portfoy">{t.portfoy || DASH}</td>
              <td class="r num">{lot(t.lot)}</td>
              <td class="r num">{fiyatStr(t)}</td>
              <td class="r num">
                {tutarTlStr(t)}
                {#if kurStr(t)}<span class="kur">kur {kurStr(t)}</span>{/if}
              </td>
              <td class="r num">{tutarUsdStr(t)}</td>
              <td class="r num kz-cell">
                {#if t.yon === 'SAT' && sale}
                  <span class:gain={sale.kzUsd > 0} class:loss={sale.kzUsd < 0}>
                    {money(sale.kzUsd, { sign: true })}
                  </span>
                  {#if sale.kzPct != null}
                    <span class="kz-pct" class:gain={sale.kzPct > 0} class:loss={sale.kzPct < 0}>
                      {pct(sale.kzPct, 1)}
                    </span>
                  {/if}
                {:else}
                  <span class="muted">{DASH}</span>
                {/if}
              </td>
              <td class="act">
                {#if isTelegram(t)}
                  <span class="lock" title="Telegram'dan gelen kayıt">🤖</span>
                {:else if isImported(t)}
                  <span class="lock" title="Excel'den gelen kayıt — düzenlerken dikkat">🔒</span>
                {/if}
                <button
                  class="icon"
                  title={isImported(t) ? 'Excel kaydını düzelt' : isTelegram(t) ? 'Telegram kaydını düzenle' : 'Düzenle'}
                  aria-label="Düzenle"
                  onclick={() => requestEdit(t)}>✎</button>
                <button
                  class="icon danger"
                  title={isImported(t) ? 'Excel kaydını sil' : isTelegram(t) ? 'Telegram kaydını sil' : 'Sil'}
                  aria-label="Sil"
                  onclick={() => requestDelete(t)}>🗑</button>
              </td>
            </tr>
            {#if editing?.id === t.id}
              <tr class="inline-row inline-edit-row">
                <td colspan="11">
                  <div class="inline-edit-box">
                    <div class="inline-box-header">
                      <span class="inline-box-title">
                        İşlem Düzenleme: <strong>{instName(t.enstruman)} ({t.enstruman})</strong> · {dateShort(t.tarih)}
                      </span>
                      <button type="button" class="inline-close" aria-label="Kapat" onclick={() => (editing = null)}>✕</button>
                    </div>
                    {#if isImported(editing)}
                      <p class="warn">
                        Bu kayıt Excel'den geldi. Kaydedersen Excel'deki geçmiş veriden kalıcı olarak ayrışır —
                        yalnızca gerçek bir hatayı düzeltmek için kullan.
                      </p>
                    {/if}
                    {#key editing.id}
                      <div class="form-area">
                        <IslemFormu {dataset} {view} source={source!} store={store!} editing={editing} onSaved={editSaved} />
                      </div>
                    {/key}
                    <div class="inline-box-actions">
                      <button type="button" class="cancel" onclick={() => (editing = null)}>Vazgeç</button>
                    </div>
                  </div>
                </td>
              </tr>
            {/if}
            {#if deleteTarget?.id === t.id}
              <tr class="inline-row inline-delete-row">
                <td colspan="11">
                  <div class="confirm-delete">
                    <p>
                      <strong>{dateShort(deleteTarget.tarih)} · {deleteTarget.yon} {instName(deleteTarget.enstruman)} · {lot(deleteTarget.lot)} lot</strong>
                      kalıcı olarak silinsin mi? Bu işlem geri alınamaz.
                    </p>
                    {#if isImported(deleteTarget)}
                      <p class="warn">Bu kayıt Excel'den geldi — silersen Excel'deki geçmişten kalıcı olarak ayrışır.</p>
                    {/if}
                    {#if deleteError}<p class="error">{deleteError}</p>{/if}
                    <div class="inline-box-actions">
                      <button type="button" onclick={() => (deleteTarget = null)} disabled={deleting}>Vazgeç</button>
                      <button type="button" class="danger" onclick={confirmDelete} disabled={deleting}>{deleting ? 'Siliniyor…' : 'Evet, sil'}</button>
                    </div>
                  </div>
                </td>
              </tr>
            {/if}
          {/each}
        </tbody>
      </table>
    </div>
  </section>
{:else}
  <EmptyState title="Log" detail="Veri bekleniyor." />
{/if}

<style>
  .log {
    padding: var(--space-05) var(--space-05) var(--space-09);
    max-width: min(1440px, 98vw);
    width: 100%;
    margin: 0 auto;
    box-sizing: border-box;
    min-width: 0;
  }
  .ok {
    color: var(--gain);
    font-size: var(--font-14);
    margin: var(--space-02) 0 var(--space-04);
  }
  .warn {
    color: var(--loss);
    font-size: var(--font-14);
    margin: var(--space-02) 0 var(--space-03);
    line-height: 1.4;
  }
  .filters {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-05);
    margin: var(--space-03) 0 var(--space-05);
  }
  .flt {
    display: flex;
    flex-direction: column;
    gap: var(--space-02);
    font-size: var(--font-12);
  }
  .flt-toggle {
    justify-content: flex-end;
    padding-bottom: var(--space-02);
  }
  .toggle-label {
    display: flex;
    align-items: center;
    gap: var(--space-03);
    cursor: pointer;
    user-select: none;
    font-size: var(--font-12);
    color: var(--ink);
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
  .form-area {
    margin-bottom: var(--space-03);
  }
  .cancel {
    appearance: none;
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    background: var(--surface-2);
    color: var(--ink);
    font: inherit;
    padding: var(--space-03) var(--space-05);
    cursor: pointer;
  }
  .cancel:hover {
    border-color: var(--gold);
  }
  .confirm-delete {
    background: var(--surface);
    border: 1px solid var(--loss);
    border-left: 3px solid var(--loss);
    border-radius: var(--radius-sm);
    padding: var(--space-04) var(--space-05);
    margin: var(--space-02) 0 var(--space-03);
    font-size: var(--font-14);
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.2);
  }
  .confirm-delete .error {
    color: var(--loss);
  }
  .confirm-delete button {
    appearance: none;
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    background: var(--surface-2);
    color: var(--ink);
    font: inherit;
    padding: var(--space-03) var(--space-04);
    margin-right: var(--space-03);
    margin-top: var(--space-03);
    cursor: pointer;
  }
  .confirm-delete button.danger {
    color: var(--loss);
    border-color: var(--loss);
  }
  tbody tr.editing > td {
    background: var(--surface-2);
    border-bottom: none;
  }
  tbody tr.deleting > td {
    background: rgba(224, 115, 106, 0.08);
    border-bottom: none;
  }
  tbody tr.inline-row > td {
    padding: var(--space-02) var(--space-04) var(--space-05);
    white-space: normal;
    background: var(--surface-2);
    border-bottom: 1px solid var(--hairline);
  }
  .inline-edit-box {
    background: var(--surface);
    border: 1px solid var(--hairline);
    border-left: 3px solid var(--gold);
    border-radius: var(--radius-sm);
    padding: var(--space-05) var(--space-05);
    margin: var(--space-02) 0 var(--space-03);
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25);
  }
  .inline-box-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: var(--space-04);
    padding-bottom: var(--space-03);
    border-bottom: 1px solid var(--hairline);
  }
  .inline-box-title {
    font-size: var(--font-14);
    color: var(--ink-soft);
  }
  .inline-box-title strong {
    color: var(--ink);
  }
  .inline-close {
    appearance: none;
    background: none;
    border: none;
    color: var(--ink-soft);
    font-size: var(--font-18);
    cursor: pointer;
    padding: var(--space-01) var(--space-03);
    border-radius: var(--radius-sm);
    line-height: 1;
  }
  .inline-close:hover {
    color: var(--ink);
    background: var(--surface-2);
  }
  .inline-box-actions {
    margin-top: var(--space-03);
    display: flex;
    gap: var(--space-03);
  }
  .tbl-wrap {
    width: 100%;
    max-width: 100%;
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    background: var(--surface);
    box-sizing: border-box;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    color: var(--ink);
    font-size: var(--font-14);
  }
  th,
  td {
    padding: var(--space-03) var(--space-03);
    border-bottom: 1px solid var(--hairline);
    text-align: left;
    white-space: nowrap;
    transition: background-color 120ms ease;
  }
  thead th {
    position: sticky;
    top: 0;
    background: var(--surface-2);
    z-index: 2;
    color: var(--ink-soft);
    font-weight: 600;
    font-size: var(--font-12);
    letter-spacing: 0.02em;
    border-bottom: 2px solid var(--hairline);
  }
  th.r,
  td.r {
    text-align: right;
  }
  td.num {
    font-variant-numeric: tabular-nums;
    font-feature-settings: 'tnum' 1;
    color: var(--ink-num);
  }
  /* Trace the row your cursor is on — a faint warm wash, not a bright band. */
  tbody tr:hover > td {
    background: var(--row-hover);
  }
  td.pos {
    color: var(--gain);
    font-weight: 600;
  }
  td.neg {
    color: var(--loss);
    font-weight: 600;
  }
  td .gain {
    color: var(--gain);
    font-weight: 600;
  }
  td .loss {
    color: var(--loss);
    font-weight: 600;
  }
  td .muted {
    color: var(--ink-soft);
  }
  td .sub {
    color: var(--ink-soft);
    font-size: var(--font-12);
    margin-left: var(--space-02);
  }
  td .kur {
    display: block;
    color: var(--ink-soft);
    font-size: var(--font-12);
    font-weight: 400;
    line-height: 1.1;
  }
  .kz-cell {
    white-space: nowrap;
  }
  .kz-pct {
    font-size: var(--font-12);
    margin-left: var(--space-02);
    opacity: 0.85;
  }
  tbody tr.editing {
    background: var(--surface);
  }
  td.act {
    text-align: right;
    white-space: nowrap;
  }
  .icon {
    appearance: none;
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-size: var(--font-14);
    line-height: 1;
    padding: var(--space-02) var(--space-03);
    margin-left: var(--space-02);
    cursor: pointer;
  }
  .icon.danger {
    border-color: var(--loss);
  }
  .lock {
    color: var(--ink-soft);
    font-size: var(--font-12);
  }
  .sub-portfoy {
    display: none;
    font-size: var(--font-12);
    color: var(--ink-soft);
    background: var(--surface-2);
    padding: 1px var(--space-02);
    border-radius: var(--radius-sm);
    margin-left: var(--space-02);
    border: 1px solid var(--hairline);
  }

  @media (max-width: 1055px) {
    .log {
      padding: var(--space-04) var(--space-04) var(--space-08);
    }
    table {
      font-size: var(--font-12);
    }
    th,
    td {
      padding: var(--space-02) var(--space-03);
    }
    .col-portfoy {
      display: none;
    }
    .sub-portfoy {
      display: inline-block;
    }
    .filters {
      gap: var(--space-03);
    }
  }

  @media (max-width: 671px) {
    .log {
      padding: var(--space-03) var(--space-03) var(--space-08);
    }
    table {
      font-size: var(--font-12);
    }
    th,
    td {
      padding: var(--space-02) var(--space-02);
    }
    .icon {
      padding: var(--space-01) var(--space-02);
      font-size: var(--font-12);
    }
  }
</style>
