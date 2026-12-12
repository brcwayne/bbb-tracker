import { describe, it, expect } from 'vitest'
import { get } from 'svelte/store'
import { createAppStore, load, pickSource, deriveAll, appendRecord, updateRecord, deleteRecord } from './store'
import { NeedsAuthError, ConflictError } from './drive'
import { fixture } from '../../fixtures/dataset'
import type { DataSource } from './source'

const okSource: DataSource = { id: 'local', load: () => Promise.resolve(fixture) }
const badSource: DataSource = { id: 'local', load: () => Promise.reject(new Error('data/meta.json okunamadı (404)')) }
const authSource: DataSource = { id: 'drive', load: () => Promise.reject(new NeedsAuthError('oturum süresi doldu')) }

describe('app store', () => {
  it('loads and derives', async () => {
    const s = createAppStore()
    await load(s, okSource)
    const v = get(s)
    expect(v.status).toBe('ready')
    expect(v.derived!.positions.realizedTotalUsd).toBeCloseTo(475, 6) // 175 + 300
    expect(v.sourceText).toContain('Yerel dosya')
  })
  it('captures load errors', async () => {
    const s = createAppStore()
    await load(s, badSource)
    const v = get(s)
    expect(v.status).toBe('error')
    expect(v.error).toMatch(/okunamadı/)
    expect(v.errorKind).toBeUndefined()
  })
  it('tags NeedsAuthError so App can route to ConnectDrive', async () => {
    const s = createAppStore()
    await load(s, authSource)
    const v = get(s)
    expect(v.status).toBe('error')
    expect(v.errorKind).toBe('auth')
  })
})

describe('deriveAll — period range', () => {
  it('all-time keeps every snapshot and closed trade', () => {
    const d = deriveAll(fixture)
    expect(d.snapshots).toHaveLength(fixture.snapshots.length)
    expect(d.closedInRange.map((c) => c.kod).sort()).toEqual(['ASTOR', 'XAU'])
  })

  it('a 2023+ window drops the older snapshot and the 2021 ASTOR exit', () => {
    const d = deriveAll(fixture, { from: '2023-01-01', to: '9999-12-31' })
    expect(d.snapshots).toHaveLength(1)
    expect(d.snapshots[0].tarih).toBe('2024-01-31')
    expect(d.closedInRange.map((c) => c.kod)).toEqual(['XAU'])
    expect(d.winLoss.wins).toBe(1)
    // open positions + realized total stay all-time
    expect(d.positions.realizedTotalUsd).toBeCloseTo(475, 6)
  })
})

describe('deriveAll — P1.6 blocks', () => {
  it('carries the dashboard totals, this-month, transfers and dividends', () => {
    const d = deriveAll(fixture)
    expect(d.dashboard.toplamSermaye).toBeCloseTo(5000, 6)
    expect(d.dashboard.gerceklesmemisKz).toBeNull() // priceless in deriveAll
    expect(d.monthPerf?.ay).toBe('Oca 2024')
    expect(d.transfers.totalIn).toBeCloseTo(5000, 6)
    expect(d.divs.total).toBeCloseTo(4, 6)
  })

  it('carries cashByHesap and moneyTransfers', () => {
    const d = deriveAll(fixture)
    expect(d.cashByHesap).toBeDefined()
    expect(d.moneyTransfers).toEqual([
      {
        tarih: '2026-03-01',
        kaynakHesap: 'MIDAS',
        hedefHesap: 'GARAN',
        tutarUsd: 100,
        aciklama: 'Midas USD -> Garan TL',
      },
    ])
  })
})

