<script lang="ts">
  import type { Dataset, Transaction, Cashflow, AssetTransfer, Broker, Portfolio, PersonalTx } from '../lib/data/types'
  import type { DerivedBundle } from '../lib/data/store'
  import type { DataSource } from '../lib/data/source'
  import type { Writable } from 'svelte/store'
  import type { AppState } from '../lib/data/store'
  import { deleteRecord, deleteRecords, writeMultiAndCommit } from '../lib/data/store'
  import { derivePositions } from '../lib/data/derive'
  import { money, levhaModu } from '../lib/settings.svelte'
  import { settings } from '../lib/settings.svelte'
  import EmptyState from '../lib/ui/EmptyState.svelte'
  import SectionHeader from '../lib/ui/SectionHeader.svelte'
  import ManualRecordList from '../lib/ui/ManualRecordList.svelte'
  import IslemFormu from './forms/IslemFormu.svelte'
  import NakitHareketiFormu from './forms/NakitHareketiFormu.svelte'
  import VarlikTransferiFormu from './forms/VarlikTransferiFormu.svelte'
  import KurumFormu from './forms/KurumFormu.svelte'
  import PortfoyFormu from './forms/PortfoyFormu.svelte'

  let {
    dataset,
    view,
    source,
    store,
  }: { dataset?: Dataset; view?: DerivedBundle; source?: DataSource; store?: Writable<AppState> } = $props()

  type Kind = 'islem' | 'nakit' | 'transfer' | 'kurum' | 'portfoy'
  let kind = $state<Kind | null>(null)
  let manageKind = $state<Kind | null>(null)
  let editingRecord = $state<{ kind: Kind; record: Transaction | Cashflow | AssetTransfer | Broker | Portfolio } | null>(null)
  let deleteTarget = $state<{ kind: Kind; key: string; label: string } | null>(null)
  let deleteError = $state<string | null>(null)
  let deleting = $state(false)
  let successMessage = $state<string | null>(null)

  const labels: Record<Kind, string> = {
    islem: 'İşlem (Al/Sat)',
    nakit: 'Nakit Hareketi',
    transfer: 'Varlık Transferi',
    kurum: 'Kurum Ekle',
    portfoy: 'Portföy Ekle',
  }
  const manageLabels: Record<Kind, string> = {
    islem: 'İşlemlerim',
    nakit: 'Nakit Hareketlerim',
    transfer: 'Transferlerim',
    kurum: 'Kurumlarım',
    portfoy: 'Portföylerim',
  }

  function resetPanels() {
    kind = null
    manageKind = null
    editingRecord = null
    deleteTarget = null
    deleteError = null
    successMessage = null
  }

  function pick(k: Kind) {
    resetPanels()
    kind = k
  }

  function manage(k: Kind) {
    resetPanels()
    manageKind = k
  }

  function saved() {
    resetPanels()
    successMessage = 'Kayıt başarıyla eklendi.'
  }

  function editSaved() {
    resetPanels()
    successMessage = 'Kayıt güncellendi.'
  }

  const isUserEditable = (k?: string) => k === 'manual' || k === 'telegram'

  const manualTxns = $derived((dataset?.transactions ?? []).filter((t) => isUserEditable(t.kaynak)))
  const manualFlows = $derived((dataset?.cashflows ?? []).filter((c) => isUserEditable(c.kaynak)))
  const manualTransfers = $derived((dataset?.assetTransfers ?? []).filter((a) => isUserEditable(a.kaynak)))
  const manualBrokers = $derived((dataset?.brokers ?? []).filter((b) => isUserEditable(b.kaynak)))

  const txnRows = $derived(
    manualTxns.map((t) => ({ key: t.id, tarih: t.tarih, summary: `${t.yon} ${t.enstruman} · ${t.lot} lot · ${money(t.net_usd)}` })),
  )
  const flowRows = $derived(
    manualFlows.map((c) => ({
      key: c.id,
      tarih: c.tarih,
      summary: `${c.tur} · ${c.hesap}${c.hedefHesap ? ' → ' + c.hedefHesap : ''} · ${money(c.tutar_usd)}`,
      canEdit: c.tur !== 'DUZELTME',
    })),
  )
  const transferRows = $derived(
    manualTransfers.map((a) => ({ key: a.id, tarih: a.tarih, summary: `${a.enstruman} · ${a.kaynakHesap} → ${a.hedefHesap}` })),
  )
  const brokerRows = $derived(
    manualBrokers.map((b) => ({ key: b.kod, tarih: '—', summary: `${b.kod} — ${b.ad} (${b.tur})` })),
  )
  const portfolioRows = $derived(
    (dataset?.portfolios ?? []).map((p) => ({ key: p.kod, tarih: '—', summary: `${p.kod} — ${p.ad}${p.aktif ? '' : ' (Pasif)'}` })),
  )

  function requestEdit(k: Kind, key: string) {
    const record =
      k === 'islem' ? manualTxns.find((t) => t.id === key)
      : k === 'nakit' ? manualFlows.find((c) => c.id === key)
      : k === 'transfer' ? manualTransfers.find((a) => a.id === key)
      : k === 'kurum' ? manualBrokers.find((b) => b.kod === key)
      : dataset?.portfolios.find((p) => p.kod === key)
    if (!record) return
    if (k === 'nakit' && (record as Cashflow).tur === 'DUZELTME') return
    deleteTarget = null
    successMessage = null
    editingRecord = { kind: k, record }
  }

  function requestDelete(k: Kind, row: { key: string; tarih: string; summary: string }) {
    editingRecord = null
    successMessage = null
    deleteError = null
    deleteTarget = { kind: k, key: row.key, label: row.summary }
  }

  async function confirmDelete() {
    if (!deleteTarget || !source || !store || !dataset) return
    deleting = true
    deleteError = null
    try {
      const { kind: k, key } = deleteTarget
      const allowUser = { allowKaynak: ['telegram', 'manual'] }
      if (k === 'islem') {
        const transfers = dataset.assetTransfers ?? []
        const prospective = dataset.transactions.filter((t) => t.id !== key)
        const baselineErrors = derivePositions(dataset.transactions, transfers).errors.length
        const prospectiveErrors = derivePositions(prospective, transfers).errors.length
        if (prospectiveErrors > baselineErrors) {
          deleteError = 'Bu kayıt silinirse daha sonraki bir satış geçersiz hale gelir.'
          deleting = false
          return
        }
        await deleteRecord<Transaction>(store, source, 'transactions', (t) => t.id === key, allowUser)
      } else if (k === 'nakit') {
        const targetFlow = dataset.cashflows.find((c) => c.id === key)
        if (targetFlow?.tur === 'DUZELTME') {
          const idsToDelete = new Set<string>([key])
          for (const c of dataset.cashflows) {
            if (c.id === key) continue
            if (
              c.ikizId === key ||
              (targetFlow.ikizId && c.id === targetFlow.ikizId) ||
              (c.kaynak === 'otomatik-mahsup' &&
                c.tur === 'DUZELTME' &&
                c.hesap === 'TOPLU' &&
                c.tarih === targetFlow.tarih &&
                Math.abs(c.tutar_usd + targetFlow.tutar_usd) < 0.015)
            ) {
              idsToDelete.add(c.id)
            }
          }
          await deleteRecords<Cashflow>(store, source, 'cashflows', (c) => idsToDelete.has(c.id), {
            allowKaynak: ['telegram', 'manual', 'otomatik-mahsup'],
          })
        } else if (targetFlow?.ikizId && (dataset.personalTx ?? []).some((p) => p.id === targetFlow.ikizId)) {
          const twinPxId = targetFlow.ikizId
          await writeMultiAndCommit(store, source, [
            {
              file: 'cashflows',
              build: (curr) => (curr as Cashflow[]).filter((c) => c.id !== key),
            },
            {
              file: 'personal_tx',
              build: (curr) => (curr as PersonalTx[]).filter((p) => p.id !== twinPxId),
            },
          ])
        } else {
          await deleteRecord<Cashflow>(store, source, 'cashflows', (c) => c.id === key, allowUser)
        }
      } else if (k === 'transfer') {
        const prospectiveTransfers = (dataset.assetTransfers ?? []).filter((a) => a.id !== key)
        const baselineErrors = derivePositions(dataset.transactions, dataset.assetTransfers ?? []).errors.length
        const prospectiveErrors = derivePositions(dataset.transactions, prospectiveTransfers).errors.length
        if (prospectiveErrors > baselineErrors) {
          deleteError = 'Bu transfer silinirse daha sonraki bir satış geçersiz hale gelir.'
          deleting = false
          return
        }
        await deleteRecord<AssetTransfer>(store, source, 'assetTransfers', (a) => a.id === key, allowUser)
      } else if (k === 'kurum') {
        const referenced =
          dataset.transactions.some((t) => t.hesap === key) ||
          dataset.cashflows.some((c) => c.hesap === key || c.hedefHesap === key) ||
          dataset.assetTransfers.some((a) => a.kaynakHesap === key || a.hedefHesap === key)
        if (referenced) {
          deleteError = 'Bu kurum işlem, nakit hareketi veya transfer kayıtlarında kullanılıyor — önce onları düzenleyin veya silin.'
          deleting = false
          return
        }
        await deleteRecord<Broker>(store, source, 'brokers', (b) => b.kod === key, allowUser)
      } else {
        const referenced = dataset.transactions.some((t) => t.portfoy === key)
        if (referenced) {
          deleteError = 'Bu portföy işlem kayıtlarında kullanılıyor — önce onları düzenleyin veya silin.'
          deleting = false
          return
        }
        await deleteRecord<Portfolio>(store, source, 'portfolios', (p) => p.kod === key, { allowImported: true })
      }
      deleteTarget = null
      successMessage = 'Kayıt silindi.'
    } catch (e) {
      deleteError = e instanceof Error ? e.message : String(e)
    } finally {
      deleting = false
    }
  }

  const ACIKLAMA: Record<Kind, string> = {
    islem: 'Hisse, fon ya da altın alışı ve satışı',
    nakit: 'Para yatırma, çekme, temettü',
    transfer: 'Varlığı bir kurumdan diğerine taşıma',
    kurum: 'Yeni banka ya da aracı kurum',
    portfoy: 'Yeni portföy tanımlama',
  }
