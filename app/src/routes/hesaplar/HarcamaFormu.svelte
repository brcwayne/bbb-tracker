<script lang="ts">
  import type { Writable } from 'svelte/store'
  import type { Dataset, PersonalTx, RecurringRule, PaymentPlan, Category, RecurrencePeriod } from '../../lib/data/types'
  import type { AppState } from '../../lib/data/store'
  import type { DataSource } from '../../lib/data/source'
  import { appendRecord, appendRecords, updateRecord, updateRecords, writeMultiAndCommit, load } from '../../lib/data/store'
  import { ConflictError } from '../../lib/data/drive'
  import { tryFmt, usd, fmtCurrency, todayLocalIso } from '../../lib/format'
  import { newPersonalId, newRecurringRuleId, newPaymentPlanId } from '../../lib/data/ids'
  import { materialize, getOccurrenceDate } from '../../lib/data/recurring'
  import { splitInstalments, instalmentDates } from '../../lib/data/personal'
  import KategoriFormu from './KategoriFormu.svelte'
  import KisiFormu from './KisiFormu.svelte'

  let {
    dataset,
    source,
    store,
    onSaved,
    onCancel,
    editing,
    hesap: hesapOn,
    tarih: tarihOn,
    hesapKilitli = false,
  }: {
    dataset: Dataset
    source?: DataSource
    store?: Writable<AppState>
    onSaved: () => void
    onCancel?: () => void
    editing?: PersonalTx
    hesap?: string
    tarih?: string
    hesapKilitli?: boolean
  } = $props()

  let tur = $state<'GIDER' | 'GELIR'>(editing?.tur === 'GELIR' ? 'GELIR' : 'GIDER')
  let tarih = $state(editing?.tarih ?? tarihOn ?? todayLocalIso())
  let tutar = $state(editing ? String(editing.tutar) : '')
  let paraBirimi = $state<'TRY' | 'USD' | 'EUR'>((editing?.paraBirimi as any) ?? 'TRY')
  let kategori = $state(editing?.kategori ?? '')
  let hesap = $state(editing?.hesap ?? hesapOn ?? '')
  let sahip = $state(editing?.sahip ?? '')
  let aciklama = $state(editing?.aciklama ?? '')
  let notText = $state(editing?.not ?? '')
  let tekrarla = $state(false)
  let tekrarPeriyot = $state<RecurrencePeriod>('AY')
  let tekrarSayisi = $state<string>('suresiz')
  let taksitli = $state(false)
  let taksitSayisi = $state(3)
  let showCategoryModal = $state(false)
  let showPersonModal = $state(false)

  let step = $state<'form' | 'confirm'>('form')
  let error = $state<string | null>(null)
  let saving = $state(false)

  type ApplyScope = 'single' | 'future'
  let applyScope = $state<ApplyScope>('single')

  const isRecurringEdit = $derived(Boolean(editing?.tekrarKuralId))
  const isInstalment = $derived(Boolean(editing?.taksitPlaniId))

  const isPlannedEdit = $derived(
    isRecurringEdit && editing?.durum === 'planlandi',
  )

  const anyRelevantFieldsChanged = $derived(
    editing ? (
      Number(tutar) !== editing.tutar ||
      paraBirimi !== editing.paraBirimi ||
      kategori !== editing.kategori ||
      hesap !== editing.hesap ||
      sahip !== editing.sahip ||
      aciklama.trim() !== editing.aciklama.trim()
    ) : false
  )

  const showScopeSelector = $derived(
    (isRecurringEdit || isInstalment) && anyRelevantFieldsChanged
  )

  // Geriye dönük uyumluluk için (testler ve eski referanslar)
  const plannedFieldsChanged = $derived(showScopeSelector)

  const tekrarSummary = $derived.by(() => {
    if (!tekrarla || editing) return null
    const periyotMap: Record<RecurrencePeriod, string> = {
      GUN: 'gün',
      HAFTA: 'hafta',
      AY: 'ay',
      YIL: 'yıl',
    }
    const pLabel = periyotMap[tekrarPeriyot]
    const gun = parseInt(tarih.split('-')[2], 10) || 1

    if (tekrarSayisi === 'suresiz') {
      if (tekrarPeriyot === 'AY') return `Her ayın ${gun}'i (Süresiz · Önümüzdeki 12 ay planlanır)`
      if (tekrarPeriyot === 'GUN') return `Her gün (Süresiz · Önümüzdeki 30 gün planlanır)`
      if (tekrarPeriyot === 'HAFTA') return `Her hafta (Süresiz · Önümüzdeki 12 hafta planlanır)`
      return `Her yıl (Süresiz · Önümüzdeki 5 yıl planlanır)`
    }

    const n = Number(tekrarSayisi)
    if (n === 1) {
      return `Her ${pLabel} · Toplam 1 işlem (Yalnızca bu kayıt, planlı tekrar oluşturulmaz)`
    }

    const bitis = getOccurrenceDate(tarih, tekrarPeriyot, n - 1, gun)
    return `Her ${pLabel} · Toplam ${n} işlem (1 asıl + ${n - 1} planlı tekrar · Son: ${bitis})`
  })

  const taksitPreview = $derived.by(() => {
    if (!taksitli || !tutar || tur !== 'GIDER') return null
    const num = Number(tutar)
    if (isNaN(num) || num <= 0 || taksitSayisi < 2) return null
    try {
      const amounts = splitInstalments(num, taksitSayisi)
      const dates = instalmentDates(tarih, taksitSayisi)
      return {
        amounts,
        dates,
        ilkTaksit: amounts[0],
        sonTaksit: amounts[amounts.length - 1],
        bitisTarih: dates[dates.length - 1],
      }
    } catch {
      return null
    }
  })

  const liveDataset = $derived(store && $store?.dataset ? $store.dataset : dataset)
  const allCategories = $derived(liveDataset?.categories ?? [])
  const filteredCategories = $derived(allCategories.filter((c) => c.tur === tur && c.aktif !== false))

  const accounts = $derived(
    (liveDataset?.personalAccounts ?? []).filter((a) => a.aktif !== false),
  )
  const people = $derived((liveDataset?.people ?? []).filter((p) => p.aktif !== false))

  // Set default category, account, owner if not set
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

  // Auto-sync currency from account when creating a new transaction
  $effect(() => {
    if (hesap && !editing) {
      const a = accounts.find((x) => x.kod === hesap)
      if (a && a.paraBirimi) {
        paraBirimi = a.paraBirimi as 'TRY' | 'USD' | 'EUR'
      }
    }
  })

  $effect(() => {
    if (!sahip && people.length > 0) {
      sahip = people[0].kod
    }
  })

  function review() {
    error = null
    const num = Number(tutar)
    if (!tutar || isNaN(num) || num <= 0) {
      error = 'Geçerli bir tutar girilmeli.'
      return
    }
    if (!aciklama.trim()) {
      error = 'Açıklama girilmeli.'
      return
    }
    if (!tarih) {
      error = 'Tarih girilmeli.'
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
    if (taksitli && !editing && tur === 'GIDER') {
      if (isNaN(taksitSayisi) || taksitSayisi < 2) {
        error = 'Taksit sayısı en az 2 olmalı.'
        return
      }
    }
    step = 'confirm'
  }

  async function confirmSave() {
    if (!source || !store) return
    saving = true
    error = null
    try {
      if (editing) {
        const patch: PersonalTx = {
          ...editing,
          tarih,
          tur,
          tutar: Number(tutar),
          paraBirimi,
          kategori,
          aciklama: aciklama.trim(),
          hesap,
          sahip,
          not: notText.trim(),
        }
        await updateRecord<PersonalTx>(store, source, 'personal_tx', (r) => r.id === editing!.id, patch, {
          allowKaynak: ['telegram', 'manual'],
        })
        if (showScopeSelector && applyScope === 'future' && dataset) {
          if (isRecurringEdit) {
            const rule = (dataset.recurringRules ?? []).find((r) => r.id === editing!.tekrarKuralId)
            if (rule) {
              await updateRecord(
                store, source, 'recurring_rules',
                (r: any) => r.id === rule.id,
                { ...rule, tutar: Number(tutar), paraBirimi, kategori, hesap, sahip, aciklama: aciklama.trim() },
                { allowKaynak: ['telegram', 'manual'] },
              )
            }
            await updateRecords<PersonalTx>(
              store, source, 'personal_tx',
              (r) =>
                r.id !== editing!.id &&
                r.tekrarKuralId === editing!.tekrarKuralId &&
                r.durum === 'planlandi' &&
                r.tarih >= editing!.tarih,
              (r) => ({ ...r, tutar: Number(tutar), paraBirimi, kategori, hesap, sahip, aciklama: aciklama.trim() }),
              { allowKaynak: ['telegram', 'manual'] },
            )
          } else if (isInstalment) {
            const currentTaksitNo = editing!.taksitNo ?? 1
            await updateRecords<PersonalTx>(
              store, source, 'personal_tx',
              (r) =>
                r.id !== editing!.id &&
                r.taksitPlaniId === editing!.taksitPlaniId &&
                (r.taksitNo ?? 0) >= currentTaksitNo,
              (r) => ({ ...r, tutar: Number(tutar), paraBirimi, sahip, kategori, hesap, aciklama: aciklama.trim() }),
              { allowKaynak: ['telegram', 'manual'] },
            )
            const plan = (dataset.paymentPlans ?? []).find((p) => p.id === editing!.taksitPlaniId)
            if (plan) {
              const planTxs = (dataset.personalTx ?? [])
                .filter((r) => r.taksitPlaniId === editing!.taksitPlaniId)
                .map((r) => {
                  if (r.id === editing!.id || (r.taksitNo ?? 0) >= currentTaksitNo) {
                    return { ...r, tutar: Number(tutar), paraBirimi }
                  }
                  return r
                })
              const recalculatedToplam = planTxs.length > 0
                ? planTxs.reduce((sum, r) => sum + r.tutar, 0)
                : Number(tutar) * (plan.taksitSayisi || 1)

              await updateRecord(
                store, source, 'payment_plans',
                (p: any) => p.id === plan.id,
                {
                  ...plan,
                  sahip,
                  kategori,
                  hesap,
                  aciklama: aciklama.trim(),
                  toplamTutar: recalculatedToplam,
                  taksitTutari: Number(tutar),
                  sonTaksitTutari: Number(tutar),
                  paraBirimi,
                },
                { allowKaynak: ['telegram', 'manual'] },
              )
            }
          }
        }
      } else if (taksitli && tur === 'GIDER') {
        const num = Number(tutar)
        const planId = newPaymentPlanId()
        const amounts = splitInstalments(num, taksitSayisi)
        const dates = instalmentDates(tarih, taksitSayisi)
        const plan: PaymentPlan = {
          id: planId,
          alisTarihi: tarih,
          aciklama: aciklama.trim(),
          toplamTutar: num,
          paraBirimi,
          taksitSayisi,
          taksitTutari: amounts[0],
          sonTaksitTutari: amounts[amounts.length - 1],
          kategori,
          hesap,
          sahip,
          durum: 'AKTIF',
          kaynak: 'manual',
          olusturulma: new Date().toISOString(),
        }

        const rows: PersonalTx[] = dates.map((d, idx) => ({
          id: newPersonalId(),
          tarih: d,
          tur: 'GIDER',
          tutar: amounts[idx],
          paraBirimi,
          kategori,
          aciklama: aciklama.trim(),
          hesap,
          sahip,
          taksitPlaniId: planId,
          taksitNo: idx + 1,
          taksitToplam: taksitSayisi,
          not: notText.trim(),
          kaynak: 'manual',
          olusturulma: new Date().toISOString(),
        }))

        await writeMultiAndCommit(store, source, [
          {
            file: 'payment_plans',
            build: (current) => [...(current as PaymentPlan[]), plan],
          },
          {
            file: 'personal_tx',
            build: (current) => [...(current as PersonalTx[]), ...rows],
          },
        ])
      } else {
        const ruleId = tekrarla ? newRecurringRuleId() : null
        const newRecord: PersonalTx = {
          id: newPersonalId(),
          tarih,
          tur,
          tutar: Number(tutar),
          paraBirimi,
          kategori,
          aciklama: aciklama.trim(),
          hesap,
          sahip,
          taksitPlaniId: null,
          taksitNo: null,
          taksitToplam: null,
          not: notText.trim(),
          kaynak: 'manual',
          olusturulma: new Date().toISOString(),
          ...(ruleId ? { tekrarKuralId: ruleId } : {}),
        }
        if (tekrarla && ruleId) {
          const gunOfMonth = parseInt(tarih.split('-')[2], 10) || 1
          const isSuresiz = tekrarSayisi === 'suresiz'
          const numTekrar = isSuresiz ? null : Number(tekrarSayisi)
          const bitisTarihi = (numTekrar && numTekrar > 1)
            ? getOccurrenceDate(tarih, tekrarPeriyot, numTekrar - 1, gunOfMonth)
            : (numTekrar === 1 ? tarih : null)

          const rule: RecurringRule = {
            id: ruleId,
            tur,
            aciklama: aciklama.trim(),
            kategori,
            hesap,
            sahip,
            paraBirimi,
            tutar: Number(tutar),
            gunOfMonth,
            baslangicTarihi: tarih,
            bitisTarihi,
            aktif: true,
            olusturulma: new Date().toISOString(),
            kaynak: 'manual',
            periyot: tekrarPeriyot,
            toplamTekrar: numTekrar,
          }

          const allTx = [...(dataset?.personalTx ?? []), newRecord]
          const futureRows = materialize([rule], allTx, todayLocalIso(), 12)
          const txToAppend = [newRecord, ...futureRows]
          await writeMultiAndCommit(store, source, [
            {
              file: 'recurring_rules',
              build: (current) => [...(current as RecurringRule[]), rule],
            },
            {
              file: 'personal_tx',
              build: (current) => [...(current as PersonalTx[]), ...txToAppend],
            },
          ])
        } else {
          await appendRecord<PersonalTx>(store, source, 'personal_tx', newRecord)
        }
      }
      onSaved()
    } catch (e: any) {
      if (e instanceof ConflictError || e?.name === 'ConflictError') {
        if (store && source) {
          try {
            await load(store, source)
          } catch {}
        }
        error = 'Bu dosya başka bir yerden değişti, sayfa yenilendi — düzenlemeyi tekrar yapar mısın?'
      } else {
        error = e instanceof Error ? e.message : String(e)
      }
    } finally {
      saving = false
    }
  }
</script>

<div class="form-container">
  <div class="form-header">
    <h3>{editing ? 'Harcama Kaydını Düzenle' : 'Yeni Harcama Ekle'}</h3>
    {#if onCancel}
      <button type="button" class="btn-ghost" onclick={onCancel}>✕</button>
    {/if}
  </div>

  {#if error}
    <div class="alert-error">{error}</div>
  {/if}

  {#if step === 'form'}
    <form onsubmit={(e) => { e.preventDefault(); review(); }}>
      <div class="row">
        <div class="field">
          <label for="hf-tur">Tür</label>
          <select id="hf-tur" aria-label="Tür" bind:value={tur}>
            <option value="GIDER">Gider</option>
            <option value="GELIR">Gelir</option>
          </select>
        </div>

        <div class="field">
          <label for="hf-tarih">Tarih</label>
          <input id="hf-tarih" aria-label="Tarih" type="date" bind:value={tarih} />
        </div>
      </div>

      <div class="row">
        <div class="field flex-2">
          <label for="hf-tutar">Tutar</label>
          <input
            id="hf-tutar"
            aria-label="Tutar"
            type="number"
            step="0.01"
            placeholder="0.00"
            bind:value={tutar}
          />
        </div>

        <div class="field flex-1">
          <label for="hf-para-birimi">Para Birimi</label>
          <select id="hf-para-birimi" aria-label="Para Birimi" bind:value={paraBirimi}>
            <option value="TRY">TRY (₺)</option>
            <option value="USD">USD ($)</option>
            <option value="EUR">EUR (€)</option>
          </select>
        </div>
      </div>

      <div class="row">
        <div class="field flex-1">
          <div class="field-label-row">
            <label for="hf-kategori">Kategori</label>
            <button
              type="button"
              class="btn-cat-add"
              onclick={() => (showCategoryModal = true)}
              title="Yeni kategori ekle"
            >
              + Yeni
            </button>
          </div>
          <select
            id="hf-kategori"
            aria-label="Kategori"
            bind:value={kategori}
            onchange={(e) => {
              if ((e.target as HTMLSelectElement).value === '__yeni__') {
                showCategoryModal = true
                kategori = filteredCategories[0]?.kod ?? ''
              }
            }}
          >
            {#each filteredCategories as c}
              <option value={c.kod}>{c.ad}</option>
            {/each}
            <option value="__yeni__">+ Yeni Kategori Ekle...</option>
          </select>
        </div>

        <div class="field flex-1">
          <label for="hf-hesap">Hesap</label>
          <select id="hf-hesap" aria-label="Hesap" bind:value={hesap} disabled={hesapKilitli && !editing}>
            {#each accounts as a}
              <option value={a.kod}>{a.ad} ({a.kod})</option>
            {/each}
          </select>
        </div>

        <div class="field flex-1">
          <div class="field-label-row">
            <label for="hf-sahip">Sahip</label>
            <button
              type="button"
              class="btn-text-link"
              onclick={() => (showPersonModal = true)}
              title="Yeni kişi ekle"
            >
              + Yeni
            </button>
          </div>
          <select
            id="hf-sahip"
            aria-label="Sahip"
            bind:value={sahip}
            onchange={(e) => {
              if ((e.target as HTMLSelectElement).value === '__yeni__') {
                showPersonModal = true
                sahip = people[0]?.kod ?? ''
              }
            }}
          >
            {#each people as p}
              <option value={p.kod}>{p.ad}</option>
            {/each}
            <option value="__yeni__">+ Yeni Kişi Ekle...</option>
          </select>
        </div>
      </div>

      <div class="field">
        <label for="hf-aciklama">Açıklama</label>
        <input
          id="hf-aciklama"
          aria-label="Açıklama"
          type="text"
          placeholder="Örn: Market alışverişi"
          bind:value={aciklama}
        />
      </div>

      <div class="field">
        <label for="hf-not">Not (İsteğe bağlı)</label>
        <input
          id="hf-not"
          aria-label="Not"
          type="text"
          placeholder="İsteğe bağlı not..."
          bind:value={notText}
        />
      </div>

      {#if isInstalment}
        <div class="plan-box">
          <span class="badge">Taksitli Plan</span>
          <span>Taksit: <strong>{editing?.taksitNo}/{editing?.taksitToplam}</strong> (Plan bağı değiştirilemez)</span>
        </div>
      {/if}

      {#if !editing && tur === 'GIDER'}
        <div class="taksit-card">
          <div class="checkbox-field">
            <label class="checkbox-label" for="hf-taksitli">
              <input
                id="hf-taksitli"
                type="checkbox"
                aria-label="Taksitli işlem"
                bind:checked={taksitli}
                onchange={() => { if (taksitli) tekrarla = false; }}
              />
              <span class="font-medium">💳 Taksitli Harcama Yap</span>
            </label>
          </div>

          {#if taksitli}
            <div class="taksit-row">
              <div class="field flex-1">
                <label for="hf-taksit-sayisi">Taksit Sayısı</label>
                <select id="hf-taksit-sayisi" aria-label="Taksit Sayısı" bind:value={taksitSayisi}>
                  <option value={2}>2 Taksit</option>
                  <option value={3}>3 Taksit</option>
                  <option value={4}>4 Taksit</option>
                  <option value={5}>5 Taksit</option>
                  <option value={6}>6 Taksit</option>
                  <option value={8}>8 Taksit</option>
                  <option value={9}>9 Taksit</option>
                  <option value={10}>10 Taksit</option>
                  <option value={12}>12 Taksit</option>
                  <option value={18}>18 Taksit</option>
                  <option value={24}>24 Taksit</option>
                  <option value={36}>36 Taksit</option>
                </select>
              </div>

              {#if taksitPreview}
                <div class="taksit-preview-box">
                  <div class="taksit-preview-main">
                    <span>Aylık:</span>
                    <strong class="num">{fmtCurrency(taksitPreview.ilkTaksit, paraBirimi)}</strong>
                  </div>
                  {#if taksitPreview.sonTaksit !== taksitPreview.ilkTaksit}
                    <div class="taksit-preview-sub">
                      (Son taksit: {fmtCurrency(taksitPreview.sonTaksit, paraBirimi)})
                    </div>
                  {/if}
                  <div class="taksit-preview-dates">
                    🗓 {tarih} → {taksitPreview.bitisTarih} ({taksitSayisi} ay)
                  </div>
                </div>
              {/if}
            </div>
          {/if}
        </div>
      {/if}

      {#if !editing && !taksitli}
        <div class="checkbox-field">
          <label class="checkbox-label" for="hf-tekrarla">
            <input
              id="hf-tekrarla"
              type="checkbox"
              aria-label="Her ay tekrarla"
              bind:checked={tekrarla}
              onchange={() => { if (tekrarla) taksitli = false; }}
            />
            <span>Tekrarlayan işlem</span>
          </label>
        </div>

        {#if tekrarla}
          <div class="tekrar-card">
            <div class="tekrar-phrase">
              <span class="tekrar-label font-medium">Her</span>
              <select
                id="hf-tekrar-periyot"
                class="tekrar-select"
                aria-label="Tekrar periyodu"
                bind:value={tekrarPeriyot}
              >
                <option value="GUN">gün</option>
                <option value="HAFTA">hafta</option>
                <option value="AY">ay</option>
                <option value="YIL">yıl</option>
              </select>
              <select
                id="hf-tekrar-sayisi"
                class="tekrar-select"
                aria-label="Tekrar sayısı"
                bind:value={tekrarSayisi}
              >
                <option value="suresiz">Süresiz (∞)</option>
                {#each Array.from({ length: 100 }, (_, i) => i + 1) as n}
                  <option value={String(n)}>{n}</option>
                {/each}
              </select>
              <span class="tekrar-label font-medium">kere tekrarla</span>
            </div>
            {#if tekrarSummary}
              <div class="tekrar-hint">{tekrarSummary}</div>
            {/if}
          </div>
        {/if}
      {/if}

      <div class="actions">
        {#if onCancel}
          <button type="button" class="btn-secondary" onclick={onCancel}>Vazgeç</button>
        {/if}
        <button type="submit" class="btn-primary">İncele</button>
      </div>
    </form>
  {:else}
    <div class="confirm-box">
      <p class="confirm-title">Lütfen bilgileri onaylayın:</p>
      <dl class="summary-list">
        <dt>Tür:</dt>
        <dd>{tur === 'GELIR' ? 'Gelir' : 'Gider'}</dd>
        <dt>Tarih:</dt>
        <dd>{tarih}</dd>
        <dt>Tutar:</dt>
        <dd class="num font-bold">
          {fmtCurrency(Number(tutar), paraBirimi)}
        </dd>
        <dt>Kategori:</dt>
        <dd>{allCategories.find((c) => c.kod === kategori)?.ad ?? kategori}</dd>
        <dt>Açıklama:</dt>
        <dd>{aciklama}</dd>
        <dt>Hesap / Sahip:</dt>
        <dd>{hesap} · {sahip}</dd>
        {#if isInstalment}
          <dt>Taksit:</dt>
          <dd>{editing?.taksitNo}/{editing?.taksitToplam}</dd>
        {/if}
        {#if taksitli && !editing}
          <dt>Ödeme Şekli:</dt>
          <dd>{taksitSayisi} Taksit ({fmtCurrency(taksitPreview?.ilkTaksit ?? 0, paraBirimi)} / ay)</dd>
          <dt>Taksit Planı:</dt>
          <dd>{tarih} - {taksitPreview?.bitisTarih} ({taksitSayisi} taksit kaydı oluşturulacak)</dd>
        {/if}
        {#if tekrarla && !editing}
          <dt>Tekrar:</dt>
          <dd>{tekrarSummary}</dd>
        {/if}
      </dl>

      {#if showScopeSelector}
        <div class="field scope-field">
          <label>
            <input type="radio" name="applyScope" value="single" bind:group={applyScope} />
            {isInstalment ? 'Sadece bu taksit' : 'Sadece bu kayıt'}
          </label>
          <label>
            <input type="radio" name="applyScope" value="future" bind:group={applyScope} />
            {isInstalment
              ? `Bundan sonraki tüm taksitler (${editing?.taksitNo}. taksit ve sonrası)`
              : 'Bundan sonraki tüm tekrarlar'}
          </label>
        </div>
      {/if}

      <div class="actions">
        <button type="button" class="btn-secondary" onclick={() => (step = 'form')} disabled={saving}>
          Geri Dön
        </button>
        <button
          type="button"
          class="btn-primary"
          onclick={confirmSave}
          disabled={saving}
        >
          {saving ? 'Kaydediliyor…' : editing ? 'Onayla ve Güncelle' : 'Onayla ve Kaydet'}
        </button>
      </div>
    </div>
  {/if}
</div>

{#if showCategoryModal}
  <div
    class="cat-modal-backdrop"
    role="presentation"
    onclick={() => (showCategoryModal = false)}
    onkeydown={(e) => { if (e.key === 'Escape') showCategoryModal = false; }}
  >
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <div
      class="cat-modal-dialog"
      role="dialog"
      aria-modal="true"
      tabindex="-1"
      onclick={(e) => e.stopPropagation()}
    >
      <KategoriFormu
        {dataset}
        {source}
        {store}
        varsayilanTur={tur}
        onSaved={(newCat) => {
          kategori = newCat.kod
          showCategoryModal = false
        }}
        onCancel={() => (showCategoryModal = false)}
      />
    </div>
  </div>
{/if}

{#if showPersonModal}
  <div
    class="cat-modal-backdrop"
    role="presentation"
    onclick={() => (showPersonModal = false)}
    onkeydown={(e) => { if (e.key === 'Escape') showPersonModal = false; }}
  >
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <div
      class="cat-modal-dialog"
      role="dialog"
      aria-modal="true"
      tabindex="-1"
      onclick={(e) => e.stopPropagation()}
    >
      <KisiFormu
        {dataset}
        {source}
        {store}
        onSaved={(newPerson) => {
          sahip = newPerson.kod
          showPersonModal = false
        }}
        onCancel={() => (showPersonModal = false)}
      />
    </div>
  </div>
{/if}

<style>
  .form-container {
    background: var(--surface);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-md);
    padding: var(--space-05) var(--space-06);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
  }
  .form-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: var(--space-05);
    border-bottom: 1px solid var(--hairline);
    padding-bottom: var(--space-03);
  }
  .form-header h3 {
    margin: 0;
    font-size: var(--font-16);
    color: var(--ink);
  }
  form {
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
    min-width: 140px;
  }
  .flex-1 {
    flex: 1;
  }
  .flex-2 {
    flex: 2;
  }
  label {
    font-size: var(--font-12);
    color: var(--ink-soft);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  input,
  select {
    background: var(--surface-2);
    color: var(--ink);
    border: 1px solid var(--hairline);
    padding: var(--space-03) var(--space-04);
    border-radius: var(--radius-sm);
    font-size: var(--font-14);
  }
  input:focus,
  select:focus {
    outline: 2px solid var(--accent-defter);
    outline-offset: 1px;
  }
  .plan-box {
    background: rgba(201, 168, 106, 0.1);
    border: 1px dashed rgba(201, 168, 106, 0.4);
    border-radius: var(--radius-sm);
    padding: var(--space-03) var(--space-04);
    display: flex;
    align-items: center;
    gap: var(--space-03);
    font-size: var(--font-14);
    color: var(--ink);
  }
  .badge {
    background: var(--gold);
    color: #121212;
    padding: var(--space-01) var(--space-03);
    border-radius: var(--radius-sm);
    font-size: var(--font-12);
    font-weight: 600;
  }
  .alert-error {
    background: rgba(224, 86, 96, 0.15);
    border: 1px solid var(--loss);
    color: var(--loss);
    padding: var(--space-03) var(--space-04);
    border-radius: var(--radius-sm);
    font-size: var(--font-14);
    margin-bottom: var(--space-04);
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-04);
    margin-top: var(--space-03);
  }
  .btn-primary {
    background: var(--accent-defter, #c9a86a);
    color: #121212;
    border: none;
    border-radius: var(--radius-sm);
    padding: var(--space-03) var(--space-05);
    font-size: var(--font-14);
    font-weight: 600;
    cursor: pointer;
  }
  .btn-secondary {
    background: var(--surface-2);
    color: var(--ink-soft);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    padding: var(--space-03) var(--space-04);
    font-size: var(--font-14);
    cursor: pointer;
  }
  .btn-ghost {
    background: none;
    border: none;
    color: var(--ink-soft);
    font-size: var(--font-18);
    cursor: pointer;
  }
  .confirm-box {
    display: flex;
    flex-direction: column;
    gap: var(--space-05);
  }
  .confirm-title {
    font-size: var(--font-16);
    font-weight: 600;
    color: var(--ink);
    margin: 0;
  }
  .summary-list {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: var(--space-03) var(--space-05);
    background: var(--surface-2);
    padding: var(--space-04) var(--space-05);
    border-radius: var(--radius-sm);
    font-size: var(--font-14);
  }
  .summary-list dt {
    color: var(--ink-soft);
  }
  .summary-list dd {
    margin: 0;
    color: var(--ink);
  }
  .font-bold {
    font-weight: 600;
  }
  .num {
    font-family: var(--font-num);
    font-variant-numeric: tabular-nums;
  }
  .checkbox-field {
    display: flex;
    align-items: center;
    padding: var(--space-02) 0;
  }
  .checkbox-label {
    display: inline-flex;
    align-items: center;
    gap: var(--space-03);
    font-size: var(--font-14);
    font-weight: 500;
    cursor: pointer;
    color: var(--ink);
    text-transform: none;
    letter-spacing: normal;
  }
  .checkbox-label input[type="checkbox"] {
    width: 1.05rem;
    height: 1.05rem;
    accent-color: var(--accent-defter, #c9a86a);
    cursor: pointer;
  }
  .field-label-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .btn-cat-add {
    background: transparent;
    border: none;
    color: var(--accent-defter, #c9a86a);
    font-size: var(--font-12);
    font-weight: 600;
    cursor: pointer;
    padding: 0;
  }
  .btn-cat-add:hover {
    text-decoration: underline;
  }
  .taksit-card {
    background: rgba(201, 168, 106, 0.08);
    border: 1px solid rgba(201, 168, 106, 0.25);
    border-radius: var(--radius-sm);
    padding: var(--space-04) var(--space-05);
    display: flex;
    flex-direction: column;
    gap: var(--space-03);
  }
  .taksit-row {
    display: flex;
    gap: var(--space-04);
    align-items: flex-start;
  }
  .taksit-preview-box {
    flex: 2;
    background: var(--surface-2);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    padding: var(--space-03) var(--space-04);
    font-size: var(--font-14);
  }
  .taksit-preview-main {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .taksit-preview-sub {
    font-size: var(--font-12);
    color: var(--ink-soft);
    text-align: right;
  }
  .taksit-preview-dates {
    font-size: var(--font-12);
    color: var(--ink-soft);
    margin-top: var(--space-02);
  }
  .tekrar-card {
    background: rgba(201, 168, 106, 0.08);
    border: 1px solid rgba(201, 168, 106, 0.25);
    border-radius: var(--radius-sm);
    padding: var(--space-04) var(--space-04);
    display: flex;
    flex-direction: column;
    gap: var(--space-03);
    margin-top: var(--space-02);
  }
  .tekrar-phrase {
    display: flex;
    align-items: center;
    gap: var(--space-03);
    flex-wrap: wrap;
    font-size: var(--font-14);
    color: var(--ink);
  }
  .tekrar-label {
    color: var(--ink);
  }
  .tekrar-select {
    padding: var(--space-02) var(--space-03);
    border-radius: var(--radius-sm);
    border: 1px solid var(--hairline);
    background: var(--surface-1);
    color: var(--ink);
    font-size: var(--font-14);
    font-weight: 500;
  }
  .tekrar-hint {
    font-size: var(--font-12);
    color: var(--ink-soft);
  }
  .font-medium {
    font-weight: 500;
  }
  .cat-modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.65);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 1000;
    padding: var(--space-05);
    backdrop-filter: blur(2px);
  }
  .cat-modal-dialog {
    max-width: 440px;
    width: 100%;
  }
</style>