describe('appendRecord', () => {
  it('throws when the source cannot save (e.g. local)', async () => {
    const store = createAppStore()
    await load(store, { id: 'local', load: () => Promise.resolve(fixture) })
    const local = { id: 'local' as const, load: () => Promise.resolve(fixture) }
    await expect(appendRecord(store, local, 'transactions', {} as any)).rejects.toThrow(/sadece Google Drive/)
  })

  it('appends the record, saves, and updates the store on success', async () => {
    const store = createAppStore()
    await load(store, { id: 'local', load: () => Promise.resolve(fixture) })
    let saved: unknown
    const drive = {
      id: 'drive' as const,
      load: () => Promise.resolve(fixture),
      save: async (_name: string, data: unknown) => {
        saved = data
      },
    }
    const newTx = { id: 't_new', tarih: '2026-05-01' } as any
    await appendRecord(store, drive, 'transactions', newTx)
    expect((saved as any[]).some((t) => t.id === 't_new')).toBe(true)
    const state = get(store)
    expect(state.dataset?.transactions.some((t) => t.id === 't_new')).toBe(true)
  })

  it('retries once on ConflictError by reloading fresh data', async () => {
    const store = createAppStore()
    await load(store, { id: 'local', load: () => Promise.resolve(fixture) })
    let saveCalls = 0
    const drive = {
      id: 'drive' as const,
      load: () => Promise.resolve(fixture),
      save: async () => {
        saveCalls++
        if (saveCalls === 1) throw new ConflictError('transactions')
      },
    }
    await appendRecord(store, drive, 'transactions', { id: 't_new2' } as any)
    expect(saveCalls).toBe(2)
  })

  it('surfaces an error after a second ConflictError', async () => {
    const store = createAppStore()
    await load(store, { id: 'local', load: () => Promise.resolve(fixture) })
    const drive = {
      id: 'drive' as const,
      load: () => Promise.resolve(fixture),
      save: async () => {
        throw new ConflictError('transactions')
      },
    }
    await expect(appendRecord(store, drive, 'transactions', { id: 't_new3' } as any)).rejects.toBeInstanceOf(
      ConflictError,
    )
  })
})

describe('updateRecord', () => {
  it('replaces a manual record matched by id and updates the store', async () => {
    const editingTxn = { ...fixture.transactions[0], id: 't_manual', kaynak: 'manual' }
    const ds = { ...fixture, transactions: [...fixture.transactions, editingTxn] }
    const store = createAppStore()
    await load(store, { id: 'local', load: () => Promise.resolve(ds) })
    let saved: unknown
    const drive = {
      id: 'drive' as const,
      load: () => Promise.resolve(ds),
      save: async (_n: string, data: unknown) => { saved = data },
    }
    const patch = { ...editingTxn, lot: 99 }
    await updateRecord(store, drive, 'transactions', (t: typeof patch) => t.id === 't_manual', patch)
    expect((saved as (typeof ds.transactions)).find((t) => t.id === 't_manual')?.lot).toBe(99)
    expect(get(store).dataset?.transactions.find((t) => t.id === 't_manual')?.lot).toBe(99)
  })

  it('refuses to update a migration record', async () => {
    const store = createAppStore()
    await load(store, { id: 'local', load: () => Promise.resolve(fixture) })
    const drive = { id: 'drive' as const, load: () => Promise.resolve(fixture), save: async () => {} }
    const patch = { ...fixture.transactions[0], lot: 99 }
    await expect(
      updateRecord(store, drive, 'transactions', (t: typeof patch) => t.id === 't_a', patch),
    ).rejects.toThrow('Sadece manuel kayıtlar düzenlenebilir.')
  })

  it('updates a migration record when allowImported is set', async () => {
    const store = createAppStore()
    await load(store, { id: 'local', load: () => Promise.resolve(fixture) })
    let saved: unknown
    const drive = {
      id: 'drive' as const,
      load: () => Promise.resolve(fixture),
      save: async (_n: string, data: unknown) => { saved = data },
    }
    const patch = { ...fixture.transactions[0], lot: 77 }
    await updateRecord(
      store,
      drive,
      'transactions',
      (t: typeof patch) => t.id === 't_a',
      patch,
      { allowImported: true },
    )
    expect((saved as typeof fixture.transactions).find((t) => t.id === 't_a')?.lot).toBe(77)
  })

  it('reloads and retries once on a conflict', async () => {
    const editingTxn = { ...fixture.transactions[0], id: 't_manual', kaynak: 'manual' }
    const ds = { ...fixture, transactions: [...fixture.transactions, editingTxn] }
    const store = createAppStore()
    await load(store, { id: 'local', load: () => Promise.resolve(ds) })
    let calls = 0
    const drive = {
      id: 'drive' as const,
      load: () => Promise.resolve(ds),
      save: async () => {
        calls++
        if (calls === 1) throw new ConflictError('transactions')
      },
    }
    const patch = { ...editingTxn, lot: 42 }
    await updateRecord(store, drive, 'transactions', (t: typeof patch) => t.id === 't_manual', patch)
    expect(calls).toBe(2)
    expect(get(store).dataset?.transactions.find((t) => t.id === 't_manual')?.lot).toBe(42)
  })

  it('updates a broker matched by kod, not id', async () => {
    const manualBroker = { kod: 'B_MANUAL', ad: 'Manuel Broker', tur: 'BROKER', sahip: 'Enis', aktif: true, kaynak: 'manual' }
    const ds = { ...fixture, brokers: [...fixture.brokers, manualBroker] }
    const store = createAppStore()
    await load(store, { id: 'local', load: () => Promise.resolve(ds) })
    let saved: unknown
    const drive = {
      id: 'drive' as const,
      load: () => Promise.resolve(ds),
      save: async (_n: string, data: unknown) => { saved = data },
    }
    const patch = { ...manualBroker, ad: 'Renamed' }
    await updateRecord(store, drive, 'brokers', (b: typeof patch) => b.kod === 'B_MANUAL', patch)
    expect((saved as (typeof ds.brokers)).find((b) => b.kod === 'B_MANUAL')?.ad).toBe('Renamed')
  })

  it('refuses to update a broker with no kaynak (migration)', async () => {
    const store = createAppStore()
    await load(store, { id: 'local', load: () => Promise.resolve(fixture) })
    const drive = { id: 'drive' as const, load: () => Promise.resolve(fixture), save: async () => {} }
    const patch = { ...fixture.brokers[0], ad: 'Renamed' }
    await expect(
      updateRecord(store, drive, 'brokers', (b: typeof patch) => b.kod === 'MIDAS', patch),
    ).rejects.toThrow('Sadece manuel kayıtlar düzenlenebilir.')
  })
})

