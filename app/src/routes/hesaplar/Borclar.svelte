<script lang="ts">
  import type { Writable } from 'svelte/store'
  import type { Dataset, Debt, PersonalTx } from '../../lib/data/types'
  import type { AppState } from '../../lib/data/store'
  import type { DataSource } from '../../lib/data/source'
  import { updateRecord, deleteRecord, writeMultiAndCommit, load } from '../../lib/data/store'
  import { ConflictError } from '../../lib/data/drive'
  import { debtBalances, resolvePersonCode, type DebtBalanceItem } from '../../lib/data/personal'
  import { newPersonalId } from '../../lib/data/ids'
  import { fmtCurrency, todayLocalIso } from '../../lib/format'
  import EmptyState from '../../lib/ui/EmptyState.svelte'
  import BorcFormu from './BorcFormu.svelte'
  import Kapak from '../../lib/v3/Kapak.svelte'
  import Plaka from '../../lib/v3/Plaka.svelte'
  import { settings, levhaModu } from '../../lib/settings.svelte'

  let {
    dataset,
    source,
    store,
    param,
  }: {
    dataset?: Dataset | null
    source?: DataSource
    store?: Writable<AppState>
    param?: string
  } = $props()

  // svelte-ignore state_referenced_locally
  let fKisi = $state(param ?? '')
  let fTur = $state<'ALL' | 'VERDIM' | 'ALDIM'>('ALL')
  let showAdd = $state(false)

  const isDrive = $derived(Boolean(source?.save))
  const people = $derived(dataset?.people ?? [])
  const allDebts = $derived<Debt[]>(
    (dataset?.debts ?? []).filter(
      (d) => !fKisi || resolvePersonCode(d.kisi, people) === resolvePersonCode(fKisi, people),
    ),
  )
  const personName = (kod: string) => {
    const resolved = resolvePersonCode(kod, people)
    return people.find((p) => p.kod === resolved)?.ad ?? kod
  }

  function resolveSahip(d: Debt): string {
    if (d.sahip) return d.sahip
    const acc = (dataset?.personalAccounts ?? []).find((a) => a.kod === d.hesap)
    if (acc?.sahip) return acc.sahip
    return people[0]?.kod ?? ''
  }

  const distinctOwners = $derived(
    new Set([
      ...allDebts.map((d) => resolveSahip(d)).filter(Boolean),
      ...people.filter((p) => p.aktif !== false).map((p) => p.kod),
    ]).size,
  )
  const showSahip = $derived(distinctOwners >= 2)

  const balances = $derived(debtBalances(allDebts, people))

  interface PersonDebtBalance {
    kisi: string
    items: DebtBalanceItem[]
  }

  const personBalances = $derived.by<PersonDebtBalance[]>(() => {
    const map = new Map<string, DebtBalanceItem[]>()
    for (const b of balances) {
      const list = map.get(b.kisi) ?? []
      list.push(b)
      map.set(b.kisi, list)
    }
    return Array.from(map.entries()).map(([kisi, items]) => ({
      kisi,
      items,
    }))
  })

  const allOpenDebts = $derived(allDebts.filter((d) => d.durum === 'ACIK'))
  const openDebts = $derived(
    allOpenDebts.filter((d) => fTur === 'ALL' || d.yon === fTur),
  )
  const fmtAmount = (n: number, curr?: string) => fmtCurrency(n, curr, { whole: true })

  let editingDebt = $state<Debt | null>(null)

  /** "₺5.000 · $2,060" — her para birimi ayrı, kurla karıştırılmaz. */
  const toplamlar = (alan: 'alacak' | 'borc') => {
    const t = new Map<string, number>()
    for (const b of balances) t.set(b.para, (t.get(b.para) ?? 0) + b[alan])
    const dolu = [...t.entries()].filter(([, v]) => v > 0.005)
    return dolu.length ? dolu.map(([p, v]) => fmtAmount(v, p)).join(' · ') : fmtAmount(0, 'TRY')
  }
  /** Para birimleri karıştırılmaz: her biri için ayrı harita. */
  const haritalar = $derived(
    [...new Set(balances.map((b) => b.para))].flatMap((para) =>
      (
        [
          ['alacak', 'Kimden alacaklısın', 260],
          ['borc', 'Kime borçlusun', 180],
        ] as const
      )
        .map(([alan, baslik, yukseklik]) => ({
          key: `${alan}:${para}`,
          baslik: `${baslik} (${para})`,
          yukseklik,
          dilimler: balances
            .filter((b) => b.para === para && b[alan] > 0.005)
            .map((b) => ({ key: b.kisi, ad: personName(b.kisi), deger: b[alan], yazi: fmtAmount(b[alan], para) })),
        }))
        .filter((h) => h.dilimler.length),
    ),
  )
  let editAmount = $state('')
  let editAciklama = $state('')
  let editSahip = $state('')
  let editParaBirimi = $state<'TRY' | 'USD' | 'EUR'>('TRY')
  let editSaving = $state(false)
  let editError = $state<string | null>(null)

  let deletingDebt = $state<Debt | null>(null)
  let deleting = $state(false)
  let deleteError = $state<string | null>(null)

  let closingId = $state<string | null>(null)
  let closeError = $state<string | null>(null)

  async function closeDebt(debt: Debt) {
    if (!store || !source) return
    closingId = debt.id
    closeError = null
    try {
      const targetHesap = debt.hesap && debt.hesap !== 'DUZELTME' ? debt.hesap : null
      if (targetHesap) {
        const settleTxId = newPersonalId()
        const kisiAd = personName(debt.kisi)
        const settleTx: PersonalTx = {
          id: settleTxId,
          tarih: todayLocalIso(),
          tur: debt.yon === 'VERDIM' ? 'GELIR' : 'GIDER',
          tutar: debt.tutar,
          paraBirimi: debt.paraBirimi,
          kategori: 'borc',
          aciklama:
            debt.yon === 'VERDIM'
              ? `${kisiAd} borç tahsilatı`
              : `${kisiAd} borç ödemesi`,
          hesap: targetHesap,
          sahip: resolveSahip(debt) || 'ENIS',
          taksitPlaniId: null,
          taksitNo: null,
          taksitToplam: null,
          not: `Borç kapama: ${debt.id}`,
          ikizId: debt.id,
          kaynak: 'manual',
          olusturulma: new Date().toISOString(),
        }
        const closedDebt: Debt = {
          ...debt,
          durum: 'KAPALI',
          kapatanKayitlar: [...(debt.kapatanKayitlar ?? []), settleTxId],
        }
        await writeMultiAndCommit(store, source, [
          {
            file: 'debts',
            build: (curr) => (curr as Debt[]).map((d) => (d.id === debt.id ? closedDebt : d)),
          },
          {
            file: 'personal_tx',
            build: (curr) => [...(curr as PersonalTx[]), settleTx],
          },
        ])
      } else {
        await updateRecord<Debt>(
          store,
          source,
          'debts',
          (d) => d.id === debt.id,
          { ...debt, durum: 'KAPALI' },
          { allowKaynak: ['telegram', 'manual'] },
        )
      }
    } catch (err: any) {
      if (err instanceof ConflictError || err?.name === 'ConflictError') {
        if (store && source) {
          try {
            await load(store, source)
          } catch {}
        }
        closeError = 'Bu dosya başka bir yerden değişti, sayfa yenilendi — düzenlemeyi tekrar yapar mısın?'
      } else {
        closeError = err?.message || 'Borç kapatılırken hata oluştu'
      }
    } finally {
      closingId = null
    }
  }

  function startEdit(debt: Debt) {
    editingDebt = debt
    editAmount = String(debt.tutar)
    editAciklama = debt.aciklama
    editSahip = debt.sahip || resolveSahip(debt)
    editParaBirimi = (debt.paraBirimi as 'TRY' | 'USD' | 'EUR') || 'TRY'
    editError = null
  }

  async function saveEdit() {
    if (!editingDebt || !store || !source) return
    const num = Number(editAmount)
    if (isNaN(num) || num <= 0) {
      editError = 'Geçerli bir tutar girin'
      return
    }
    editSaving = true
    editError = null
    const updatedSahip = showSahip ? editSahip : (editingDebt.sahip || editSahip)
    try {
      await updateRecord<Debt>(
        store,
        source,
        'debts',
        (d) => d.id === editingDebt!.id,
        {
          ...editingDebt,
          tutar: num,
          paraBirimi: editParaBirimi,
          aciklama: editAciklama.trim(),
          ...(updatedSahip ? { sahip: updatedSahip } : {}),
        },
        { allowKaynak: ['telegram', 'manual'] },
      )
      editingDebt = null
    } catch (err: any) {
      if (err instanceof ConflictError || err?.name === 'ConflictError') {
        if (store && source) {
          try {
            await load(store, source)
          } catch {}
        }
        editError = 'Bu dosya başka bir yerden değişti, sayfa yenilendi — düzenlemeyi tekrar yapar mısın?'
      } else {
        editError = err?.message || 'Borç güncellenirken hata oluştu'
      }
    } finally {
      editSaving = false
    }
  }

  async function confirmDelete() {
    if (!deletingDebt || !store || !source) return
    deleting = true
    deleteError = null
    try {
      const target = deletingDebt
      const linkedIds = new Set<string>([
        ...(target.acilisKayitId ? [target.acilisKayitId] : []),
        ...(target.kapatanKayitlar ?? []),
      ])
      const isLinkedTx = (r: PersonalTx): boolean =>
        linkedIds.has(r.id) ||
        r.ikizId === target.id ||
        r.not === `Borç kaydı: ${target.id}` ||
        r.not === `Borç kapama: ${target.id}`

      const hasLinkedTx = (dataset?.personalTx ?? []).some(isLinkedTx)
      if (hasLinkedTx) {
        await writeMultiAndCommit(store, source, [
          {
            file: 'debts',
            build: (curr) => (curr as Debt[]).filter((d) => d.id !== target.id),
          },
          {
            file: 'personal_tx',
            build: (curr) => (curr as PersonalTx[]).filter((r) => !isLinkedTx(r)),
          },
        ])
      } else {
        await deleteRecord<Debt>(
          store,
          source,
          'debts',
          (d) => d.id === target.id,
          { allowKaynak: ['telegram', 'manual'] },
        )
      }
      deletingDebt = null
    } catch (err: any) {
      if (err instanceof ConflictError || err?.name === 'ConflictError') {
        if (store && source) {
          try {
            await load(store, source)
          } catch {}
        }
        deleteError = 'Bu dosya başka bir yerden değişti, sayfa yenilendi — düzenlemeyi tekrar yapar mısın?'
      } else {
        deleteError = err?.message || 'Borç silinirken hata oluştu'
      }
    } finally {
      deleting = false
    }
  }
