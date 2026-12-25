<script lang="ts">
  import type { Writable } from 'svelte/store'
  import type { Dataset, PersonalTx, RecurringRule } from '../../lib/data/types'
  import type { AppState } from '../../lib/data/store'
  import type { DataSource } from '../../lib/data/source'
  import { deleteRecord, updateRecord, writeMultiAndCommit, load } from '../../lib/data/store'
  import { ConflictError } from '../../lib/data/drive'
  import { tryFmt, usd, fmtCurrency, todayLocalIso } from '../../lib/format'
  import { toTry, settings, levhaModu } from '../../lib/settings.svelte'
  import Kapak from '../../lib/v3/Kapak.svelte'
  import Plaka from '../../lib/v3/Plaka.svelte'
  import Sutunlar from '../../lib/v3/Sutunlar.svelte'
  import { ayGiderleri, sonAylar } from '../../lib/v3/ozet'
  import { monthLabel, monthShort, dateShort } from '../../lib/format'
  import EmptyState from '../../lib/ui/EmptyState.svelte'
  import HarcamaFormu from './HarcamaFormu.svelte'
  import KategoriFormu from './KategoriFormu.svelte'

  let {
    dataset,
    source,
    store,
    today = todayLocalIso(),
  }: {
    dataset?: Dataset | null
    source?: DataSource
    store?: Writable<AppState>
    today?: string
  } = $props()

  let fKategori = $state('')
  let fSahip = $state('')
  let fHesap = $state('')
  let qArama = $state('')

  let showAdd = $state(false)
  let showCategoryModal = $state(false)
  let showFutureInline = $state(false)
  let futureExpanded = $state(!levhaModu())
  let fAy = $state('')
  const isV3 = $derived(levhaModu())
  let editing = $state<PersonalTx | null>(null)
  let deleteTarget = $state<PersonalTx | null>(null)
  let deleting = $state(false)
  let deleteError = $state<string | null>(null)

  const isDrive = $derived(Boolean(source?.save))

  type SortCol = 'tarih' | 'kategori' | 'aciklama' | 'tutar' | 'taksit' | 'hesap' | 'sahip'
  let sortCol = $state<SortCol>('tarih')
  let sortDir = $state<'asc' | 'desc'>('desc')

  function toggleSort(col: SortCol) {
    if (sortCol === col) {
      sortDir = sortDir === 'asc' ? 'desc' : 'asc'
    } else {
      sortCol = col
      sortDir = col === 'tarih' || col === 'tutar' ? 'desc' : 'asc'
    }
  }

  const allRows = $derived<PersonalTx[]>(
    (dataset?.personalTx ?? []).filter(
      (r) => (r.tur === 'GIDER' || r.tur === 'GELIR') && r.durum !== 'atlandi',
    ),
  )
  const categories = $derived(dataset?.categories ?? [])
  const catName = (kod: string) => categories.find((c) => c.kod === kod)?.ad ?? kod

  const distinctKategori = $derived([...new Set(allRows.map((r) => r.kategori))].sort())
  const distinctSahip = $derived([...new Set(allRows.map((r) => r.sahip))].sort())
  const distinctHesap = $derived([...new Set(allRows.map((r) => r.hesap))].sort())

  const filteredRows = $derived.by(() => {
    return allRows
      .filter((r) => {
        if (isV3 && fAy && !r.tarih.startsWith(fAy)) return false
        if (fKategori && r.kategori !== fKategori) return false
        if (fSahip && r.sahip !== fSahip) return false
        if (fHesap && r.hesap !== fHesap) return false
        if (qArama.trim()) {
          const q = qArama.toLowerCase().trim()
          const inDesc = r.aciklama.toLowerCase().includes(q)
          const inNote = r.not?.toLowerCase().includes(q)
          if (!inDesc && !inNote) return false
        }
        return true
      })
      .sort((a, b) => {
        let cmp = 0
        if (sortCol === 'tarih') {
          cmp = a.tarih.localeCompare(b.tarih)
        } else if (sortCol === 'kategori') {
          cmp = catName(a.kategori).localeCompare(catName(b.kategori))
        } else if (sortCol === 'aciklama') {
          cmp = a.aciklama.localeCompare(b.aciklama)
        } else if (sortCol === 'tutar') {
          cmp = a.tutar - b.tutar
        } else if (sortCol === 'taksit') {
          const tA = a.taksitNo ?? 0
          const tB = b.taksitNo ?? 0
          cmp = tA - tB
        } else if (sortCol === 'hesap') {
          cmp = a.hesap.localeCompare(b.hesap)
        } else if (sortCol === 'sahip') {
          cmp = a.sahip.localeCompare(b.sahip)
        }
        if (cmp === 0) {
          cmp = b.id.localeCompare(a.id)
        }
        return sortDir === 'asc' ? cmp : -cmp
      })
  })

  // V3 özeti: sahip, hesap ve aramaya uyar; ay ve kategoriyi kendisi seçer.
  const ayAktif = $derived(fAy || today.slice(0, 7))
  const ozetRows = $derived(allRows.filter((r) => (!fSahip || r.sahip === fSahip) && (!fHesap || r.hesap === fHesap)))
  const ayOzet = $derived(ayGiderleri(ozetRows, ayAktif, today, toTry))
  const aylik = $derived(
    sonAylar(today, 12).map((ay) => {
      const toplam = ayGiderleri(ozetRows, ay, today, toTry).toplam
      return { key: ay, etiket: monthShort(`${ay}-01`), deger: toplam, yazi: `${monthLabel(`${ay}-01`)}: ${tryFmt(toplam)}` }
    }),
  )
  const oncekiToplam = $derived(aylik[aylik.findIndex((a) => a.key === ayAktif) - 1]?.deger)

  const isFutureTx = (r: PersonalTx) => r.tarih > today || r.durum === 'planlandi'
  const futureRows = $derived(filteredRows.filter(isFutureTx))
  const pastAndTodayRows = $derived(filteredRows.filter((r) => !isFutureTx(r)))
  const futureTotalTry = $derived(
    futureRows
      .filter((r) => r.tur === 'GIDER')
      .reduce((sum, r) => sum + toTry(r.tutar, r.paraBirimi), 0),
  )

  const duzenlenen = $derived(editing)
  const formTarihi = $derived(showAdd ? 'yeni' : null)

  function onFormSaved() {
    showAdd = false
    editing = null
  }

  async function confirmPlanned(r: PersonalTx) {
    if (!source || !store) return
    try {
      await updateRecord<PersonalTx>(
        store,
        source,
        'personal_tx',
        (x) => x.id === r.id,
        { ...r, durum: undefined },
        { allowKaynak: ['telegram', 'manual'] },
      )
    } catch (e: any) {
      if (e instanceof ConflictError || e?.name === 'ConflictError') {
        if (store && source) {
          try {
            await load(store, source)
          } catch {}
        }
      }
      console.error(e)
    }
  }

  async function skipPlanned(r: PersonalTx) {
    if (!source || !store) return
    try {
      if (r.tekrarKuralId) {
        await writeMultiAndCommit(store, source, [
          {
            file: 'recurring_rules',
            build: (current) => {
              const rules = current as RecurringRule[]
              return rules.map((rule) => {
                if (rule.id !== r.tekrarKuralId) return rule
                const prevSkipped = rule.atlananTarihler ?? []
                const atlananTarihler = prevSkipped.includes(r.tarih)
                  ? prevSkipped
                  : [...prevSkipped, r.tarih].sort()
                return { ...rule, atlananTarihler }
              })
            },
          },
          {
            file: 'personal_tx',
            build: (current) => {
              const txs = current as PersonalTx[]
              return txs.map((tx) => (tx.id === r.id ? { ...tx, durum: 'atlandi' } : tx))
            },
          },
        ])
      } else {
        await updateRecord<PersonalTx>(
          store,
          source,
          'personal_tx',
          (x) => x.id === r.id,
          { ...r, durum: 'atlandi' },
          { allowKaynak: ['telegram', 'manual'] },
        )
      }
    } catch (e: any) {
      if (e instanceof ConflictError || e?.name === 'ConflictError') {
        if (store && source) {
          try {
            await load(store, source)
          } catch {}
        }
      }
      console.error(e)
    }
  }

  async function confirmDelete() {
    if (!deleteTarget || !source || !store) return
    deleting = true
    deleteError = null
    try {
      await deleteRecord<PersonalTx>(store, source, 'personal_tx', (r) => r.id === deleteTarget!.id, {
        allowKaynak: ['telegram', 'manual'],
      })
      deleteTarget = null
    } catch (e: any) {
      if (e instanceof ConflictError || e?.name === 'ConflictError') {
        if (store && source) {
          try {
            await load(store, source)
          } catch {}
        }
        deleteError = 'Bu dosya başka bir yerden değişti, sayfa yenilendi — düzenlemeyi tekrar yapar mısın?'
      } else {
        deleteError = e instanceof Error ? e.message : String(e)
      }
    } finally {
      deleting = false
    }
  }