</script>

{#if dataset && view && source && store}
  <section class="ekle">
    <SectionHeader title="Kayıtlar" />
    {#if successMessage}<p class="success">{successMessage}</p>{/if}
    <div class="picker">
      {#each Object.entries(labels) as [k, label]}
        <button class:active={kind === k} onclick={() => pick(k as Kind)}>
          {label}
          {#if levhaModu()}<small>{ACIKLAMA[k as Kind]}</small>{/if}
        </button>
      {/each}
    </div>
    {#if levhaModu()}<h3 class="v3-alt-baslik">Girdiğin kayıtları düzelt</h3>{/if}
    <div class="picker manage-picker">
      {#each Object.entries(manageLabels) as [k, label]}
        <button class:active={manageKind === k} onclick={() => manage(k as Kind)}>{label}</button>
      {/each}
    </div>

    {#if editingRecord}
      {#key editingRecord.kind + ':' + ('id' in editingRecord.record ? editingRecord.record.id : editingRecord.record.kod)}
        <div class="form-area">
          {#if editingRecord.kind === 'islem'}
            <IslemFormu {dataset} {view} {source} {store} editing={editingRecord.record as Transaction} onSaved={editSaved} />
          {:else if editingRecord.kind === 'nakit'}
            <NakitHareketiFormu {dataset} {source} {store} editing={editingRecord.record as Cashflow} onSaved={editSaved} />
          {:else if editingRecord.kind === 'transfer'}
            <VarlikTransferiFormu {dataset} {view} {source} {store} editing={editingRecord.record as AssetTransfer} onSaved={editSaved} />
          {:else if editingRecord.kind === 'kurum'}
            <KurumFormu {dataset} {source} {store} editing={editingRecord.record as Broker} onSaved={editSaved} />
          {:else}
            <PortfoyFormu {dataset} {source} {store} editing={editingRecord.record as Portfolio} onSaved={editSaved} />
          {/if}
        </div>
      {/key}
      <button onclick={resetPanels}>Vazgeç</button>
    {:else if kind === 'islem'}
      <div class="form-area">
        <IslemFormu {dataset} {view} {source} {store} onSaved={saved} />
      </div>
    {:else if kind === 'nakit'}
      <div class="form-area">
        <NakitHareketiFormu {dataset} {source} {store} onSaved={saved} />
      </div>
    {:else if kind === 'transfer'}
      <div class="form-area">
        <VarlikTransferiFormu {dataset} {view} {source} {store} onSaved={saved} />
      </div>
    {:else if kind === 'kurum'}
      <div class="form-area">
        <KurumFormu {dataset} {source} {store} onSaved={saved} />
      </div>
    {:else if kind === 'portfoy'}
      <div class="form-area">
        <PortfoyFormu {dataset} {source} {store} onSaved={saved} />
      </div>
    {:else if manageKind}
      <div class="form-area">
        {#if manageKind === 'islem'}
          <ManualRecordList title="İşlemlerim" rows={txnRows} onEdit={(key) => requestEdit('islem', key)} onDelete={(row) => requestDelete('islem', row)} />
        {:else if manageKind === 'nakit'}
          <ManualRecordList title="Nakit Hareketlerim" rows={flowRows} onEdit={(key) => requestEdit('nakit', key)} onDelete={(row) => requestDelete('nakit', row)} />
        {:else if manageKind === 'transfer'}
          <ManualRecordList title="Transferlerim" rows={transferRows} onEdit={(key) => requestEdit('transfer', key)} onDelete={(row) => requestDelete('transfer', row)} />
        {:else if manageKind === 'kurum'}
          <ManualRecordList title="Kurumlarım" rows={brokerRows} onEdit={(key) => requestEdit('kurum', key)} onDelete={(row) => requestDelete('kurum', row)} />
        {:else}
          <ManualRecordList title="Portföylerim" rows={portfolioRows} onEdit={(key) => requestEdit('portfoy', key)} onDelete={(row) => requestDelete('portfoy', row)} />
        {/if}
        {#if deleteTarget}
          <div class="confirm-delete">
            <p><strong>{deleteTarget.label}</strong> kalıcı olarak silinsin mi? Bu işlem geri alınamaz.</p>
            {#if deleteError}<p class="error">{deleteError}</p>{/if}
            <button onclick={() => (deleteTarget = null)} disabled={deleting}>Vazgeç</button>
            <button class="danger" onclick={confirmDelete} disabled={deleting}>{deleting ? 'Siliniyor…' : 'Evet, sil'}</button>
          </div>
        {/if}
      </div>
    {/if}
  </section>
{:else}
  <EmptyState title="Ekle" detail="Veri bekleniyor." />
{/if}

<style>
  .ekle {
    padding: var(--space-05) var(--space-05) var(--space-07);
    max-width: min(760px, 96vw);
    margin: 0 auto;
  }
  .success {
    color: var(--gain);
    font-size: var(--font-14);
    margin: var(--space-03) 0 0;
  }
  .picker {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-03);
    margin: var(--space-03) 0 var(--space-04);
  }
  .manage-picker {
    margin-bottom: var(--space-05);
  }
  .picker button {
    appearance: none;
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-size: var(--font-14);
    padding: var(--space-03) var(--space-05);
    cursor: pointer;
  }
  .picker button.active {
    border-color: var(--gold);
    box-shadow: inset 0 -2px 0 var(--gold);
  }
  .form-area {
    background: var(--surface);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    padding: var(--space-05);
  }
  .confirm-delete {
    margin-top: var(--space-05);
    padding-top: var(--space-04);
    border-top: 1px solid var(--hairline);
    font-size: var(--font-14);
  }
  .confirm-delete .error {
    color: var(--loss);
  }
  .confirm-delete button {
    appearance: none;
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    background: var(--surface);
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
</style>
