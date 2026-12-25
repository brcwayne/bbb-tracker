<script lang="ts">
  import type { Writable } from 'svelte/store'
  import type { Dataset, PersonalTx, RecurringRule } from '../../lib/data/types'
  import type { AppState } from '../../lib/data/store'
  import type { DataSource } from '../../lib/data/source'
  import { appendRecord, appendRecords, updateRecord, deleteRecords, writeMultiAndCommit, load } from '../../lib/data/store'
  import { ConflictError } from '../../lib/data/drive'
  import { materialize } from '../../lib/data/recurring'
  import { newRecurringRuleId } from '../../lib/data/ids'
  import { tryFmt, usd, fmtCurrency, todayLocalIso } from '../../lib/format'
  import { settings, toTry, levhaModu } from '../../lib/settings.svelte'
  import Kapak from '../../lib/v3/Kapak.svelte'
  import Odemeler from '../../lib/v3/Odemeler.svelte'
  import { yaklasanOdemeler } from '../../lib/v3/ozet'
  import EmptyState from '../../lib/ui/EmptyState.svelte'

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

  const isDrive = $derived(Boolean(source?.save))
  const rules = $derived<RecurringRule[]>(dataset?.recurringRules ?? [])
  const categories = $derived(dataset?.categories ?? [])
  const accounts = $derived((dataset?.personalAccounts ?? []).filter((a) => a.aktif !== false))
  const people = $derived((dataset?.people ?? []).filter((p) => p.aktif !== false))
  const catName = (kod: string) => categories.find((c) => c.kod === kod)?.ad ?? kod
  const personName = (kod: string) => (dataset?.people ?? []).find((p) => p.kod === kod)?.ad ?? kod
  const showSahip = $derived(new Set(rules.map((r) => r.sahip).filter(Boolean)).size >= 2)

  let showAdd = $state(false)
  let tur = $state<'GIDER' | 'GELIR'>('GIDER')
  let aciklama = $state('')
  let tutar = $state('')
  let paraBirimi = $state<'TRY' | 'USD' | 'EUR'>('TRY')
  let kategori = $state('')
  let hesap = $state('')
  let sahip = $state('')
  let gunOfMonth = $state('1')
  let baslangicTarihi = $state(todayLocalIso())

  const filteredCategories = $derived(categories.filter((c) => c.tur === tur && c.aktif !== false))

  $effect(() => {
    if (!kategori && filteredCategories.length > 0) {
      kategori = filteredCategories[0].kod
    } else if (kategori && !filteredCategories.some((c) => c.kod === kategori) && filteredCategories.length > 0) {
      kategori = filteredCategories[0].kod
    }
  })

  $effect(() => {
    if (!hesap && accounts.length > 0) {
      hesap = accounts[0].kod
    }
  })

  $effect(() => {
    if (!sahip && people.length > 0) {
      sahip = people[0].kod
    }
  })

  const pendingMaterializedRows = $derived(
    materialize(rules, dataset?.personalTx ?? [], todayLocalIso()),
  )
  let materializing = $state(false)

  async function materializePending() {
    if (!store || !source || !dataset || pendingMaterializedRows.length === 0) return
    materializing = true
    error = null
    try {
      await appendRecords(store, source, 'personal_tx', pendingMaterializedRows)
    } catch (e: any) {
      if (e instanceof ConflictError || e?.name === 'ConflictError') {
        if (store && source) {
          try {
            await load(store, source)
          } catch {}
        }
        error = 'Bu dosya başka bir yerden değişti, sayfa yenilendi — tekrar dene.'
      } else {
        error = e instanceof Error ? e.message : String(e)
      }
    } finally {
      materializing = false
    }
  }

  let saving = $state(false)
  let error = $state<string | null>(null)
  let actionError = $state<string | null>(null)

  async function addRule() {
    if (!store || !source || !dataset) return
    error = null
    const num = Number(tutar)
    const gun = Number(gunOfMonth)
    if (!tutar || isNaN(num) || num <= 0) {
      error = 'Geçerli bir tutar girilmeli.'
      return
    }
    if (!aciklama.trim()) {
      error = 'Açıklama girilmeli.'
      return
    }
    if (!kategori) {
      error = 'Kategori seçilmeli.'
      return
    }
    if (!hesap) {
      error = 'Hesap seçilmeli.'
      return
    }
    if (!sahip) {
      error = 'Sahip seçilmeli.'
      return
    }
    if (!gun || gun < 1 || gun > 31) {
      error = 'Ayın günü 1-31 arasında olmalı.'
      return
    }
    saving = true
    try {
      const rule: RecurringRule = {
        id: newRecurringRuleId(),
        tur,
        aciklama: aciklama.trim(),
        kategori,
        hesap,
        sahip,
        paraBirimi,
        tutar: num,
        gunOfMonth: gun,
        baslangicTarihi,
        bitisTarihi: null,
        aktif: true,
        olusturulma: new Date().toISOString(),
        kaynak: 'manual',
      }
      const today = todayLocalIso()
      const newRows = materialize([rule], dataset.personalTx ?? [], today).map((r) => {
        if (r.tarih <= today) {
          return { ...r, durum: undefined }
        }
        return r
      })
      await writeMultiAndCommit(store, source, [
        {
          file: 'recurring_rules',
          build: (current) => [...(current as RecurringRule[]), rule],
        },
        {
          file: 'personal_tx',
          build: (current) => [...(current as PersonalTx[]), ...newRows],
        },
      ])
      showAdd = false
      aciklama = ''
      tutar = ''
    } catch (e: any) {
      if (e instanceof ConflictError || e?.name === 'ConflictError') {
        if (store && source) {
          try {
            await load(store, source)
          } catch {}
        }
        error = 'Bu dosya başka bir yerden değişti, sayfa yenilendi — tekrar dene.'
      } else {
        error = e instanceof Error ? e.message : String(e)
      }
    } finally {
      saving = false
    }
  }

  async function toggleAktif(rule: RecurringRule) {
    if (!store || !source) return
    actionError = null
    const duruyor = rule.aktif // durduruluyor mu (true → false geçişi)
    try {
      if (duruyor) {
        await writeMultiAndCommit(store, source, [
          {
            file: 'recurring_rules',
            build: (current) =>
              (current as RecurringRule[]).map((r) =>
                r.id === rule.id ? { ...r, aktif: false } : r,
              ),
          },
          {
            file: 'personal_tx',
            build: (current) =>
              (current as PersonalTx[]).filter(
                (r) => !(r.tekrarKuralId === rule.id && r.durum === 'planlandi'),
              ),
          },
        ])
      } else {
        await updateRecord<RecurringRule>(
          store,
          source,
          'recurring_rules',
          (r) => r.id === rule.id,
          { ...rule, aktif: true },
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
      actionError = e instanceof Error ? e.message : String(e)
    }
  }
  function ruleFrequencyText(r: RecurringRule) {
    let freq = ''
    if (r.periyot === 'GUN') freq = 'her gün'
    else if (r.periyot === 'HAFTA') freq = 'her hafta'
    else if (r.periyot === 'YIL') freq = 'her yıl'
    else freq = `her ayın ${r.gunOfMonth}'i`

    if (r.toplamTekrar) {
      freq += ` · Toplam ${r.toplamTekrar} kez`
    }
    return freq
  }
</script>

<div class="tekrarlar-container">
  {#if error}
    <div class="alert-error">{error}</div>
  {/if}
  {#if actionError}
    <div class="alert-error">{actionError}</div>
  {/if}

  {#if levhaModu()}
    {@const hepsi = yaklasanOdemeler(dataset?.personalTx ?? [], today)}
    {@const sirada = hepsi.filter((r) => r.tarih >= today)}
    <Kapak
      baslik="Önümüzdeki 30 günde planlı ödemen"
      buyuk={tryFmt(sirada.reduce((t, r) => t + toTry(r.tutar, r.paraBirimi), 0))}
      alt={sirada.length ? `${sirada.length} ödeme` : 'Planlanmış ödeme yok'}
    />
    <Odemeler
      {today}
      baslik="Sırayla"
      odemeler={hepsi.map((r) => ({
        key: r.id,
        ad: r.aciklama || catName(r.kategori),
        alt: `${catName(r.kategori)} · ${accounts.find((a) => a.kod === r.hesap)?.ad ?? r.hesap}`,
        tarih: r.tarih,
        tutar: fmtCurrency(r.tutar, r.paraBirimi),
      }))}
    />
  {/if}

  <div class="header-row">
    <h2>Tekrarlayan İşlemler</h2>
    <div class="header-actions">
      {#if pendingMaterializedRows.length > 0}
        <button
          type="button"
          class="btn-secondary"
          disabled={!isDrive || materializing}
          onclick={materializePending}
        >
          {materializing ? 'İşleniyor…' : `Planlananları Oluştur (${pendingMaterializedRows.length})`}
        </button>
      {/if}
      <button type="button" class="btn-primary" disabled={!isDrive} onclick={() => (showAdd = !showAdd)}>
        {showAdd ? 'Vazgeç' : '+ Yeni Ekle'}
      </button>
    </div>
  </div>

  {#if showAdd}
    <form class="add-form" onsubmit={(e) => { e.preventDefault(); addRule(); }}>
      <div class="row">
        <div class="field">
          <label for="tk-tur">Tür</label>
          <select id="tk-tur" bind:value={tur}>
            <option value="GIDER">Gider</option>
            <option value="GELIR">Gelir</option>
          </select>
        </div>
        <div class="field flex-2">
          <label for="tk-aciklama">Açıklama</label>
          <input id="tk-aciklama" type="text" placeholder="Örn: Netflix" bind:value={aciklama} />
        </div>
      </div>
      <div class="row">
        <div class="field">
          <label for="tk-tutar">Tutar</label>
          <input id="tk-tutar" type="number" step="0.01" bind:value={tutar} />
        </div>
        <div class="field">
          <label for="tk-para">Para Birimi</label>
          <select id="tk-para" bind:value={paraBirimi}>
            <option value="TRY">TRY</option>
            <option value="USD">USD</option>
            <option value="EUR">EUR</option>
          </select>
        </div>
        <div class="field">
          <label for="tk-gun">Ayın Günü</label>
          <input id="tk-gun" type="number" min="1" max="31" bind:value={gunOfMonth} />
        </div>
      </div>
      <div class="row">
        <div class="field">
          <label for="tk-kategori">Kategori</label>
          <select id="tk-kategori" bind:value={kategori}>
            {#each filteredCategories as c}
              <option value={c.kod}>{c.ad}</option>
            {/each}
          </select>
        </div>
        <div class="field">
          <label for="tk-hesap">Hesap</label>
          <select id="tk-hesap" bind:value={hesap}>
            {#each accounts as a}
              <option value={a.kod}>{a.ad}</option>
            {/each}
          </select>
        </div>
        <div class="field">
          <label for="tk-sahip">Sahip</label>
          <select id="tk-sahip" bind:value={sahip}>
            {#each people as p}
              <option value={p.kod}>{p.ad}</option>
            {/each}
          </select>
        </div>
      </div>
      <div class="row">
        <div class="field">
          <label for="tk-baslangic">Başlangıç Tarihi</label>
          <input id="tk-baslangic" type="date" bind:value={baslangicTarihi} />
        </div>
      </div>
      <div class="actions">
        <button type="submit" class="btn-primary" disabled={saving}>
          {saving ? 'Kaydediliyor…' : 'Kaydet'}
        </button>
      </div>
    </form>
  {/if}

  {#if rules.length === 0}
    <EmptyState title="Henüz tekrarlayan işlem yok" detail="Maaş veya abonelik gibi her ay tekrar eden kayıtları buradan tanımlayın." />
  {:else}
    <ul class="rule-list">
      {#each rules as r (r.id)}
        <li class="rule-row" class:pasif={!r.aktif}>
          <div class="rule-main">
            <strong>{r.aciklama}</strong>
            <span class="rule-sub">{catName(r.kategori)} · {ruleFrequencyText(r)}{#if showSahip} · {personName(r.sahip)}{/if}</span>
          </div>
          <div class="rule-amount num">
            {fmtCurrency(r.tutar, r.paraBirimi)}
          </div>
          <button
            type="button"
            class="btn-icon"
            title={r.aktif ? 'Durdur' : 'Devam Ettir'}
            disabled={!isDrive}
            onclick={() => toggleAktif(r)}
          >
            {r.aktif ? '⏸' : '▶'}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .tekrarlar-container {
    padding: var(--space-05) var(--space-05);
    max-width: 700px;
    margin: 0 auto;
  }
  .header-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: var(--space-05);
  }
  .header-actions {
    display: flex;
    gap: var(--space-03);
    align-items: center;
  }
  .btn-secondary {
    background: var(--surface-2);
    color: var(--ink);
    border: 1px solid var(--hairline);
    padding: var(--space-03) var(--space-04);
    border-radius: var(--radius-sm);
    font-size: var(--font-14);
    cursor: pointer;
    font-weight: 500;
  }
  .btn-secondary:hover:not(:disabled) {
    background: var(--surface);
  }
  .btn-secondary:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .add-form {
    background: var(--surface);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-md);
    padding: var(--space-05);
    margin-bottom: var(--space-05);
    display: flex;
    flex-direction: column;
    gap: var(--space-04);
  }
  .row {
    display: flex;
    gap: var(--space-04);
    flex-wrap: wrap;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: var(--space-02);
    flex: 1;
    min-width: 120px;
  }
  .flex-2 {
    flex: 2;
  }
  .rule-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-03);
  }
  .rule-row {
    display: flex;
    align-items: center;
    gap: var(--space-04);
    background: var(--surface);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-md);
    padding: var(--space-03) var(--space-05);
  }
  .rule-row.pasif {
    opacity: 0.5;
  }
  .rule-main {
    flex: 1;
    display: flex;
    flex-direction: column;
  }
  .rule-sub {
    font-size: var(--font-12);
    color: var(--ink-soft);
  }
  .rule-amount {
    font-weight: 600;
  }
  .num {
    font-family: var(--font-num);
    font-variant-numeric: tabular-nums;
  }
  .alert-error {
    background: rgba(224, 86, 96, 0.12);
    color: var(--loss);
    border: 1px solid var(--loss);
    border-radius: var(--radius-sm);
    padding: var(--space-03) var(--space-04);
    margin-bottom: var(--space-04);
  }

  .btn-primary {
    background: #238636;
    color: #ffffff;
    border: 1px solid rgba(240, 246, 252, 0.1);
    padding: var(--space-03) var(--space-05);
    border-radius: var(--radius-sm);
    font-size: var(--font-14);
    font-weight: 500;
    cursor: pointer;
  }
  .btn-primary:hover:not(:disabled) {
    background: #2ea043;
  }
  .btn-primary:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .btn-icon {
    background: transparent;
    border: 0;
    color: var(--ink-soft);
    padding: var(--space-02) var(--space-02);
    font-size: var(--font-14);
    cursor: pointer;
    border-radius: var(--radius-sm);
    transition: background 0.15s ease, color 0.15s ease;
  }
  .btn-icon:hover:not(:disabled) {
    background: var(--surface-2);
    color: var(--ink);
  }
  .btn-icon:disabled {
    opacity: 0.3;
    cursor: not-allowed;
  }
</style>