</script>

{#if allRows.length === 0}
  <div class="empty-container">
    <EmptyState
      title="Henüz kayıt yok"
      detail="Telegram botundan harcama girdikçe burası dolacak. Örnek: markette 340 lira"
    />
  </div>
{:else}
  <div class="page-container">
    <!-- Üst Eylem Çubuğu -->
    <div class="top-bar">
      <div class="left-actions">
        <button
          type="button"
          class="btn-add"
          disabled={!isDrive}
          title={!isDrive ? 'Düzenleme için Drive bağlantısı gerekiyor' : ''}
          onclick={() => { showAdd = true; editing = null; }}
        >
          + Harcama Ekle
        </button>
        <button
          type="button"
          class="btn-cat-top"
          disabled={!isDrive}
          title={!isDrive ? 'Düzenleme için Drive bağlantısı gerekiyor' : ''}
          onclick={() => (showCategoryModal = true)}
        >
          + Yeni Kategori
        </button>
        {#if !isDrive}
          <span class="drive-notice">Düzenleme için Drive bağlantısı gerekiyor</span>
        {/if}
      </div>

      <div class="row-count num">
        {filteredRows.length} kayıt
        {#if futureRows.length > 0 && !showFutureInline}
          <span class="count-breakdown">({pastAndTodayRows.length} gerçekleşen, {futureRows.length} ileri tarihli)</span>
        {/if}
      </div>
    </div>

    <!-- Yeni Harcama Ekleme Formu -->
    {#if showAdd && !editing && dataset}
      <div class="form-modal">
        {#key formTarihi}
          <HarcamaFormu
            {dataset}
            {source}
            {store}
            onSaved={onFormSaved}
            onCancel={() => { showAdd = false; }}
          />
        {/key}
      </div>
    {/if}

    <!-- Yeni Kategori Modalı -->
    {#if showCategoryModal && dataset}
      <div class="cat-modal-backdrop" onclick={(e) => { if (e.target === e.currentTarget) showCategoryModal = false }}>
        <div class="cat-modal-dialog">
          <KategoriFormu
            {dataset}
            {source}
            {store}
            onSaved={() => { showCategoryModal = false; }}
            onCancel={() => { showCategoryModal = false; }}
          />
        </div>
      </div>
    {/if}

    {#if isV3}
      <Kapak
        baslik={`${monthLabel(`${ayAktif}-01`)} harcaman`}
        buyuk={tryFmt(ayOzet.toplam)}
        alt={oncekiToplam != null ? `Bir önceki ay ${tryFmt(oncekiToplam)}` : undefined}
      />
      <Sutunlar sutunlar={aylik} secili={ayAktif} sec={(ay) => (fAy = ay)} />
      <Plaka
        etiket="Harcamanın kategorilere göre haritası"
        dilimler={ayOzet.kategoriler.map((k) => ({
          key: k.kod,
          ad: catName(k.kod),
          deger: k.toplam,
          yazi: tryFmt(k.toplam),
          alt: ayOzet.toplam > 0 ? `%${Math.round((k.toplam / ayOzet.toplam) * 100)}, ${k.adet} kayıt` : undefined,
        }))}
        secili={fKategori || null}
        sec={(kod) => {
          fKategori = fKategori === kod ? '' : kod
          fAy = ayAktif
        }}
      />
      {#if fAy}
        <button type="button" class="v3-hap" onclick={() => { fAy = ''; fKategori = '' }}>
          Tablo {monthLabel(`${fAy}-01`)} ile sınırlı. Bütün ayları göster
        </button>
      {/if}
    {/if}

    <!-- Filtreler -->
    <div class="filters">
      <div class="filter-item">
        <label for="f-kategori">Kategori</label>
        <select id="f-kategori" aria-label="Kategori" bind:value={fKategori}>
          <option value="">(Tümü)</option>
          {#each distinctKategori as k}
            <option value={k}>{catName(k)}</option>
          {/each}
        </select>
      </div>

      <div class="filter-item">
        <label for="f-sahip">Sahip</label>
        <select id="f-sahip" aria-label="Sahip" bind:value={fSahip}>
          <option value="">(Tümü)</option>
          {#each distinctSahip as s}
            <option value={s}>{s}</option>
          {/each}
        </select>
      </div>

      <div class="filter-item">
        <label for="f-hesap">Hesap</label>
        <select id="f-hesap" aria-label="Hesap" bind:value={fHesap}>
          <option value="">(Tümü)</option>
          {#each distinctHesap as h}
            <option value={h}>{h}</option>
          {/each}
        </select>
      </div>

      <div class="filter-item search-item">
        <label for="q-arama">Arama</label>
        <input
          id="q-arama"
          type="search"
          placeholder="Açıklamada ara…"
          aria-label="Ara"
          bind:value={qArama}
        />
      </div>

      <div class="filter-item checkbox-filter">
        <label class="toggle-label" for="toggle-future-inline">
          <input
            id="toggle-future-inline"
            type="checkbox"
            bind:checked={showFutureInline}
          />
          <span>Tümünü birleştir</span>
        </label>
      </div>
    </div>

    {#snippet harcamaTablosu(rows: PersonalTx[])}
      <div class="table-container">
        <div class="dt-wrap">
          <table>
            <thead>
              <tr>
                <th class="sortable" onclick={() => toggleSort('tarih')}>
                  Tarih {sortCol === 'tarih' ? (sortDir === 'asc' ? '▴' : '▾') : ''}
                </th>
                <th class="sortable" onclick={() => toggleSort('kategori')}>
                  Kategori {sortCol === 'kategori' ? (sortDir === 'asc' ? '▴' : '▾') : ''}
                </th>
                <th class="sortable" onclick={() => toggleSort('aciklama')}>
                  Açıklama {sortCol === 'aciklama' ? (sortDir === 'asc' ? '▴' : '▾') : ''}
                </th>
                <th class="sortable r" onclick={() => toggleSort('tutar')}>
                  Tutar {sortCol === 'tutar' ? (sortDir === 'asc' ? '▴' : '▾') : ''}
                </th>
                <th class="sortable r" onclick={() => toggleSort('taksit')}>
                  Taksit {sortCol === 'taksit' ? (sortDir === 'asc' ? '▴' : '▾') : ''}
                </th>
                <th class="sortable" onclick={() => toggleSort('hesap')}>
                  Hesap {sortCol === 'hesap' ? (sortDir === 'asc' ? '▴' : '▾') : ''}
                </th>
                <th class="sortable" onclick={() => toggleSort('sahip')}>
                  Sahip {sortCol === 'sahip' ? (sortDir === 'asc' ? '▴' : '▾') : ''}
                </th>
                <th class="center" aria-label="İşlemler">İşlem</th>
              </tr>
            </thead>
            <tbody>
              {#each rows as r (r.id)}
                {@const isFuture = r.tarih > today}
                {@const isPlanned = r.durum === 'planlandi'}
                <tr
                  class:editing-row={editing?.id === r.id}
                  class:deleting-row={deleteTarget?.id === r.id}
                  class:planned-row={isPlanned}
                >
                  <td data-col="tarih" class="nowrap">
                    {isV3 ? dateShort(r.tarih) : r.tarih}
                    {#if isPlanned}
                      <span class="future-marker" title="Tekrarlayan işlemden otomatik üretildi, henüz onaylanmadı">Planlandı</span>
                    {:else if isFuture}
                      <span class="future-marker" title="Gelecek taksit">Gelecek</span>
                    {/if}
                  </td>
                  <td data-col="kategori">{catName(r.kategori)}</td>
                  <td data-col="aciklama">{r.aciklama}</td>
                  <td data-col="tutar" class="num r" class:pos={r.tur === 'GELIR'}>
                    {r.tur === 'GELIR' ? '+' : ''}{fmtCurrency(r.tutar, r.paraBirimi)}
                  </td>
                  <td data-col="taksit" class="r">
                    {#if r.taksitPlaniId && r.taksitNo != null && r.taksitToplam != null}
                      {r.taksitNo}/{r.taksitToplam}
                    {:else}
                      —
                    {/if}
                  </td>
                  <td data-col="hesap">{r.hesap}</td>
                  <td data-col="sahip">{r.sahip}</td>
                  <td data-col="islemler" class="center act">
                    {#if isPlanned}
                      <button
                        type="button"
                        class="btn-icon ok"
                        title="Onayla"
                        aria-label="Onayla"
                        disabled={!isDrive}
                        onclick={() => confirmPlanned(r)}
                      >
                        ✓
                      </button>
                      <button
                        type="button"
                        class="btn-icon danger"
                        title="Atla"
                        aria-label="Atla"
                        disabled={!isDrive}
                        onclick={() => skipPlanned(r)}
                      >
                        ✕
                      </button>
                    {/if}
                    <button
                      type="button"
                      class="btn-icon"
                      title="Düzenle"
                      aria-label="Düzenle"
                      disabled={!isDrive}
                      onclick={() => {
                        if (editing?.id === r.id) {
                          editing = null
                        } else {
                          editing = r
                          showAdd = false
                          deleteTarget = null
                        }
                      }}
                    >
                      ✎
                    </button>
                    <button
                      type="button"
                      class="btn-icon danger"
                      title="Sil"
                      aria-label="Sil"
                      disabled={!isDrive}
                      onclick={() => {
                        if (deleteTarget?.id === r.id) {
                          deleteTarget = null
                          deleteError = null
                        } else {
                          deleteTarget = r
                          editing = null
                          deleteError = null
                        }
                      }}
                    >
                      🗑
                    </button>
                  </td>
                </tr>
                {#if editing?.id === r.id && dataset}
                  <tr class="inline-row inline-edit-row">
                    <td colspan="8">
                      <div class="inline-edit-box">
                        <div class="inline-box-header">
                          <span class="inline-box-title">
                            İşlem Düzenleme: <strong>{r.aciklama}</strong> · {r.tarih}
                          </span>
                          <button
                            type="button"
                            class="inline-close"
                            aria-label="Kapat"
                            onclick={() => (editing = null)}
                          >✕</button>
                        </div>
                        {#key r.id}
                          <HarcamaFormu
                            {dataset}
                            {source}
                            {store}
                            editing={r}
                            onSaved={onFormSaved}
                            onCancel={() => { editing = null; }}
                          />
                        {/key}
                      </div>
                    </td>
                  </tr>
                {/if}
                {#if deleteTarget?.id === r.id}
                  <tr class="inline-row inline-delete-row">
                    <td colspan="8">
                      <div class="confirm-delete">
                        <p>
                          <strong>{deleteTarget.tarih} · {deleteTarget.aciklama} ({deleteTarget.paraBirimi === 'USD' ? usd(deleteTarget.tutar) : tryFmt(deleteTarget.tutar)} {deleteTarget.paraBirimi})</strong>
                          kaydı silinsin mi?
                        </p>
                        {#if deleteError}
                          <p class="error">{deleteError}</p>
                        {/if}
                        <div class="confirm-actions">
                          <button
                            type="button"
                            class="btn-secondary"
                            onclick={() => { deleteTarget = null; deleteError = null; }}
                            disabled={deleting}
                          >
                            Vazgeç
                          </button>
                          <button
                            type="button"
                            class="btn-danger"
                            onclick={confirmDelete}
                            disabled={deleting}
                          >
                            {deleting ? 'Siliniyor…' : 'Evet, Sil'}
                          </button>
                        </div>
                      </div>
                    </td>
                  </tr>
                {/if}
              {/each}
            </tbody>
          </table>
        </div>
      </div>
    {/snippet}

    <!-- Harcamalar Tablosu -->
    {#if filteredRows.length === 0}
      <div class="no-results">
        <p>Seçilen filtrelere uygun harcama kaydı bulunamadı.</p>
      </div>
    {:else if !showFutureInline && futureRows.length > 0}
      <!-- İleri Tarihli Akordiyon -->
      <details class="future-accordion" bind:open={futureExpanded}>
        <summary class="future-summary">
          <div class="summary-left">
            <span class="chevron">{futureExpanded ? '▾' : '▸'}</span>
            <span class="summary-title">🗓 İleri Tarihli ve Planlanan İşlemler</span>
            <span class="summary-badge">{futureRows.length} kayıt</span>
          </div>
          <div class="summary-right num">
            Toplam: <strong>{tryFmt(futureTotalTry)} TRY</strong>
          </div>
        </summary>
        <div class="future-table-wrap">
          {@render harcamaTablosu(futureRows)}
        </div>
      </details>

      <!-- Geçmiş ve Bugünkü İşlemler -->
      {#if pastAndTodayRows.length > 0}
        {@render harcamaTablosu(pastAndTodayRows)}
      {:else}
        <div class="no-past-notice">
          <p>Bugün ve geçmişe ait harcama kaydı bulunmuyor. İleri tarihli işlemler yukarıdaki sekmede yer alıyor.</p>
        </div>
      {/if}
    {:else}
      {@render harcamaTablosu(filteredRows)}
    {/if}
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
    max-width: 1100px;
    margin: 0 auto;
  }
  .top-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--space-04);
  }
  .left-actions {
    display: flex;
    align-items: center;
    gap: var(--space-05);
    flex-wrap: wrap;
  }
  .btn-add {
    background: var(--accent-defter, #c9a86a);
    color: #121212;
    border: none;
    border-radius: var(--radius-sm);
    padding: var(--space-03) var(--space-05);
    font-size: var(--font-14);
    font-weight: 600;
    cursor: pointer;
    transition: opacity 0.15s;
  }
  .btn-add:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .drive-notice {
    font-size: var(--font-12);
    color: var(--ink-soft);
    font-style: italic;
  }
  .form-modal {
    margin-bottom: var(--space-03);
  }
  .confirm-delete {
    background: rgba(224, 86, 96, 0.12);
    border: 1px solid var(--loss);
    border-radius: var(--radius-sm);
    padding: var(--space-04) var(--space-05);
    display: flex;
    flex-direction: column;
    gap: var(--space-04);
  }
  .confirm-delete p {
    margin: 0;
    color: var(--ink);
    font-size: var(--font-14);
  }
  .confirm-actions {
    display: flex;
    gap: var(--space-03);
  }
  .btn-secondary {
    background: var(--surface-2);
    color: var(--ink);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    padding: var(--space-02) var(--space-04);
    font-size: var(--font-14);
    cursor: pointer;
  }
  .btn-danger {
    background: var(--loss);
    color: #fff;
    border: none;
    border-radius: var(--radius-sm);
    padding: var(--space-02) var(--space-04);
    font-size: var(--font-14);
    font-weight: 600;
    cursor: pointer;
  }
  .error {
    color: var(--loss);
    font-size: var(--font-14);
  }
  .filters {
    display: flex;
    gap: var(--space-04);
    align-items: flex-end;
    flex-wrap: wrap;
    background: var(--surface);
    padding: var(--space-04) var(--space-05);
    border-radius: var(--radius-sm);
    border: 1px solid var(--hairline);
  }
  .filter-item {
    display: flex;
    flex-direction: column;
    gap: var(--space-02);
  }
  .filter-item label {
    font-size: var(--font-12);
    color: var(--ink-soft);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .filter-item select,
  .filter-item input {
    background: var(--surface-2);
    color: var(--ink);
    border: 1px solid var(--hairline);
    padding: var(--space-02) var(--space-03);
    border-radius: var(--radius-sm);
    font-size: var(--font-14);
  }
  .filter-item select:focus,
  .filter-item input:focus {
    outline: 2px solid var(--accent-defter);
    outline-offset: 1px;
  }
  .search-item {
    flex-grow: 1;
    min-width: 160px;
  }
  .row-count {
    font-size: var(--font-14);
    color: var(--ink-soft);
  }
  .table-container {
    background: var(--surface);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    overflow: hidden;
  }
  .dt-wrap {
    overflow-x: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    color: var(--ink);
  }
  th,
  td {
    padding: var(--space-03) var(--space-04);
    border-bottom: 1px solid var(--hairline);
    text-align: left;
    font-size: var(--font-14);
  }
  th {
    background: var(--surface-2);
    font-size: var(--font-12);
    text-transform: uppercase;
    letter-spacing: 0.03em;
    color: var(--ink-soft);
    user-select: none;
  }
  th.sortable {
    cursor: pointer;
  }
  th.sortable:hover {
    color: var(--ink);
  }
  th.r,
  td.r {
    text-align: right;
  }
  th.center,
  td.center {
    text-align: center;
  }
  tbody tr.editing-row > td {
    background: var(--surface-2);
    border-bottom: none;
  }
  tbody tr.deleting-row > td {
    background: rgba(224, 86, 96, 0.08);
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
    border-left: 3px solid var(--accent-defter, #c9a86a);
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
  tr.planned-row {
    opacity: 0.6;
  }
  tr.planned-row td[data-col='tutar'] {
    color: var(--gold);
  }
  .nowrap {
    white-space: nowrap;
  }
  .pos {
    color: var(--gain, #38a169);
  }
  .act {
    white-space: nowrap;
  }
  .btn-icon {
    background: none;
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    color: var(--ink-soft);
    padding: var(--space-02) var(--space-03);
    font-size: var(--font-14);
    cursor: pointer;
    margin: 0 var(--space-01);
  }
  .btn-icon:hover:not(:disabled) {
    background: var(--surface-2);
    color: var(--ink);
  }
  .btn-icon.ok:hover:not(:disabled) {
    background: rgba(35, 134, 54, 0.15);
    color: var(--gain);
    border-color: var(--gain);
  }
  .btn-icon.danger:hover:not(:disabled) {
    background: rgba(224, 86, 96, 0.15);
    color: var(--loss);
    border-color: var(--loss);
  }
  .btn-icon:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
  .no-results {
    padding: var(--space-07);
    text-align: center;
    color: var(--ink-soft);
  }
  .future-marker {
    display: inline-block;
    font-size: var(--font-12);
    padding: var(--space-01) var(--space-03);
    border-radius: var(--radius-sm);
    background: rgba(201, 168, 106, 0.15);
    color: var(--gold);
    border: 1px solid rgba(201, 168, 106, 0.3);
    margin-left: var(--space-03);
    vertical-align: middle;
  }
  .btn-cat-top {
    background: var(--surface-2);
    color: var(--ink);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    padding: var(--space-03) var(--space-04);
    font-size: var(--font-14);
    font-weight: 500;
    cursor: pointer;
    transition: background 0.15s;
  }
  .btn-cat-top:hover:not(:disabled) {
    background: var(--surface);
    border-color: var(--accent-defter);
  }
  .btn-cat-top:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .count-breakdown {
    font-size: var(--font-12);
    color: var(--ink-soft);
    margin-left: var(--space-02);
  }
  .checkbox-filter {
    justify-content: flex-end;
    padding-bottom: var(--space-02);
  }
  .toggle-label {
    display: flex;
    align-items: center;
    gap: var(--space-03);
    font-size: var(--font-14);
    color: var(--ink-soft);
    cursor: pointer;
    user-select: none;
  }
  .toggle-label input {
    cursor: pointer;
  }
  .future-accordion {
    background: var(--surface);
    border: 1px solid rgba(201, 168, 106, 0.35);
    border-radius: var(--radius-sm);
    overflow: hidden;
    transition: border-color 0.2s;
  }
  .future-accordion[open] {
    border-color: var(--accent-defter, #c9a86a);
  }
  .future-summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--space-04) var(--space-05);
    background: rgba(201, 168, 106, 0.08);
    cursor: pointer;
    user-select: none;
    list-style: none;
    font-size: var(--font-14);
  }
  .future-summary::-webkit-details-marker {
    display: none;
  }
  .summary-left {
    display: flex;
    align-items: center;
    gap: var(--space-03);
  }
  .chevron {
    font-size: var(--font-12);
    color: var(--accent-defter, #c9a86a);
    width: 1rem;
  }
  .summary-title {
    font-weight: 600;
    color: var(--ink);
  }
  .summary-badge {
    font-size: var(--font-12);
    background: rgba(201, 168, 106, 0.2);
    color: var(--gold, #c9a86a);
    padding: var(--space-01) var(--space-03);
    border-radius: var(--radius-md);
    font-weight: 500;
  }
  .summary-right {
    font-size: var(--font-14);
    color: var(--ink-soft);
  }
  .summary-right strong {
    color: var(--ink);
  }
  .future-table-wrap {
    border-top: 1px solid var(--hairline);
  }
  .future-table-wrap .table-container {
    border: none;
    border-radius: 0;
  }
  .no-past-notice {
    padding: var(--space-06);
    text-align: center;
    background: var(--surface);
    border: 1px dashed var(--hairline);
    border-radius: var(--radius-sm);
    color: var(--ink-soft);
    font-size: var(--font-14);
  }
  .cat-modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 1000;
    padding: var(--space-05);
  }
  .cat-modal-dialog {
    background: var(--surface);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-md);
    padding: var(--space-05);
    max-width: 480px;
    width: 100%;
    box-shadow: 0 10px 25px rgba(0, 0, 0, 0.3);
  }
  .num {
    font-family: var(--font-num);
    font-variant-numeric: tabular-nums;
  }
</style>