describe('deleteRecord', () => {
  it('removes a manual record and updates the store', async () => {
    const editingTxn = { ...fixture.transactions[0], id: 't_manual', kaynak: 'manual' }
    const ds = { ...fixture, transactions: [...fixture.transactions, editingTxn] }
    const store = createAppStore()
    await load(store, { id: 'local', load: () => Promise.resolve(ds) })
    let saved: unknown
    const drive = {
      id: 'drive' as const,
      load: () => Promise.resolve(ds),
      save: async (_n: string, data: unknown) => { saved = data },
    }
    await deleteRecord(store, drive, 'transactions', (t: (typeof ds.transactions)[number]) => t.id === 't_manual')
    expect((saved as (typeof ds.transactions)).some((t) => t.id === 't_manual')).toBe(false)
    expect(get(store).dataset?.transactions.some((t) => t.id === 't_manual')).toBe(false)
  })

  it('refuses to delete a migration record', async () => {
    const store = createAppStore()
    await load(store, { id: 'local', load: () => Promise.resolve(fixture) })
    const drive = { id: 'drive' as const, load: () => Promise.resolve(fixture), save: async () => {} }
    await expect(
      deleteRecord(store, drive, 'transactions', (t: (typeof fixture.transactions)[number]) => t.id === 't_a'),
    ).rejects.toThrow('Sadece manuel kayıtlar silinebilir.')
  })

  it('deletes a migration record when allowImported is set', async () => {
    const store = createAppStore()
    await load(store, { id: 'local', load: () => Promise.resolve(fixture) })
    let saved: unknown
    const drive = {
      id: 'drive' as const,
      load: () => Promise.resolve(fixture),
      save: async (_n: string, data: unknown) => { saved = data },
    }
    await deleteRecord(
      store,
      drive,
      'transactions',
      (t: (typeof fixture.transactions)[number]) => t.id === 't_a',
      { allowImported: true },
    )
    expect((saved as typeof fixture.transactions).some((t) => t.id === 't_a')).toBe(false)
  })

  it('throws if the record is already gone', async () => {
    const store = createAppStore()
    await load(store, { id: 'local', load: () => Promise.resolve(fixture) })
    const drive = { id: 'drive' as const, load: () => Promise.resolve(fixture), save: async () => {} }
    await expect(
      deleteRecord(store, drive, 'transactions', (t: (typeof fixture.transactions)[number]) => t.id === 'missing'),
    ).rejects.toThrow('Kayıt bulunamadı')
  })
})

