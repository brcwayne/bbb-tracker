<script lang="ts">
  import type { Writable } from 'svelte/store'
  import type { Dataset, PersonalTx, Cashflow, RecurringRule } from '../../lib/data/types'
  import type { AppState } from '../../lib/data/store'
  import type { DataSource } from '../../lib/data/source'
  import { accountBalances, cardStatement, formatStatementSummary, monthMovements, round2, type StatementPeriodInfo } from '../../lib/data/accounts'
  import { copyText } from '../../lib/clipboard'
  import { deleteRecord, updateRecord, writeMultiAndCommit, load } from '../../lib/data/store'
  import { ConflictError } from '../../lib/data/drive'
  import { fmtCurrency, todayLocalIso } from '../../lib/format'
  import AyTakvimi from '../../lib/ui/AyTakvimi.svelte'
  import EmptyState from '../../lib/ui/EmptyState.svelte'
  import HarcamaFormu from './HarcamaFormu.svelte'
  import TransferFormu from './TransferFormu.svelte'
  import BakiyeDuzeltme from './BakiyeDuzeltme.svelte'
  import HesapFormu from './HesapFormu.svelte'

  let {
    dataset,
    source,
    store,
    param,
    today = todayLocalIso(),
  }: {
    dataset?: Dataset | null
    source?: DataSource
    store?: Writable<AppState>
    param?: string
    today?: string
  } = $props()

  const isDrive = $derived(Boolean(source?.save))

  const rows = $derived((dataset?.personalTx ?? []).filter((r) => r.durum !== 'atlandi'))
  const accounts = $derived(dataset?.personalAccounts ?? [])
  const account = $derived(accounts.find((a) => a.kod === param))
  const categories = $derived(dataset?.categories ?? [])
  const catName = (kod: string) => categories.find((c) => c.kod === kod)?.ad ?? kod
  const accName = (kod?: string) => accounts.find((a) => a.kod === kod)?.ad ?? kod ?? ''
  const personName = (kod: string) => dataset?.people?.find((p) => p.kod === kod)?.ad ?? kod

  let yil = $state(Number(today.slice(0, 4)))
  let ay = $state(Number(today.slice(5, 7)))
  let seciliGun = $state<number | null>(null)

  let formTarihi = $state<string | null>(null)
  let harcamaAcik = $state(false)
  let duzenlenen = $state<PersonalTx | null>(null)
  let silinecek = $state<PersonalTx | null>(null)
  let deleting = $state(false)
  let deleteError = $state<string | null>(null)

  let transferAcik = $state(false)
  let transferKaynak = $state<string | undefined>(undefined)
  let transferHedef = $state<string | undefined>(undefined)
  let transferBasligi = $state('Transfer')
  let transferTutar = $state<number | undefined>(undefined)
  let transferSahip = $state<string | undefined>(undefined)
  let duzenlenenTransfer = $state<PersonalTx | null>(null)
  let duzeltmeAcik = $state(false)
  let hesapDuzenleAcik = $state(false)

  let gorunumModu = $state<'EKSTRE' | 'TAKVIM'>('EKSTRE')
  let seciliEkstreIndex = $state(0)
  let seciliSahip = $state<string | null>(null)
  let kopyalananHedef = $state<string | null>(null)
  let kopyaHataHedef = $state<string | null>(null)
  let kopyaDurumu = $state('')
  let sonKopyaMesaji = ''
  let kopyaTimer: ReturnType<typeof setTimeout> | undefined

  $effect(() => {
    void param
    seciliEkstreIndex = 0
    seciliSahip = null
  })

  $effect(() => {
    return () => clearTimeout(kopyaTimer)
  })

  function acTransfer() {
    if (!account) return
    transferKaynak = account.kod
    transferHedef = undefined
    transferBasligi = 'Transfer'
    transferTutar = undefined
    transferSahip = undefined
    duzenlenenTransfer = null
    transferAcik = true
  }

  function acKartOdemesi(sahipKod?: string, defaultTutar?: number) {
    if (!account) return
    transferKaynak = undefined
    transferHedef = account.kod
    transferBasligi = sahipKod
      ? `${dataset?.people?.find((p) => p.kod === sahipKod)?.ad ?? sahipKod} İçin Kart Ödemesi`
      : 'Kart Ödemesi'
    transferSahip = sahipKod
    if (defaultTutar != null && defaultTutar > 0) {
      transferTutar = defaultTutar
    } else if (sahipKod && activeStatement) {
      const gross = activeStatement.sahipToplami[sahipKod] ?? 0
      const paid = activeStatement.sahipOdenen?.[sahipKod] ?? 0
      const rem = Math.max(0, Math.round((gross - paid) * 100) / 100)
      transferTutar = rem > 0 ? rem : gross
    } else {
      transferTutar = kart?.odenecekEkstre?.kalan && kart.odenecekEkstre.kalan > 0
        ? kart.odenecekEkstre.kalan
        : (kart?.toplamBorc && kart.toplamBorc < 0 ? Math.abs(kart.toplamBorc) : undefined)
    }
    duzenlenenTransfer = null
    transferAcik = true
  }

  const bakiye = $derived(
    account ? (accountBalances(rows, [account], today).get(account.kod) ?? 0) : 0,
  )
  const kart = $derived(
    account?.tur === 'KREDI_KARTI' ? cardStatement(rows, account, today) : null,
  )
  const hareket = $derived(
    account ? monthMovements(rows, account, yil, ay) : null,
  )

  const isKart = $derived(account?.tur === 'KREDI_KARTI')
  const activeStatement = $derived(kart?.ekstreler?.[seciliEkstreIndex])

  const statementOwnerEntries = $derived.by(() => {
    if (!activeStatement) return []
    const kods = Array.from(
      new Set([
        ...Object.keys(activeStatement.sahipToplami),
        ...Object.keys(activeStatement.sahipOdenen ?? {}),
      ]),
    )
    return kods.map((sahipKod) => {
      const tutar = round2(activeStatement.sahipToplami[sahipKod] ?? 0)
      const odenen = round2(activeStatement.sahipOdenen?.[sahipKod] ?? 0)
      const kalan = round2(Math.max(0, tutar - odenen))
      return {
        sahipKod,
        kisiAd: personName(sahipKod),
        tutar,
        odenen,
        kalan,
      }
    })
  })

  const etkinSahip = $derived(
    seciliSahip && statementOwnerEntries.some((o) => o.sahipKod === seciliSahip)
      ? seciliSahip
      : null,
  )

  const aktifSahipOzet = $derived(
    etkinSahip ? (statementOwnerEntries.find((o) => o.sahipKod === etkinSahip) ?? null) : null,
  )

  function toggleSahipFiltre(sahipKod: string) {
    seciliSahip = etkinSahip === sahipKod ? null : sahipKod
  }

  const gorunenKayitlar = $derived.by(() => {
    if (isKart && gorunumModu === 'EKSTRE') {
      const list = activeStatement?.kayitlar ?? []
      return etkinSahip ? list.filter((r) => (r.sahip || 'Diğer') === etkinSahip) : list
    }
    if (!hareket) return []
    return seciliGun === null
      ? hareket.kayitlar
      : hareket.kayitlar.filter((r) => Number(r.tarih.slice(8, 10)) === seciliGun)
  })

  async function kopyalaEkstre(st: StatementPeriodInfo, sahipKod?: string) {
    if (!account) return
    const text = formatStatementSummary({
      account,
      statement: st,
      fmt,
      catName,
      personName,
      sahipKod,
    })
    const hedef = sahipKod ?? '__ALL__'
    const ok = await copyText(text)
    clearTimeout(kopyaTimer)
    kopyalananHedef = ok ? hedef : null
    kopyaHataHedef = ok ? null : hedef

    let msg = ok
      ? sahipKod
        ? `${personName(sahipKod)} özeti kopyalandı`
        : 'Ekstre özeti kopyalandı'
      : 'Kopyalanamadı'
    if (msg === sonKopyaMesaji) msg += '\u00A0'
    sonKopyaMesaji = msg
    kopyaDurumu = msg

    kopyaTimer = setTimeout(() => {
      kopyalananHedef = null
      kopyaHataHedef = null
      kopyaDurumu = ''
    }, 2500)
  }

  const AY_ADI = [
    'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
    'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık',
  ]

  const fmt = (v: number, para = account?.paraBirimi ?? 'TRY') => fmtCurrency(v, para)

  /** What this row did to THIS account — the same sign rule the balance uses. */
  function satirTutari(r: PersonalTx): { isaret: number; metin: string } {
    if (r.paraBirimi !== account?.paraBirimi) {
      return { isaret: 0, metin: `${fmtCurrency(r.tutar, r.paraBirimi)} ${r.paraBirimi}` }
    }
    if (r.tur === 'TRANSFER') {
      const giden = r.hesap === account.kod
      return { isaret: giden ? -1 : 1, metin: `${giden ? '−' : '+'} ${fmt(r.tutar)}` }
    }
    if (r.tur === 'DUZELTME') {
      return { isaret: Math.sign(r.tutar), metin: `${r.tutar < 0 ? '−' : '+'} ${fmt(Math.abs(r.tutar))}` }
    }
    const gelir = r.tur === 'GELIR'
    return { isaret: gelir ? 1 : -1, metin: `${gelir ? '+' : '−'} ${fmt(r.tutar)}` }
  }

  function satirBasligi(r: PersonalTx): string {
    if (r.tur === 'TRANSFER') {
      return r.hesap === account?.kod
        ? `⇄ ${accName(account?.kod)} → ${accName(r.karsiHesap)}`
        : `⇄ ${accName(r.hesap)} → ${accName(account?.kod)}`
    }
    if (r.tur === 'DUZELTME') return '⚖ Bakiye düzeltmesi'
    return `${catName(r.kategori)}${r.aciklama ? ` · ${r.aciklama}` : ''}`
  }

  const iso = (gun: number) =>
    `${yil}-${String(ay).padStart(2, '0')}-${String(gun).padStart(2, '0')}`

  function ekle(gun?: number) {
    formTarihi = gun ? iso(gun) : today
    duzenlenen = null
    harcamaAcik = true
  }

  function findBridgeTwinCashflow(px: PersonalTx): Cashflow | undefined {
    const flows = dataset?.cashflows ?? []
    const byId = flows.find((c) => c.ikizId === px.id || (px.ikizId && c.id === px.ikizId))
    if (byId) return byId
    const brokerCodes = new Set((dataset?.brokers ?? []).map((b) => b.kod))
    const kBroker = brokerCodes.has(px.hesap)
    const hBroker = brokerCodes.has(px.karsiHesap ?? '')
    if (kBroker === hBroker) return undefined
    const expectedTur = hBroker ? 'YATIRMA' : 'CEKME'
    const expectedHesap = hBroker ? px.karsiHesap : px.hesap
    return flows.find(
      (c) =>
        c.tarih === px.tarih &&
        c.tur === expectedTur &&
        c.hesap === expectedHesap &&
        (c.tutar_tl === px.tutar ||
          (px.paraBirimi === 'USD' && Math.abs(c.tutar_usd - px.tutar) < 0.02)),
    )
  }

  async function onaylaPlanli(r: PersonalTx) {
    if (!source || !store) return
    const { durum: _d, ...rest } = r
    try {
      await updateRecord<PersonalTx>(store, source, 'personal_tx', (x) => x.id === r.id, rest as PersonalTx, {
        allowKaynak: ['telegram', 'manual'],
      })
    } catch (e: any) {
      if (e instanceof ConflictError || e?.name === 'ConflictError') {
        try {
          await load(store, source)
        } catch {}
      }
    }
  }

  async function atlaPlanli(r: PersonalTx) {
    if (!source || !store) return
    const skippedRow: PersonalTx = { ...r, durum: 'atlandi' }
    try {
      if (r.tekrarKuralId && (dataset?.recurringRules ?? []).some((rr) => rr.id === r.tekrarKuralId)) {
        const ruleId = r.tekrarKuralId
        await writeMultiAndCommit(store, source, [
          {
            file: 'personal_tx',
            build: (curr) => (curr as PersonalTx[]).map((x) => (x.id === r.id ? skippedRow : x)),
          },
          {
            file: 'recurring_rules',
            build: (curr) =>
              (curr as RecurringRule[]).map((rr) => {
                if (rr.id !== ruleId) return rr
                const prev = rr.atlananTarihler ?? []
                return prev.includes(r.tarih) ? rr : { ...rr, atlananTarihler: [...prev, r.tarih] }
              }),
          },
        ])
      } else {
        await updateRecord<PersonalTx>(store, source, 'personal_tx', (x) => x.id === r.id, skippedRow, {
          allowKaynak: ['telegram', 'manual'],
        })
      }
    } catch (e: any) {
      if (e instanceof ConflictError || e?.name === 'ConflictError') {
        try {
          await load(store, source)
        } catch {}
      }
    }
  }

  async function confirmDelete() {
    if (!silinecek || !source || !store) return
    deleting = true
    deleteError = null
    try {
      const target = silinecek
      const twinCf = target.tur === 'TRANSFER' ? findBridgeTwinCashflow(target) : undefined
      if (twinCf) {
        await writeMultiAndCommit(store, source, [
          {
            file: 'personal_tx',
            build: (curr) => (curr as PersonalTx[]).filter((r) => r.id !== target.id),
          },
          {
            file: 'cashflows',
            build: (curr) => (curr as Cashflow[]).filter((c) => c.id !== twinCf.id),
          },
        ])
      } else {
        await deleteRecord<PersonalTx>(store, source, 'personal_tx', (r) => r.id === target.id, {
          allowKaynak: ['telegram', 'manual'],
        })
      }
      silinecek = null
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

{#if !account}
  <div class="empty-container">
    <EmptyState title="Hesap bulunamadı" detail="Bu hesap silinmiş olabilir." />
    <a class="geri-link" href="#/h/hesaplar">← Hesaplar</a>
  </div>
{:else}
  <div class="page-container">
    <header class="hesap-head">
      <a class="geri" href="#/h/hesaplar" aria-label="Hesaplar listesine dön">‹</a>
      <div class="baslik">
        <h2>
          {#if account.simge}<span class="simge">{account.simge}</span>{/if}{account.ad}
          {#if isDrive}
            <button
              type="button"
              class="btn-icon head-edit"
              title="Hesap Ayarlarını Düzenle"
              aria-label="Hesap Ayarlarını Düzenle"
              onclick={() => (hesapDuzenleAcik = true)}
            >✎</button>
          {/if}
        </h2>
        <span class="tur">{account.tur === 'KREDI_KARTI' ? 'Kredi kartı' : account.tur === 'BANKA' ? 'Banka hesabı' : 'Nakit'}</span>
      </div>
      {#if kart}
        <div class="kart-figurler" data-testid="bakiye">
          {#if kart.odenecekEkstre}
            <span class="kolon">
              <em>Bu Ay (Ödenecek)</em>
              <span class="num loss">{fmt(kart.odenecekEkstre.kalan)}</span>
              {#if kart.odenecekEkstre.sonOdemeTarihi}
                <small class="due-tag">Son: {kart.odenecekEkstre.sonOdemeTarihi.slice(8, 10)}.{kart.odenecekEkstre.sonOdemeTarihi.slice(5, 7)}</small>
              {/if}
            </span>
            <span class="kolon">
              <em>Gelecek Ay (Dönem İçi)</em>
              <span class="num">{fmt(kart.donemIci?.toplam ?? kart.gelecekAy)}</span>
              {#if kart.donemIci?.sonOdemeTarihi}
                <small class="due-tag muted">Son: {kart.donemIci.sonOdemeTarihi.slice(8, 10)}.{kart.donemIci.sonOdemeTarihi.slice(5, 7)}</small>
              {/if}
            </span>
          {:else}
            <span class="kolon"><em>Bu Ay</em><span class="num loss">{fmt(kart.buAy)}</span></span>
            <span class="kolon"><em>Gelecek Ay</em><span class="num">{fmt(kart.gelecekAy)}</span></span>
          {/if}
          <span class="toplam num sub">{fmt(kart.toplamBorc)}</span>
        </div>
      {:else}
        <span class="bakiye num" data-testid="bakiye" class:loss={bakiye < 0}>{fmt(bakiye)}</span>
      {/if}
    </header>

    <div class="eylemler">
      <button type="button" data-action="harcama" disabled={!isDrive} onclick={() => ekle()}>+ Gider/Gelir</button>
      <button type="button" data-action="transfer" disabled={!isDrive} onclick={acTransfer}>⇄ Transfer</button>
      {#if account.tur === 'KREDI_KARTI'}
        <button type="button" data-action="odeme" disabled={!isDrive} onclick={() => acKartOdemesi()}>💳 Kart ödemesi</button>
      {/if}
      <button type="button" data-action="duzeltme" disabled={!isDrive} onclick={() => (duzeltmeAcik = true)}>⚖ Bakiye düzelt</button>
    </div>
    {#if !isDrive}
      <span class="drive-notice">Düzenleme için Drive bağlantısı gerekiyor</span>
    {/if}

    {#if hesapDuzenleAcik && dataset && account}
      <div class="form-modal">
        <HesapFormu
          {dataset}
          {source}
          {store}
          editing={account}
          onSaved={() => (hesapDuzenleAcik = false)}
          onCancel={() => (hesapDuzenleAcik = false)}
        />
      </div>
    {/if}

    {#if harcamaAcik && !duzenlenen && dataset}
      <div class="form-modal">
        {#key formTarihi}
          <HarcamaFormu
            {dataset}
            {source}
            {store}
            hesap={account.kod}
            tarih={formTarihi ?? today}
            hesapKilitli
            onSaved={() => { harcamaAcik = false; }}
            onCancel={() => { harcamaAcik = false; }}
          />
        {/key}
      </div>
    {/if}

    {#if transferAcik && !duzenlenenTransfer && dataset}
      <div class="form-modal">
        {#key `${transferKaynak ?? ''}:${transferHedef ?? ''}:${transferBasligi}:${transferTutar ?? ''}:${transferSahip ?? ''}`}
          <TransferFormu
            {dataset}
            {source}
            {store}
            kaynakHesap={transferKaynak}
            hedefHesap={transferHedef}
            baslik={transferBasligi}
            varsayilanTutar={transferTutar}
            varsayilanSahip={transferSahip}
            tarih={seciliGun ? iso(seciliGun) : today}
            onSaved={() => { transferAcik = false; transferSahip = undefined; }}
            onCancel={() => { transferAcik = false; transferSahip = undefined; }}
          />
        {/key}
      </div>
    {/if}

    {#if duzeltmeAcik && dataset && account}
      <div class="form-modal">
        <BakiyeDuzeltme
          {dataset}
          {source}
          {store}
          {account}
          {today}
          onSaved={() => (duzeltmeAcik = false)}
          onCancel={() => (duzeltmeAcik = false)}
        />
      </div>
    {/if}

    {#if isKart}
      <div class="gorunum-seg-row">
        <div class="seg" role="group" aria-label="Görünüm Seçimi">
          <button
            type="button"
            class:on={gorunumModu === 'EKSTRE'}
            onclick={() => (gorunumModu = 'EKSTRE')}
          >
            📋 Ekstre Dönemi
          </button>
          <button
            type="button"
            class:on={gorunumModu === 'TAKVIM'}
            onclick={() => (gorunumModu = 'TAKVIM')}
          >
            📅 Takvim Ayı
          </button>
        </div>
      </div>
    {/if}

    {#if isKart && gorunumModu === 'EKSTRE' && kart}
      <!-- Ekstre Dönemi Görünümü -->
      <div class="ekstre-secici" role="tablist">
        {#each kart.ekstreler as st, idx}
          <button
            type="button"
            role="tab"
            aria-selected={seciliEkstreIndex === idx}
            class="ekstre-tab"
            class:active={seciliEkstreIndex === idx}
            onclick={() => (seciliEkstreIndex = idx)}
          >
            <div class="tab-title">{st.etiket}</div>
            <div class="tab-sub">
              {st.baslangicTarihi.slice(8, 10)}.{st.baslangicTarihi.slice(5, 7)} – {st.kesimTarihi.slice(8, 10)}.{st.kesimTarihi.slice(5, 7)}
            </div>
            <div class="tab-amount num" class:loss={st.kalan > 0}>{fmt(st.kalan)}</div>
          </button>
        {/each}
      </div>

      {#if activeStatement}
        {@const st = activeStatement}
        {@const copyTarget = etkinSahip ?? '__ALL__'}
        {@const gosterilenToplam = aktifSahipOzet ? aktifSahipOzet.tutar : st.toplam}
        {@const gosterilenOdenen = aktifSahipOzet ? aktifSahipOzet.odenen : st.odenen}
        {@const gosterilenKalan = aktifSahipOzet ? aktifSahipOzet.kalan : st.kalan}
        <div class="ekstre-ozet-karti">
          <div class="ozet-ust">
            <div class="ozet-tarihler">
              <span class="ozet-etiket">{st.etiket}</span>
              <span class="tarih-araligi">{st.baslangicTarihi} – {st.kesimTarihi}</span>
              {#if st.sonOdemeTarihi}
                <span class="son-odeme-badge">Son Ödeme: <b>{st.sonOdemeTarihi}</b></span>
              {/if}
            </div>
            <button
              type="button"
              class="btn-copy"
              data-testid="ekstre-kopyala-btn"
              data-copied={kopyalananHedef === copyTarget ? '' : undefined}
              data-failed={kopyaHataHedef === copyTarget ? '' : undefined}
              onclick={() => kopyalaEkstre(st, etkinSahip ?? undefined)}
            >
              {kopyalananHedef === copyTarget
                ? '✓ Kopyalandı'
                : kopyaHataHedef === copyTarget
                  ? '! Kopyalanamadı'
                  : etkinSahip
                    ? `📋 ${personName(etkinSahip)} Özetini Kopyala`
                    : '📋 Özeti Kopyala'}
            </button>
          </div>
          <span class="sr-only" role="status">{kopyaDurumu}</span>

          {#if statementOwnerEntries.length > 0}
            <div class="kisi-dagilimi">
              <div class="dagilim-ust">
                <span class="dagilim-baslik">Kişi Dağılımı:</span>
                {#if etkinSahip}
                  <button
                    type="button"
                    class="btn-filtre-temizle"
                    data-testid="sahip-filtre-temizle"
                    onclick={() => (seciliSahip = null)}
                  >
                    Tümü ✕
                  </button>
                {:else if statementOwnerEntries.length > 1}
                  <span class="dagilim-ipucu">Süzmek için isme tıkla</span>
                {/if}
              </div>
              <div class="kisi-etiketler">
                {#each statementOwnerEntries as o (o.sahipKod)}
                  <div
                    class="kisi-badge"
                    class:active={etkinSahip === o.sahipKod}
                    data-testid="kisi-badge-{o.sahipKod}"
                  >
                    <div class="kisi-badge-head">
                      <button
                        type="button"
                        class="kisi-filter-btn"
                        data-testid="kisi-filtre-{o.sahipKod}"
                        aria-pressed={etkinSahip === o.sahipKod}
                        onclick={() => toggleSahipFiltre(o.sahipKod)}
                      >
                        👤 <strong>{o.kisiAd}</strong>: <b class="num loss">{fmt(o.tutar)}</b>
                      </button>
                      <div class="kisi-badge-actions">
                        <button
                          type="button"
                          class="btn-kisi-kopyala"
                          data-testid="kisi-kopyala-{o.sahipKod}"
                          data-copied={kopyalananHedef === o.sahipKod ? '' : undefined}
                          data-failed={kopyaHataHedef === o.sahipKod ? '' : undefined}
                          aria-label="{o.kisiAd} özetini kopyala"
                          title="{o.kisiAd} özetini kopyala"
                          onclick={() => kopyalaEkstre(st, o.sahipKod)}
                        >
                          <span aria-hidden="true">{kopyalananHedef === o.sahipKod ? '✓' : kopyaHataHedef === o.sahipKod ? '!' : '📋'}</span>
                        </button>
                        {#if isDrive && isKart}
                          <button
                            type="button"
                            class="btn-kisi-ode"
                            aria-label="Öde — {o.kisiAd} için kart ödemesi"
                            title="{o.kisiAd} için kart ödemesi yap"
                            onclick={() => acKartOdemesi(o.sahipKod, o.kalan > 0 ? o.kalan : o.tutar)}
                          >
                            Öde
                          </button>
                        {/if}
                      </div>
                    </div>
                    {#if o.odenen > 0}
                      <div class="kisi-badge-sub">
                        <span>Ödenen:</span>
                        <b class="num gain">+{fmt(o.odenen)}</b>
                        {#if o.kalan > 0}
                          <span class="kisi-kalan">(Kalan: <b class="num loss">{fmt(o.kalan)}</b>)</span>
                        {:else}
                          <span class="kisi-tamam">✓ Ödendi</span>
                        {/if}
                      </div>
                    {/if}
                  </div>
                {/each}
              </div>
            </div>
          {/if}

          <div class="ekstre-rakamlar" data-testid="ekstre-rakamlar">
            <div class="rakam-kutu">
              <span>{aktifSahipOzet ? `${aktifSahipOzet.kisiAd} · Harcama` : 'Harcama'}</span>
              <b class="num loss">{fmt(gosterilenToplam)}</b>
            </div>
            {#if gosterilenOdenen > 0}
              <div class="rakam-kutu">
                <span>Ödenen</span>
                <b class="num gain">{fmt(gosterilenOdenen)}</b>
              </div>
            {/if}
            <div class="rakam-kutu kalan">
              <span>Kalan Borç</span>
              <b class="num loss">{fmt(gosterilenKalan)}</b>
            </div>
          </div>
        </div>
      {/if}
    {:else if hareket}
      <AyTakvimi
        {yil}
        {ay}
        gunler={hareket.gunler}
        paraBirimi={account.paraBirimi}
        secili={seciliGun}
        bugun={today}
        onSelect={(g) => {
          seciliGun = g
          if (harcamaAcik && g) formTarihi = iso(g)
        }}
        onAdd={(g) => isDrive && ekle(g)}
        onAyDegis={(y, m) => { yil = y; ay = m; seciliGun = null }}
      />

      <div class="ay-toplam" data-testid="ay-toplam">
        <span>Giriş <b class="num gain">{fmt(hareket.giris)}</b></span>
        <span>Çıkış <b class="num loss">{fmt(hareket.cikis)}</b></span>
        <span>Net <b class="num">{fmt(hareket.net)}</b></span>
        {#if (hareket.planlananCikis ?? 0) > 0}
          <span class="planli-toplam" title="Bu ay henüz gerçekleşmemiş planlanan tekrarlar">Planlanan: <b class="num loss">~{fmt(hareket.planlananCikis ?? 0)}</b></span>
        {/if}
      </div>

      {#if hareket.yabanciParaAdedi > 0}
        <p class="dipnot">
          Bu hesabın para biriminden farklı {hareket.yabanciParaAdedi} kayıt toplamlara katılmadı.
        </p>
      {/if}

      {#if seciliGun !== null}
        <button type="button" class="gun-rozeti" data-testid="gun-rozeti" onclick={() => (seciliGun = null)}>
          {seciliGun} {AY_ADI[ay - 1]} · {gorunenKayitlar.length} kayıt ✕
        </button>
      {/if}
    {/if}

      {#if gorunenKayitlar.length === 0}
        <p class="bos">
          {#if isKart && gorunumModu === 'EKSTRE'}
            {etkinSahip ? `Bu ekstrede ${personName(etkinSahip)} için hareket yok.` : 'Bu ekstrede hareket yok.'}
          {:else}
            Bu {seciliGun === null ? 'ayda' : 'günde'} hareket yok.
          {/if}
        </p>
      {:else}
        <ul class="hareketler">
          {#each gorunenKayitlar as r (r.id)}
            {@const t = satirTutari(r)}
            <li
              class="hareket"
              class:planlandi={r.durum === 'planlandi'}
              class:editing={duzenlenen?.id === r.id || duzenlenenTransfer?.id === r.id}
              class:deleting={silinecek?.id === r.id}
            >
              <span class="tarih num">{r.tarih.slice(8, 10)}.{r.tarih.slice(5, 7)}</span>
              <span class="ad">
                {satirBasligi(r)}
                {#if isKart && gorunumModu === 'EKSTRE' && !etkinSahip && statementOwnerEntries.length > 1 && r.sahip}
                  <span class="rozet sahip-rozet">{personName(r.sahip)}</span>
                {/if}
                {#if r.taksitNo != null && r.taksitToplam != null}
                  <span class="rozet">{r.taksitNo}/{r.taksitToplam}</span>
                {/if}
                {#if r.kaynak === 'telegram'}<span class="rozet kaynak">telegram</span>{/if}
                {#if r.paraBirimi !== account.paraBirimi}<span class="rozet" title="Farklı para birimi">≠</span>{/if}
                {#if r.durum === 'planlandi'}<span class="rozet planlandi">Planlandı</span>{/if}
              </span>
              <span class="tutar num" class:gain={t.isaret > 0} class:loss={t.isaret < 0}>{t.metin}</span>
              <div class="hareket-islemler">
                {#if r.durum === 'planlandi'}
                  <button
                    type="button"
                    class="btn-icon gain"
                    title="Gerçekleşti Olarak Onayla"
                    aria-label="Onayla"
                    disabled={!isDrive}
                    onclick={() => onaylaPlanli(r)}
                  >✓</button>
                  <button
                    type="button"
                    class="btn-icon"
                    title="Bu Tekrarı Atla"
                    aria-label="Atla"
                    disabled={!isDrive}
                    onclick={() => atlaPlanli(r)}
                  >✕</button>
                {/if}
                {#if r.tur === 'TRANSFER'}
                  <button
                    type="button"
                    class="btn-icon"
                    title="Düzenle"
                    aria-label="Düzenle"
                    disabled={!isDrive}
                    onclick={() => {
                      if (duzenlenenTransfer?.id === r.id) {
                        duzenlenenTransfer = null
                        transferAcik = false
                      } else {
                        duzenlenen = null
                        silinecek = null
                        duzenlenenTransfer = r
                        transferBasligi = 'Transferi Düzenle'
                        transferAcik = true
                      }
                    }}
                  >✎</button>
                {:else if r.tur !== 'DUZELTME'}
                  <button
                    type="button"
                    class="btn-icon"
                    title="Düzenle"
                    aria-label="Düzenle"
                    disabled={!isDrive}
                    onclick={() => {
                      if (duzenlenen?.id === r.id) {
                        duzenlenen = null
                        harcamaAcik = false
                      } else {
                        duzenlenenTransfer = null
                        silinecek = null
                        duzenlenen = r
                        formTarihi = r.tarih
                        harcamaAcik = true
                      }
                    }}
                  >✎</button>
                {/if}
                <button
                  type="button"
                  class="btn-icon danger"
                  title="Sil"
                  aria-label="Sil"
                  disabled={!isDrive}
                  onclick={() => {
                    if (silinecek?.id === r.id) {
                      silinecek = null
                      deleteError = null
                    } else {
                      duzenlenen = null
                      duzenlenenTransfer = null
                      silinecek = r
                      deleteError = null
                    }
                  }}
                >🗑</button>
              </div>
            </li>
            {#if duzenlenen?.id === r.id && dataset}
              <li class="inline-edit-item">
                <div class="inline-edit-box">
                  <div class="inline-box-header">
                    <span class="inline-box-title">
                      İşlem Düzenleme: <strong>{satirBasligi(r)}</strong> · {r.tarih}
                    </span>
                    <button
                      type="button"
                      class="inline-close"
                      aria-label="Kapat"
                      onclick={() => { duzenlenen = null; harcamaAcik = false; }}
                    >✕</button>
                  </div>
                  {#key duzenlenen.id}
                    <HarcamaFormu
                      {dataset}
                      {source}
                      {store}
                      editing={duzenlenen}
                      hesap={account.kod}
                      tarih={formTarihi ?? today}
                      hesapKilitli
                      onSaved={() => { harcamaAcik = false; duzenlenen = null; }}
                      onCancel={() => { harcamaAcik = false; duzenlenen = null; }}
                    />
                  {/key}
                </div>
              </li>
            {/if}
            {#if duzenlenenTransfer?.id === r.id && dataset}
              <li class="inline-edit-item">
                <div class="inline-edit-box">
                  <div class="inline-box-header">
                    <span class="inline-box-title">
                      Transferi Düzenle: <strong>{satirBasligi(r)}</strong> · {r.tarih}
                    </span>
                    <button
                      type="button"
                      class="inline-close"
                      aria-label="Kapat"
                      onclick={() => { duzenlenenTransfer = null; transferAcik = false; }}
                    >✕</button>
                  </div>
                  {#key duzenlenenTransfer.id}
                    <TransferFormu
                      {dataset}
                      {source}
                      {store}
                      editing={duzenlenenTransfer}
                      kaynakHesap={transferKaynak}
                      hedefHesap={transferHedef}
                      baslik={transferBasligi}
                      varsayilanTutar={transferTutar}
                      varsayilanSahip={transferSahip}
                      tarih={seciliGun ? iso(seciliGun) : today}
                      onSaved={() => { transferAcik = false; duzenlenenTransfer = null; transferSahip = undefined; }}
                      onCancel={() => { transferAcik = false; duzenlenenTransfer = null; transferSahip = undefined; }}
                    />
                  {/key}
                </div>
              </li>
            {/if}
            {#if silinecek?.id === r.id}
              <li class="inline-delete-item">
                <div class="confirm-delete">
                  <p>
                    <strong>{silinecek.tarih} · {satirBasligi(silinecek)} ({satirTutari(silinecek).metin})</strong>
                    kaydı silinsin mi?
                  </p>
                  {#if deleteError}
                    <p class="error">{deleteError}</p>
                  {/if}
                  <div class="confirm-actions">
                    <button type="button" class="btn-secondary" onclick={() => { silinecek = null; deleteError = null; }} disabled={deleting}>
                      Vazgeç
                    </button>
                    <button type="button" class="btn-danger" onclick={confirmDelete} disabled={deleting}>
                      {deleting ? 'Siliniyor…' : 'Evet, Sil'}
                    </button>
                  </div>
                </div>
              </li>
            {/if}
          {/each}
        </ul>
      {/if}
  </div>
{/if}

<style>
  .empty-container {
    padding: var(--space-07) var(--space-05);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-05);
  }
  .geri-link {
    color: var(--accent-defter);
    text-decoration: none;
    font-weight: 500;
  }
  .page-container {
    padding: var(--space-05);
    max-width: 800px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: var(--space-05);
  }

  .hesap-head {
    display: flex;
    align-items: center;
    gap: var(--space-04);
    background: var(--surface);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-md);
    padding: var(--space-05) var(--space-05);
  }
  .geri {
    color: var(--ink-soft);
    text-decoration: none;
    font-size: var(--font-24);
    line-height: 1;
    padding: var(--space-01) var(--space-03);
    border-radius: var(--radius-sm);
    transition: background 0.15s ease;
  }
  .geri:hover {
    background: var(--surface-2);
    color: var(--ink);
  }
  .baslik {
    display: flex;
    flex-direction: column;
    gap: var(--space-01);
  }
  .baslik h2 {
    margin: 0;
    font-size: var(--font-18);
    font-weight: 600;
    display: flex;
    align-items: center;
    gap: var(--space-03);
  }
  .simge {
    font-size: var(--font-18);
  }
  .tur {
    font-size: var(--font-12);
    color: var(--ink-soft);
  }
  .bakiye {
    margin-left: auto;
    font-size: var(--font-20);
    font-weight: 600;
    font-family: var(--font-num);
  }

  .kart-figurler {
    margin-left: auto;
    display: grid;
    grid-template-columns: 100px 100px;
    gap: var(--space-03);
    text-align: right;
  }
  .kolon {
    display: flex;
    flex-direction: column;
  }
  .kolon em {
    font-style: normal;
    font-size: var(--font-12);
    color: var(--ink-soft);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .toplam {
    grid-column: 1 / span 2;
    font-size: var(--font-12);
    color: var(--ink-soft);
    margin-top: var(--space-01);
  }

  /* Form modal */
  .form-modal {
    margin-bottom: var(--space-03);
  }

  /* Delete confirmation */
  .confirm-delete {
    background: var(--surface);
    border: 1px solid var(--loss);
    border-radius: var(--radius-md);
    padding: var(--space-05) var(--space-05);
    display: flex;
    flex-direction: column;
    gap: var(--space-04);
  }
  .confirm-delete p {
    margin: 0;
    font-size: var(--font-14);
    color: var(--ink);
  }
  .confirm-delete .error {
    color: var(--loss);
    font-size: var(--font-14);
    margin: 0;
  }
  .confirm-actions {
    display: flex;
    gap: var(--space-03);
    justify-content: flex-end;
  }
  .btn-secondary {
    padding: var(--space-03) var(--space-04);
    background: var(--surface-2);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    color: var(--ink);
    font-size: var(--font-14);
    cursor: pointer;
  }
  .btn-danger {
    padding: var(--space-03) var(--space-04);
    background: var(--loss);
    border: 1px solid var(--loss);
    border-radius: var(--radius-sm);
    color: #fff;
    font-size: var(--font-14);
    font-weight: 600;
    cursor: pointer;
  }
  .btn-secondary:disabled, .btn-danger:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  /* Month summary */
  .ay-toplam {
    display: flex;
    justify-content: space-around;
    background: var(--surface);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-md);
    padding: var(--space-04) var(--space-05);
    font-size: var(--font-14);
    color: var(--ink-soft);
  }
  .ay-toplam b {
    color: var(--ink);
    margin-left: var(--space-02);
    font-family: var(--font-num);
  }

  .dipnot {
    margin: 0;
    font-size: var(--font-12);
    color: var(--ink-soft);
    font-style: italic;
  }

  .gun-rozeti {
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
    align-self: flex-start;
  }

  .bos {
    margin: 0;
    padding: var(--space-06) 0;
    text-align: center;
    color: var(--ink-soft);
    font-size: var(--font-14);
  }

  .hareketler {
    list-style: none;
    margin: 0;
    padding: 0;
    background: var(--surface);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-md);
    overflow: hidden;
  }
  .hareket {
    display: flex;
    align-items: center;
    gap: var(--space-04);
    padding: var(--space-04) var(--space-05);
    border-bottom: 1px solid var(--hairline);
  }
  .hareket:last-child {
    border-bottom: 0;
  }
  li.hareket.editing {
    background: var(--surface-2);
    border-bottom: none;
  }
  li.hareket.deleting {
    background: rgba(224, 86, 96, 0.08);
    border-bottom: none;
  }
  .inline-edit-item,
  .inline-delete-item {
    padding: var(--space-02) var(--space-04) var(--space-04);
    background: var(--surface-2);
    border-bottom: 1px solid var(--hairline);
    list-style: none;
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
  li.hareket.planlandi {
    opacity: 0.6;
  }
  .tarih {
    font-size: var(--font-12);
    color: var(--ink-soft);
    font-family: var(--font-num);
    width: 38px;
    flex-shrink: 0;
  }
  .ad {
    flex: 1;
    font-size: var(--font-14);
    display: flex;
    align-items: center;
    gap: var(--space-03);
    flex-wrap: wrap;
  }
  .rozet {
    font-size: var(--font-12);
    color: var(--ink-soft);
    background: var(--surface-2);
    padding: var(--space-01) var(--space-03);
    border-radius: var(--radius-sm);
  }
  .rozet.kaynak {
    color: var(--accent-defter);
  }
  .rozet.planlandi {
    color: var(--gold);
  }
  .tutar {
    font-family: var(--font-num);
    font-size: var(--font-14);
    font-weight: 600;
    text-align: right;
  }

  .hareket-islemler {
    display: flex;
    align-items: center;
    gap: var(--space-02);
    margin-left: var(--space-03);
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
  .btn-icon.danger:hover:not(:disabled) {
    color: var(--loss);
  }
  .btn-icon:disabled {
    opacity: 0.3;
    cursor: not-allowed;
  }

  .gain {
    color: var(--gain);
  }
  .loss {
    color: var(--loss);
  }

  /* Actions */
  .eylemler {
    display: flex;
    gap: var(--space-03);
    flex-wrap: wrap;
    margin: var(--space-03) 0 var(--space-04);
  }
  .eylemler button {
    flex: 1;
    min-width: 130px;
    padding: var(--space-04) var(--space-04);
    background: var(--surface);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    color: var(--ink);
    font-size: var(--font-14);
    font-weight: 500;
    cursor: pointer;
    transition: background 0.15s ease, border-color 0.15s ease;
  }
  .eylemler button:hover:not(:disabled) {
    background: var(--surface-2);
    border-color: var(--accent-defter);
  }
  .eylemler button:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .drive-notice {
    font-size: var(--font-12);
    color: var(--ink-soft);
  }

  .head-edit {
    font-size: var(--font-14);
    margin-left: var(--space-03);
    opacity: 0.7;
    cursor: pointer;
    vertical-align: middle;
  }
  .head-edit:hover {
    opacity: 1;
  }

  .due-tag {
    display: block;
    font-size: var(--font-12);
    font-weight: 500;
    color: var(--loss);
    font-family: var(--font-num);
    margin-top: var(--space-01);
  }
  .due-tag.muted {
    color: var(--ink-soft);
  }

  .gorunum-seg-row {
    display: flex;
    justify-content: flex-start;
    margin: var(--space-02) 0 var(--space-03);
  }
  .seg {
    display: inline-flex;
    background: var(--surface-2);
    border-radius: var(--radius-sm);
    padding: var(--space-01);
    border: 1px solid var(--hairline);
  }
  .seg button {
    padding: var(--space-02) var(--space-04);
    font-size: var(--font-12);
    font-weight: 500;
    border: none;
    background: transparent;
    color: var(--ink-soft);
    border-radius: var(--radius-sm);
    cursor: pointer;
    transition: all 0.15s ease;
  }
  .seg button.on {
    background: var(--surface);
    color: var(--ink);
    font-weight: 600;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
  }

  .ekstre-secici {
    display: flex;
    gap: var(--space-03);
    overflow-x: auto;
    padding-bottom: var(--space-02);
  }
  .ekstre-tab {
    flex: 1;
    min-width: 140px;
    padding: var(--space-03) var(--space-04);
    background: var(--surface);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-md);
    text-align: left;
    cursor: pointer;
    transition: all 0.15s ease;
  }
  .ekstre-tab:hover {
    border-color: var(--accent-defter);
  }
  .ekstre-tab.active {
    background: var(--surface-2);
    border-color: var(--accent-defter);
    box-shadow: 0 0 0 1px var(--accent-defter);
  }
  .tab-title {
    font-size: var(--font-14);
    font-weight: 600;
    color: var(--ink);
  }
  .tab-sub {
    font-size: var(--font-12);
    color: var(--ink-soft);
    margin-top: var(--space-01);
    font-family: var(--font-num);
  }
  .tab-amount {
    font-size: var(--font-16);
    font-weight: 600;
    margin-top: var(--space-02);
  }

  .ekstre-ozet-karti {
    background: var(--surface);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-md);
    padding: var(--space-04) var(--space-05);
    display: flex;
    flex-direction: column;
    gap: var(--space-04);
  }
  .ozet-ust {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--space-03);
    flex-wrap: wrap;
  }
  .ozet-tarihler {
    display: flex;
    align-items: center;
    gap: var(--space-03);
    flex-wrap: wrap;
  }
  .ozet-etiket {
    font-weight: 600;
    font-size: var(--font-14);
    color: var(--ink);
  }
  .tarih-araligi {
    font-size: var(--font-12);
    color: var(--ink-soft);
    font-family: var(--font-num);
  }
  .son-odeme-badge {
    font-size: var(--font-12);
    background: rgba(220, 53, 69, 0.1);
    color: var(--loss);
    padding: var(--space-01) var(--space-03);
    border-radius: var(--radius-sm);
    font-family: var(--font-num);
  }
  .btn-copy {
    padding: var(--space-02) var(--space-04);
    min-inline-size: 24px;
    min-block-size: 24px;
    font-size: var(--font-12);
    font-weight: 500;
    background: var(--surface-2);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    color: var(--ink);
    cursor: pointer;
    transition: all 0.15s ease;
  }
  .btn-copy:hover {
    border-color: var(--accent-defter);
    background: var(--surface);
  }
  .btn-copy:focus-visible,
  .btn-filtre-temizle:focus-visible,
  .kisi-filter-btn:focus-visible,
  .btn-kisi-kopyala:focus-visible,
  .btn-kisi-ode:focus-visible {
    outline: 2px solid var(--accent-defter);
    outline-offset: 2px;
  }
  .btn-copy[data-copied],
  .btn-kisi-kopyala[data-copied] {
    border-color: var(--gain);
    color: var(--gain);
  }
  .btn-copy[data-failed],
  .btn-kisi-kopyala[data-failed] {
    border-color: var(--loss);
    color: var(--loss);
  }

  .kisi-dagilimi {
    display: flex;
    flex-direction: column;
    gap: var(--space-03);
    background: var(--surface-2);
    padding: var(--space-03) var(--space-04);
    border-radius: var(--radius-sm);
  }
  .dagilim-ust {
    display: flex;
    justify-content: space-between;
    align-items: center;
    width: 100%;
    gap: var(--space-03);
  }
  .dagilim-baslik {
    font-size: var(--font-12);
    font-weight: 600;
    color: var(--ink-soft);
  }
  .dagilim-ipucu {
    font-size: var(--font-12);
    color: var(--ink-soft);
  }
  .btn-filtre-temizle {
    min-block-size: 24px;
    padding: var(--space-01) var(--space-03);
    font-size: var(--font-12);
    font-weight: 600;
    background: var(--surface);
    border: 1px solid var(--accent-defter);
    border-radius: var(--radius-full);
    color: var(--accent-defter);
    cursor: pointer;
  }
  .kisi-etiketler {
    display: flex;
    gap: var(--space-03);
    flex-wrap: wrap;
  }
  .kisi-badge {
    display: flex;
    flex-direction: column;
    gap: var(--space-02);
    font-size: var(--font-12);
    color: var(--ink);
    background: var(--surface);
    padding: var(--space-02) var(--space-04);
    border-radius: var(--radius-sm);
    border: 1px solid var(--hairline);
    min-width: 170px;
    transition: border-color 0.15s ease, box-shadow 0.15s ease, background 0.15s ease;
  }
  .kisi-badge.active {
    border-color: var(--accent-defter);
    box-shadow: 0 0 0 1px var(--accent-defter);
    background: var(--surface-2);
    background: color-mix(in srgb, var(--accent-defter) 8%, var(--surface));
  }
  .kisi-badge-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--space-03);
  }
  .kisi-filter-btn {
    background: transparent;
    border: none;
    padding: var(--space-01) var(--space-02);
    margin: 0;
    text-align: left;
    font: inherit;
    color: inherit;
    cursor: pointer;
    border-radius: var(--radius-sm);
    min-block-size: 24px;
  }
  .kisi-filter-btn:hover {
    color: var(--accent-defter);
  }
  .kisi-badge-actions {
    display: inline-flex;
    align-items: center;
    gap: var(--space-02);
    flex-shrink: 0;
  }
  .btn-kisi-kopyala {
    background: var(--surface-2);
    border: 1px solid var(--hairline);
    color: var(--ink);
    font-size: var(--font-12);
    padding: var(--space-01) var(--space-03);
    min-inline-size: 24px;
    min-block-size: 24px;
    border-radius: var(--radius-sm);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition: all 0.15s ease;
  }
  .btn-kisi-kopyala:hover {
    border-color: var(--accent-defter);
    background: var(--surface);
  }
  .btn-kisi-ode {
    background: var(--surface-2);
    border: 1px solid var(--hairline);
    color: var(--ink);
    font-size: var(--font-12);
    font-weight: 600;
    padding: var(--space-01) var(--space-03);
    min-inline-size: 24px;
    min-block-size: 24px;
    border-radius: var(--radius-sm);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition: all 0.15s ease;
  }
  .btn-kisi-ode:hover {
    border-color: var(--accent-defter);
    background: var(--accent-defter);
    color: #fff;
  }
  .sahip-rozet {
    color: var(--accent-defter);
  }
  .sr-only {
    position: absolute;
    clip-path: inset(50%);
    overflow: hidden;
    width: 1px;
    height: 1px;
    margin: -1px;
    padding: 0;
    border: 0;
    white-space: nowrap;
  }
  @media (prefers-reduced-motion: reduce) {
    .btn-copy,
    .btn-kisi-kopyala,
    .kisi-badge {
      transition: none;
    }
  }
  .kisi-badge-sub {
    display: flex;
    align-items: center;
    gap: var(--space-02);
    font-size: var(--font-12);
    color: var(--ink-soft);
  }
  .kisi-badge-sub b.gain {
    color: var(--gain);
    font-weight: 600;
    font-family: var(--font-num);
  }
  .kisi-kalan {
    font-size: var(--font-12);
    color: var(--ink-soft);
  }
  .kisi-kalan b.loss {
    color: var(--loss);
    font-family: var(--font-num);
  }
  .kisi-tamam {
    color: var(--gain);
    font-weight: 600;
    font-size: var(--font-12);
  }

  .ekstre-rakamlar {
    display: flex;
    gap: var(--space-06);
    padding-top: var(--space-02);
    border-top: 1px dashed var(--hairline);
  }
  .rakam-kutu {
    display: flex;
    flex-direction: column;
    gap: var(--space-01);
  }
  .rakam-kutu span {
    font-size: var(--font-12);
    color: var(--ink-soft);
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }
  .rakam-kutu b {
    font-size: var(--font-16);
  }
  @media (max-width: 671px) {
    .hesap-head {
      flex-wrap: wrap;
    }
    .kart-figurler {
      width: 100%;
      margin-left: 0;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      text-align: left;
    }
    .baslik {
      min-width: 0;
    }
  }
</style>