</script>

{#if showAdd && dataset}
  <div class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="add-modal-title">
    <BorcFormu
      {dataset}
      {source}
      {store}
      defaultKisi={fKisi}
      onSaved={() => {
        showAdd = false
      }}
      onCancel={() => {
        showAdd = false
      }}
    />
  </div>
{/if}

{#if balances.length === 0 && allOpenDebts.length === 0}
  <div class="empty-container">
    <div class="top-bar">
      <div class="left-actions">
        <button
          type="button"
          class="btn-add"
          disabled={!isDrive}
          title={!isDrive ? 'Düzenleme için Drive bağlantısı gerekiyor' : ''}
          onclick={() => {
            showAdd = true
          }}
        >
          + Borç / Alacak Ekle
        </button>
      </div>
    </div>
    {#if fKisi}
      <button type="button" class="kisi-rozeti" data-testid="kisi-rozeti" onclick={() => (fKisi = '')}>
        {personName(fKisi)} ✕
      </button>
    {/if}
    <EmptyState
      title="Henüz açık borç yok"
      detail="Telegram botundan borç veya alacak girdikçe bakiyeler burada listelenecek."
    />
  </div>
{:else}
  <div class="page-container">
    <div class="top-bar">
      <div class="left-actions">
        <button
          type="button"
          class="btn-add"
          disabled={!isDrive}
          title={!isDrive ? 'Düzenleme için Drive bağlantısı gerekiyor' : ''}
          onclick={() => {
            showAdd = true
          }}
        >
          + Borç / Alacak Ekle
        </button>
        {#if !isDrive}
          <span class="drive-notice">Düzenleme için Drive bağlantısı gerekiyor</span>
        {/if}
      </div>

      {#if fKisi}
        <button type="button" class="kisi-rozeti" data-testid="kisi-rozeti" onclick={() => (fKisi = '')}>
          {personName(fKisi)} ✕
        </button>
      {/if}
    </div>

    {#if !isDrive}
      <div class="offline-note">
        <span>Düzenleme için Drive bağlantısı gerekiyor (yerel kaynakta sadece okuma yapılır).</span>
      </div>
    {/if}

    {#if closeError}
      <div class="error-banner">{closeError}</div>
    {/if}

    {#if levhaModu()}
      <Kapak baslik="Sana borçlu olunan" buyuk={toplamlar('alacak')} alt={`Senin borcun ${toplamlar('borc')}`} />
      {#each haritalar as h (h.key)}
        <h3 class="v3-alt-baslik">{h.baslik}</h3>
        <Plaka
          etiket={h.baslik}
          yukseklik={h.yukseklik}
          dilimler={h.dilimler}
          sec={(kisi) => (location.hash = `#/h/kisiler/${encodeURIComponent(kisi)}`)}
        />
      {/each}
    {/if}

    <!-- Borç ve Alacak Bakiyeleri -->
    {#if personBalances.length > 0}
      <section class="section-card">
        <h3 class="section-title">Borç ve Alacak Bakiyeleri ({personBalances.length})</h3>
        <div class="balances-grid">
          {#each personBalances as p}
            <div class="balance-card" data-person-card={p.kisi}>
              <div class="card-top">
                <span class="person-name">{personName(p.kisi)}</span>
                {#if p.items.length === 1}
                  <span class="currency-tag">{p.items[0].para}</span>
                {:else}
                  <div class="currency-tags">
                    {#each p.items as it}
                      <span class="currency-tag">{it.para}</span>
                    {/each}
                  </div>
                {/if}
              </div>

              {#if p.items.length === 1}
                {@const b = p.items[0]}
                {@const isAlacakNet = b.net > 0}
                {@const isBorcNet = b.net < 0}
                <div class="figures-row">
                  <div class="figure-item">
                    <span class="fig-label">Alacak</span>
                    <span class="fig-val num alacak gain">{fmtAmount(b.alacak, b.para)}</span>
                  </div>
                  <div class="figure-item">
                    <span class="fig-label">Borç</span>
                    <span class="fig-val num borc loss">{fmtAmount(b.borc, b.para)}</span>
                  </div>
                  <div class="figure-item net-item">
                    <span class="fig-label">Net Durum</span>
                    <span
                      class="fig-val num net"
                      class:gain={isAlacakNet}
                      class:loss={isBorcNet}
                    >
                      {isAlacakNet ? '+' : ''}{fmtAmount(b.net, b.para)}
                    </span>
                  </div>
                </div>
              {:else}
                <div class="currency-subgroups">
                  {#each p.items as b}
                    {@const isAlacakNet = b.net > 0}
                    {@const isBorcNet = b.net < 0}
                    <div class="currency-subgroup">
                      <div class="sub-curr-header">
                        <span class="sub-curr-label">{b.para}</span>
                      </div>
                      <div class="figures-row">
                        <div class="figure-item">
                          <span class="fig-label">Alacak</span>
                          <span class="fig-val num alacak gain">{fmtAmount(b.alacak, b.para)}</span>
                        </div>
                        <div class="figure-item">
                          <span class="fig-label">Borç</span>
                          <span class="fig-val num borc loss">{fmtAmount(b.borc, b.para)}</span>
                        </div>
                        <div class="figure-item net-item">
                          <span class="fig-label">Net Durum</span>
                          <span
                            class="fig-val num net"
                            class:gain={isAlacakNet}
                            class:loss={isBorcNet}
                          >
                            {isAlacakNet ? '+' : ''}{fmtAmount(b.net, b.para)}
                          </span>
                        </div>
                      </div>
                    </div>
                  {/each}
                </div>
              {/if}
            </div>
          {/each}
        </div>
      </section>
    {/if}

    <!-- Açık Borç ve Alacak Kayıtları -->
    <section class="section-card">
      <div class="section-header-row">
        <h3 class="section-title">Açık Kayıtlar ({allOpenDebts.length})</h3>
        {#if allOpenDebts.length > 0}
          <div class="filter-tabs" role="tablist" aria-label="Kayıt Filtresi">
            <button
              type="button"
              class="tab-btn"
              class:active={fTur === 'ALL'}
              onclick={() => (fTur = 'ALL')}
            >
              Tümü ({allOpenDebts.length})
            </button>
            <button
              type="button"
              class="tab-btn alacak-tab"
              class:active={fTur === 'VERDIM'}
              onclick={() => (fTur = 'VERDIM')}
            >
              Alacak ({allOpenDebts.filter((d) => d.yon === 'VERDIM').length})
            </button>
            <button
              type="button"
              class="tab-btn borc-tab"
              class:active={fTur === 'ALDIM'}
              onclick={() => (fTur = 'ALDIM')}
            >
              Borç ({allOpenDebts.filter((d) => d.yon === 'ALDIM').length})
            </button>
          </div>
        {/if}
      </div>

      {#if openDebts.length === 0}
        <p class="empty-hint">Açık kayıt bulunmuyor.</p>
      {:else}
        <div class="table-wrap">
          <table class="debts-table">
            <thead>
              <tr>
                <th>Tarih</th>
                <th>Kişi</th>
                {#if showSahip}
                  <th>Kimin Parası</th>
                {/if}
                <th>Tür</th>
                <th>Tutar</th>
                <th>Açıklama</th>
                <th>Hesap</th>
                <th class="actions-th">İşlemler</th>
              </tr>
            </thead>
            <tbody>
              {#each openDebts as d}
                {@const isAlacak = d.yon === 'VERDIM'}
                <tr data-debt-row data-debt-id={d.id}>
                  <td class="num muted">{d.tarih}</td>
                  <td><strong>{personName(d.kisi)}</strong></td>
                  {#if showSahip}
                    <td data-col="sahip">{personName(resolveSahip(d))}</td>
                  {/if}
                  <td>
                    <span class="badge" class:gain={isAlacak} class:loss={!isAlacak}>
                      {isAlacak ? 'Alacak' : 'Borç'}
                    </span>
                  </td>
                  <td class="num" class:gain={isAlacak} class:loss={!isAlacak}>
                    {fmtAmount(d.tutar, d.paraBirimi)}
                  </td>
                  <td>{d.aciklama}</td>
                  <td class="muted">{d.hesap === 'DUZELTME' ? 'Düzeltme' : d.hesap}</td>
                  <td class="actions-cell">
                    <button
                      type="button"
                      class="btn-action"
                      disabled={!isDrive || closingId === d.id}
                      title={!isDrive ? 'Düzenleme için Drive bağlantısı gerekiyor' : 'Borcu Kapat'}
                      onclick={() => closeDebt(d)}
                    >
                      {closingId === d.id ? '…' : 'Kapat'}
                    </button>
                    <button
                      type="button"
                      class="btn-action"
                      disabled={!isDrive}
                      title={!isDrive ? 'Düzenleme için Drive bağlantısı gerekiyor' : 'Düzenle'}
                      onclick={() => startEdit(d)}
                    >
                      Düzenle
                    </button>
                    <button
                      type="button"
                      class="btn-action btn-del"
                      disabled={!isDrive}
                      title={!isDrive ? 'Düzenleme için Drive bağlantısı gerekiyor' : 'Sil'}
                      onclick={() => {
                        deletingDebt = d
                        deleteError = null
                      }}
                    >
                      Sil
                    </button>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </section>
  </div>
{/if}

<!-- Düzenleme Modalı -->
{#if editingDebt}
  <div class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="edit-modal-title">
    <div class="modal-card">
      <h4 id="edit-modal-title" class="modal-title">Borç / Alacak Düzenle</h4>
      <div class="form-body">
        <div class="field">
          <label for="edit-tutar">Tutar</label>
          <div class="amount-row">
            <input
              id="edit-tutar"
              type="number"
              step="0.01"
              min="0.01"
              bind:value={editAmount}
              required
            />
            <div class="currency-pills" role="radiogroup" aria-label="Para Birimi">
              <button
                type="button"
                class="pill-btn"
                class:active={editParaBirimi === 'TRY'}
                onclick={() => (editParaBirimi = 'TRY')}
              >
                ₺ TRY
              </button>
              <button
                type="button"
                class="pill-btn"
                class:active={editParaBirimi === 'USD'}
                onclick={() => (editParaBirimi = 'USD')}
              >
                $ USD
              </button>
              <button
                type="button"
                class="pill-btn"
                class:active={editParaBirimi === 'EUR'}
                onclick={() => (editParaBirimi = 'EUR')}
              >
                € EUR
              </button>
            </div>
          </div>
        </div>
        <div class="field">
          <label for="edit-aciklama">Açıklama</label>
          <input
            id="edit-aciklama"
            type="text"
            bind:value={editAciklama}
          />
        </div>
        {#if showSahip}
          <div class="field">
            <label for="edit-sahip">Kimin Parası</label>
            <select id="edit-sahip" bind:value={editSahip}>
              {#each people.filter((p) => p.aktif !== false) as p}
                <option value={p.kod}>{p.ad}</option>
              {/each}
            </select>
          </div>
        {/if}
        {#if editError}
          <p class="error-msg">{editError}</p>
        {/if}
      </div>
      <div class="modal-actions">
        <button
          type="button"
          class="btn-vazgec"
          disabled={editSaving}
          onclick={() => {
            editingDebt = null
            editError = null
          }}
        >
          Vazgeç
        </button>
        <button
          type="button"
          class="btn-save"
          disabled={editSaving}
          onclick={saveEdit}
        >
          {editSaving ? 'Kaydediliyor…' : 'Kaydet'}
        </button>
      </div>
    </div>
  </div>
{/if}

<!-- Silme Onay Modalı -->
{#if deletingDebt}
  <div class="modal-backdrop" role="dialog" aria-modal="true">
    <div class="modal-card">
      <h4 class="modal-title">Kaydı Sil</h4>
      <p class="confirm-msg">
        <strong>{personName(deletingDebt.kisi)}</strong> kişisine ait {fmtAmount(deletingDebt.tutar, deletingDebt.paraBirimi)} tutarındaki kayıt silinecek. Onaylıyor musunuz?
      </p>
      {#if deleteError}
        <p class="error-msg">{deleteError}</p>
      {/if}
      <div class="modal-actions">
        <button
          type="button"
          class="btn-vazgec"
          disabled={deleting}
          onclick={() => { deletingDebt = null; deleteError = null }}
        >
          Vazgeç
        </button>
        <button
          type="button"
          class="btn-confirm-delete"
          disabled={deleting}
          onclick={confirmDelete}
        >
          {deleting ? 'Siliniyor…' : 'Evet, Sil'}
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  .empty-container {
    padding: var(--space-09) var(--space-05);
  }
  .page-container {
    padding: var(--space-05) var(--space-05);
    display: flex;
    flex-direction: column;
    gap: var(--space-05);
    max-width: 1000px;
    margin: 0 auto;
  }
  .offline-note {
    background: var(--surface-2);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    padding: var(--space-03) var(--space-04);
    font-size: var(--font-14);
    color: var(--ink-soft);
  }
  .error-banner {
    background: rgba(239, 68, 68, 0.1);
    border: 1px solid var(--loss);
    color: var(--loss);
    padding: var(--space-03) var(--space-04);
    border-radius: var(--radius-sm);
    font-size: var(--font-14);
  }
  .section-card {
    background: var(--surface);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-md);
    padding: var(--space-05) var(--space-05);
  }
  .section-title {
    font-size: var(--font-16);
    font-weight: 600;
    margin: 0 0 var(--space-05) 0;
    color: var(--ink-soft);
  }
  .empty-hint {
    font-size: var(--font-14);
    color: var(--ink-soft);
    margin: 0;
  }
  .balances-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
    gap: var(--space-05);
  }
  .balance-card {
    background: var(--surface-2);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    padding: var(--space-05);
    display: flex;
    flex-direction: column;
    gap: var(--space-04);
  }
  .card-top {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .person-name {
    font-size: var(--font-16);
    font-weight: 600;
    color: var(--ink);
  }
  .currency-tag {
    font-size: var(--font-12);
    background: var(--surface);
    color: var(--ink-soft);
    padding: var(--space-01) var(--space-03);
    border-radius: var(--radius-md);
    border: 1px solid var(--hairline);
  }
  .currency-tags {
    display: flex;
    gap: var(--space-02);
    flex-wrap: wrap;
  }
  .currency-subgroups {
    display: flex;
    flex-direction: column;
    gap: var(--space-04);
  }
  .currency-subgroup {
    display: flex;
    flex-direction: column;
    gap: var(--space-03);
    padding-top: var(--space-04);
    border-top: 1px solid var(--hairline);
  }
  .currency-subgroup:first-child {
    border-top: none;
    padding-top: 0;
  }
  .sub-curr-header {
    display: flex;
    align-items: center;
  }
  .sub-curr-label {
    font-size: var(--font-12);
    font-weight: 600;
    color: var(--ink-soft);
    background: var(--surface);
    padding: var(--space-01) var(--space-03);
    border-radius: var(--radius-sm);
    border: 1px solid var(--hairline);
    letter-spacing: 0.02em;
  }
  .figures-row {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: var(--space-03);
  }
  .figure-item {
    display: flex;
    flex-direction: column;
    gap: var(--space-02);
  }
  .fig-label {
    font-size: var(--font-12);
    color: var(--ink-soft);
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }
  .fig-val {
    font-size: var(--font-16);
    font-weight: 600;
  }
  .gain {
    color: var(--gain);
  }
  .loss {
    color: var(--loss);
  }
  .num {
    font-family: var(--font-num);
    font-variant-numeric: tabular-nums;
  }
  .muted {
    color: var(--ink-soft);
    font-size: var(--font-14);
  }
  .table-wrap {
    overflow-x: auto;
  }
  .debts-table {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--font-14);
  }
  .debts-table th {
    text-align: left;
    padding: var(--space-03) var(--space-03);
    color: var(--ink-soft);
    border-bottom: 1px solid var(--hairline);
    font-weight: 500;
    font-size: var(--font-12);
  }
  .debts-table td {
    padding: var(--space-03);
    border-bottom: 1px solid var(--hairline);
    color: var(--ink);
  }
  .badge {
    display: inline-block;
    padding: var(--space-01) var(--space-03);
    border-radius: var(--radius-sm);
    font-size: var(--font-12);
    font-weight: 600;
    background: var(--surface-2);
  }
  .actions-th {
    text-align: right;
  }
  .actions-cell {
    text-align: right;
    white-space: nowrap;
  }
  .btn-action {
    background: var(--surface-2);
    border: 1px solid var(--hairline);
    color: var(--ink);
    padding: var(--space-02) var(--space-03);
    border-radius: var(--radius-sm);
    font-size: var(--font-12);
    cursor: pointer;
    margin-left: var(--space-02);
    transition: all 0.15s ease;
  }
  .btn-action:hover:not(:disabled) {
    background: var(--surface);
    border-color: var(--accent-defter);
  }
  .btn-action:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
  .btn-del:hover:not(:disabled) {
    border-color: var(--loss);
    color: var(--loss);
  }
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.65);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 1000;
    padding: var(--space-05);
  }
  .modal-card {
    background: var(--surface);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-md);
    padding: var(--space-05);
    max-width: 420px;
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: var(--space-05);
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4);
  }
  .modal-title {
    margin: 0;
    font-size: var(--font-16);
    font-weight: 600;
    color: var(--ink);
  }
  .form-body {
    display: flex;
    flex-direction: column;
    gap: var(--space-04);
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: var(--space-02);
  }
  .field label {
    font-size: var(--font-12);
    color: var(--ink-soft);
  }
  .field input,
  .field select {
    background: var(--surface-2);
    border: 1px solid var(--hairline);
    color: var(--ink);
    border-radius: var(--radius-sm);
    padding: var(--space-03) var(--space-03);
    font-size: var(--font-14);
  }
  .field input:focus,
  .field select:focus {
    outline: none;
    border-color: var(--accent-defter);
  }
  .modal-actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-03);
  }
  .btn-vazgec {
    background: var(--surface-2);
    border: 1px solid var(--hairline);
    color: var(--ink);
    padding: var(--space-03) var(--space-04);
    border-radius: var(--radius-sm);
    font-size: var(--font-14);
    cursor: pointer;
  }
  .btn-save {
    background: var(--accent-defter);
    border: 1px solid var(--accent-defter);
    color: #fff;
    padding: var(--space-03) var(--space-04);
    border-radius: var(--radius-sm);
    font-size: var(--font-14);
    font-weight: 600;
    cursor: pointer;
  }
  .btn-confirm-delete {
    background: var(--loss);
    border: 1px solid var(--loss);
    color: #fff;
    padding: var(--space-03) var(--space-04);
    border-radius: var(--radius-sm);
    font-size: var(--font-14);
    font-weight: 600;
    cursor: pointer;
  }
  .btn-vazgec:disabled,
  .btn-save:disabled,
  .btn-confirm-delete:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .confirm-msg {
    margin: 0;
    font-size: var(--font-14);
    line-height: 1.4;
    color: var(--ink);
  }
  .error-msg {
    margin: 0;
    font-size: var(--font-12);
    color: var(--loss);
  }
  .kisi-rozeti {
    display: inline-flex;
    align-items: center;
    gap: var(--space-02);
    background: var(--surface);
    border: 1px solid var(--accent-defter);
    color: var(--accent-defter);
    border-radius: var(--radius-full);
    padding: var(--space-02) var(--space-04);
    font-size: var(--font-14);
    font-weight: 600;
    cursor: pointer;
    margin-bottom: var(--space-04);
  }
  .kisi-rozeti:hover {
    opacity: 0.85;
  }

  /* Üst Eylem Çubuğu ve Butonlar */
  .top-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: var(--space-05);
    flex-wrap: wrap;
    gap: var(--space-04);
  }
  .left-actions {
    display: flex;
    align-items: center;
    gap: var(--space-04);
    flex-wrap: wrap;
  }
  .btn-add {
    background: var(--accent-defter, #238636);
    border: 1px solid rgba(240, 246, 252, 0.1);
    color: #fff;
    font-size: var(--font-14);
    font-weight: 600;
    padding: var(--space-03) var(--space-05);
    border-radius: var(--radius-sm);
    cursor: pointer;
    transition: all 0.15s ease;
  }
  .btn-add:hover:not(:disabled) {
    opacity: 0.9;
  }
  .btn-add:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .drive-notice {
    font-size: var(--font-12);
    color: var(--ink-soft);
  }

  /* Başlık ve Filtre Sekmeleri */
  .section-header-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: var(--space-04);
    flex-wrap: wrap;
    gap: var(--space-03);
  }
  .filter-tabs {
    display: flex;
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    background: var(--surface-2);
    overflow: hidden;
  }
  .tab-btn {
    border: none;
    background: transparent;
    color: var(--ink-soft);
    padding: var(--space-02) var(--space-04);
    font-size: var(--font-12);
    font-weight: 500;
    cursor: pointer;
    transition: all 0.15s ease;
  }
  .tab-btn:hover {
    color: var(--ink);
    background: rgba(255, 255, 255, 0.04);
  }
  .tab-btn.active {
    background: var(--accent-defter, #388bfd);
    color: #ffffff;
    font-weight: 600;
  }
  .tab-btn.alacak-tab.active {
    background: #2ea043;
    color: #ffffff;
  }
  .tab-btn.borc-tab.active {
    background: #da3633;
    color: #ffffff;
  }

  /* Düzenleme Modalı Tutar & Para Birimi */
  .amount-row {
    display: flex;
    gap: var(--space-03);
    align-items: stretch;
  }
  .amount-row input {
    flex: 1;
  }
  .currency-pills {
    display: flex;
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    background: var(--surface-2);
    overflow: hidden;
  }
  .pill-btn {
    border: none;
    background: transparent;
    color: var(--ink-soft);
    padding: var(--space-02) var(--space-03);
    font-size: var(--font-12);
    cursor: pointer;
    transition: all 0.15s ease;
  }
  .pill-btn:hover {
    color: var(--ink);
  }
  .pill-btn.active {
    background: var(--accent-defter, #388bfd);
    color: #fff;
    font-weight: 600;
  }
</style>