describe('allowKaynak and personal writes (Task 5)', () => {
  const row = {
    id: 'px_a',
    tarih: '2026-09-01',
    tur: 'GIDER' as const,
    tutar: 100,
    paraBirimi: 'TRY' as const,
    kategori: 'market',
    aciklama: 'Market',
    hesap: 'NAKIT',
    sahip: 'ENIS',
    taksitPlaniId: null,
    taksitNo: null,
    taksitToplam: null,
    not: '',
    kaynak: 'telegram',
    olusturulma: '2026-09-01T10:00:00Z',
  }
  const migratedRow = { ...fixture.transactions[0], lot: 99 }

  function setup(initialRows = [row]) {
    const ds = {
      ...fixture,
      personalTx: initialRows,
    }
    const store = createAppStore()
    const saved: Record<string, any> = {}
    const source = {
      id: 'drive' as const,
      load: () => Promise.resolve(ds),
      save: async (name: string, data: unknown) => {
        saved[name] = data
      },
    }
    return { store, source, saved, ds }
  }

  it('varsayılan olarak telegram kaydını düzenlemeyi reddeder', async () => {
    const { store, source } = setup()
    await load(store, source)
    await expect(
      updateRecord(store, source, 'personal_tx', (r: typeof row) => r.id === 'px_a', { ...row, tutar: 5 }),
    ).rejects.toThrow(/manuel/i)
  })

  it('allowKaynak verilince telegram kaydını düzenler', async () => {
    const { store, source, saved } = setup()
    await load(store, source)
    await updateRecord(
      store,
      source,
      'personal_tx',
      (r: typeof row) => r.id === 'px_a',
      { ...row, tutar: 5 },
      { allowKaynak: ['telegram', 'manual'] },
    )
    expect(saved.personal_tx[0].tutar).toBe(5)
  })

  it('allowKaynak silmede de geçerli', async () => {
    const { store, source, saved } = setup()
    await load(store, source)
    await deleteRecord(
      store,
      source,
      'personal_tx',
      (r: typeof row) => r.id === 'px_a',
      { allowKaynak: ['telegram'] },
    )
    expect(saved.personal_tx).toHaveLength(0)
  })

  it('yatırım tarafının davranışı değişmez', async () => {
    const { store, source } = setup()
    await load(store, source)
    await expect(
      updateRecord(store, source, 'transactions', (r: typeof migratedRow) => r.id === migratedRow.id, migratedRow),
    ).rejects.toThrow(/manuel/i)
  })

  it('kişisel dosyalara yazılabilir', async () => {
    const { store, source, saved } = setup([])
    await load(store, source)
    await appendRecord(store, source, 'personal_tx', row)
    expect(saved.personal_tx).toHaveLength(1)
  })
})

describe('pickSource', () => {
  it('defaults to drive in production builds when clientId is configured', () => {
    const src = pickSource({ search: '', stored: null, isDev: false, clientId: 'cid' })
    expect(src.id).toBe('drive')
  })

  it('respects explicit ?source=local in production builds', () => {
    const src = pickSource({ search: '?source=local', stored: null, isDev: false, clientId: 'cid' })
    expect(src.id).toBe('local')
  })

  it('falls back to local in production builds when clientId is missing', () => {
    const src = pickSource({ search: '', stored: null, isDev: false, clientId: '' })
    expect(src.id).toBe('local')
  })

  it('defaults to local in dev builds when no preference is set', () => {
    const src = pickSource({ search: '', stored: null, isDev: true, clientId: 'cid' })
    expect(src.id).toBe('local')
  })

  it('uses drive in dev builds when stored preference is drive', () => {
    const src = pickSource({ search: '', stored: 'drive', isDev: true, clientId: 'cid' })
    expect(src.id).toBe('drive')
  })
})

