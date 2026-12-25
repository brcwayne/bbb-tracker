<script lang="ts">
  import type { Writable } from 'svelte/store'
  import type { Dataset, PaymentPlan, PersonalTx } from '../../lib/data/types'
  import type { AppState } from '../../lib/data/store'
  import type { DataSource } from '../../lib/data/source'
  import { writeMultiAndCommit, load } from '../../lib/data/store'
  import { ConflictError } from '../../lib/data/drive'
  import { activePlans, instalmentSchedule } from '../../lib/data/personal'
  import { tryFmt, usd, monthLabel, fmtCurrency, todayLocalIso } from '../../lib/format'
  import { toTry, settings, levhaModu } from '../../lib/settings.svelte'
  import Kapak from '../../lib/v3/Kapak.svelte'
  import Plaka from '../../lib/v3/Plaka.svelte'
  import BarChart from '../../lib/charts/BarChart.svelte'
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

  let cancellingPlan = $state<PaymentPlan | null>(null)
  let cancelling = $state(false)
  let cancelError = $state<string | null>(null)

  const plans = $derived<PaymentPlan[]>(
    dataset?.paymentPlans !== undefined ? dataset.paymentPlans : dataset?.paymentPlans ?? [],
  )
  const rows = $derived<PersonalTx[]>(
    dataset?.personalTx ?? [],
  )
  const categories = $derived(dataset?.categories ?? [])
  const catName = (kod: string) => categories.find((c) => c.kod === kod)?.ad ?? kod
  const people = $derived(dataset?.people ?? [])
  const personName = (kod: string) => people.find((p) => p.kod === kod)?.ad ?? kod

  const active = $derived(activePlans(plans, rows, today))
  const showSahip = $derived(new Set(active.map((item) => item.plan.sahip).filter(Boolean)).size >= 2)
  const schedule = $derived(instalmentSchedule(rows, today, 12))

  const scheduleBars = $derived.by(() => {
    const monthly = new Map<string, number>()
    for (const s of schedule) {
      const tryAmount = toTry(s.toplam, s.para)
      monthly.set(s.ay, (monthly.get(s.ay) ?? 0) + tryAmount)
    }
    return Array.from(monthly.entries())
      .sort(([ayA], [ayB]) => ayA.localeCompare(ayB))
      .map(([ay, val]) => ({
        label: monthLabel(ay + '-01'),
        value: Math.round(val * 100) / 100,
      }))
  })
  const hasSchedule = $derived(scheduleBars.some((b) => b.value > 0))

  function getFutureRows(planId: string): PersonalTx[] {
    return rows.filter((r) => r.taksitPlaniId === planId && r.tarih > today)
  }

  async function confirmCancel() {
    if (!cancellingPlan || !store || !source) return
    cancelling = true
    cancelError = null
    const targetPlan = cancellingPlan
    try {
      await writeMultiAndCommit(store, source, [
        {
          file: 'personal_tx',
          build: (curr) =>
            (curr as PersonalTx[]).filter(
              (r) => !(r.taksitPlaniId === targetPlan.id && r.tarih > today),
            ),
        },
        {
          file: 'payment_plans',
          build: (curr) => (curr as PaymentPlan[]).filter((p) => p.id !== targetPlan.id),
        },
      ])
      cancellingPlan = null
    } catch (err: any) {
      if (err instanceof ConflictError || err?.name === 'ConflictError') {
        if (store && source) {
          try {
            await load(store, source)
          } catch {}
        }
        cancelError = 'Bu dosya başka bir yerden değişti, sayfa yenilendi — düzenlemeyi tekrar yapar mısın?'
      } else {
        cancelError = err?.message || 'Plan iptal edilirken bir hata oluştu'
      }
    } finally {
      cancelling = false
    }
  }
</script>

{#if active.length === 0}
  <div class="empty-container">
    <EmptyState
      title="Henüz aktif plan yok"
      detail="Telegram botundan taksitli harcama girdikçe planlar burada listelenecek."
    />
  </div>
{:else}
  <div class="page-container">
    {#if !isDrive}
      <div class="offline-note">
        <span>Düzenleme için Drive bağlantısı gerekiyor (yerel kaynakta sadece okuma yapılır).</span>
      </div>
    {/if}

    <!-- 12 Aylık Taksit Yükü Grafiği -->
    {#if hasSchedule}
      <section class="chart-card" data-chart="taksit-yuk">
        <h3 class="section-title">Önümüzdeki 12 Ayın Taksit Yükü (₺)</h3>
        <BarChart bars={scheduleBars} fmt={(v) => tryFmt(v, { whole: true })} />
      </section>
    {/if}

    {#if levhaModu()}
      <Kapak
        baslik="Kalan taksit borcun"
        buyuk={tryFmt(active.reduce((t, i) => t + toTry(i.kalan, i.plan.paraBirimi), 0))}
        alt={`${active.length} plan`}
      />
      <Plaka
        etiket="Planların kalan borca göre haritası"
        yukseklik={260}
        dilimler={active.map((i) => ({
          key: i.plan.id,
          ad: i.plan.aciklama,
          deger: toTry(i.kalan, i.plan.paraBirimi),
          yazi: fmtCurrency(i.kalan, i.plan.paraBirimi),
          alt: `${i.ilerleme} ödendi`,
        }))}
      />
    {/if}

    <!-- Aktif Taksit Planları -->
    <section class="plans-section">
      <h3 class="section-title">Aktif Planlar ({active.length})</h3>
      <div class="plans-grid">
        {#each active as item}
          {@const p = item.plan}
          {@const paidPercent = Math.min(100, Math.round((item.odenen / (p.toplamTutar || 1)) * 100))}
          {@const futureCount = getFutureRows(p.id).length}
          <div class="plan-card">
            <div class="plan-header">
              <div class="plan-titles">
                <h4 class="plan-name">{p.aciklama}</h4>
                <span class="plan-meta">{catName(p.kategori)} · {p.hesap}{#if showSahip} · {personName(p.sahip)}{/if}</span>
              </div>
              <span class="progress-badge num">{item.ilerleme}</span>
            </div>

            <!-- İlerleme Çubuğu -->
            <div class="progress-track" aria-hidden="true">
              <div class="progress-fill" style:width="{paidPercent}%"></div>
            </div>

            <!-- Tutar Detayları -->
            <div class="figures-row">
              <div class="figure-item">
                <span class="fig-label">Toplam</span>
                <span class="fig-val num">{fmtCurrency(p.toplamTutar, p.paraBirimi)}</span>
              </div>
              <div class="figure-item">
                <span class="fig-label">Ödenen</span>
                <span class="fig-val num gain">{fmtCurrency(item.odenen, p.paraBirimi)}</span>
              </div>
              <div class="figure-item">
                <span class="fig-label">Kalan</span>
                <span class="fig-val num loss">{fmtCurrency(item.kalan, p.paraBirimi)}</span>
              </div>
              <div class="figure-item">
                <span class="fig-label">Aylık</span>
                <span class="fig-val num">{fmtCurrency(p.taksitTutari, p.paraBirimi)}</span>
              </div>
            </div>

            <!-- Plan İptal / Onay Bölümü -->
            {#if cancellingPlan?.id === p.id}
              <div class="confirm-box" role="alert">
                <p class="confirm-msg">
                  <strong>{p.aciklama}</strong> planı iptal edilecek. {futureCount} gelecek taksit silinecek, geçmiş taksitler korunacak. Onaylıyor musunuz?
                </p>
                {#if cancelError}
                  <p class="error-msg">{cancelError}</p>
                {/if}
                <div class="confirm-actions">
                  <button
                    type="button"
                    class="btn-vazgec"
                    disabled={cancelling}
                    onclick={() => { cancellingPlan = null; cancelError = null }}
                  >
                    Vazgeç
                  </button>
                  <button
                    type="button"
                    class="btn-confirm-delete"
                    disabled={cancelling}
                    onclick={confirmCancel}
                  >
                    {cancelling ? 'İptal ediliyor…' : 'Evet, İptal Et'}
                  </button>
                </div>
              </div>
            {:else}
              <div class="plan-card-footer">
                <button
                  type="button"
                  class="btn-cancel-plan"
                  disabled={!isDrive}
                  title={!isDrive ? 'Düzenleme için Drive bağlantısı gerekiyor' : 'Planı iptal et'}
                  onclick={() => { cancellingPlan = p; cancelError = null }}
                >
                  Planı İptal Et
                </button>
              </div>
            {/if}
          </div>
        {/each}
      </div>
    </section>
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
  .section-title {
    font-size: var(--font-16);
    font-weight: 600;
    margin: 0 0 var(--space-04) 0;
    color: var(--ink-soft);
  }
  .chart-card {
    background: var(--surface);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-md);
    padding: var(--space-05) var(--space-05);
  }
  .plans-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
    gap: var(--space-05);
  }
  .plan-card {
    background: var(--surface);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-md);
    padding: var(--space-05) var(--space-05);
    display: flex;
    flex-direction: column;
    gap: var(--space-04);
  }
  .plan-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
  }
  .plan-titles {
    display: flex;
    flex-direction: column;
    gap: var(--space-02);
  }
  .plan-name {
    font-size: var(--font-16);
    font-weight: 600;
    margin: 0;
    color: var(--ink);
  }
  .plan-meta {
    font-size: var(--font-12);
    color: var(--ink-soft);
  }
  .progress-badge {
    font-size: var(--font-14);
    font-weight: 600;
    background: var(--surface-2);
    color: var(--accent-defter);
    border: 1px solid var(--hairline);
    padding: var(--space-02) var(--space-03);
    border-radius: var(--radius-md);
  }
  .progress-track {
    height: 6px;
    background: var(--surface-2);
    border-radius: var(--radius-sm);
    overflow: hidden;
  }
  .progress-fill {
    height: 100%;
    background: var(--accent-defter);
    border-radius: var(--radius-sm);
    transition: width 0.3s ease;
  }
  .figures-row {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: var(--space-03);
    padding-top: var(--space-03);
    border-top: 1px solid var(--hairline);
  }
  .figure-item {
    display: flex;
    flex-direction: column;
    gap: var(--space-01);
  }
  .fig-label {
    font-size: var(--font-12);
    color: var(--ink-soft);
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }
  .fig-val {
    font-size: var(--font-14);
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
  .offline-note {
    background: var(--surface-2);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    padding: var(--space-03) var(--space-04);
    font-size: var(--font-14);
    color: var(--ink-soft);
  }
  .plan-card-footer {
    display: flex;
    justify-content: flex-end;
    padding-top: var(--space-03);
    border-top: 1px dashed var(--hairline);
  }
  .btn-cancel-plan {
    background: transparent;
    border: 1px solid var(--hairline);
    color: var(--ink-soft);
    padding: var(--space-02) var(--space-04);
    border-radius: var(--radius-sm);
    font-size: var(--font-12);
    font-weight: 500;
    cursor: pointer;
    transition: all 0.15s ease;
  }
  .btn-cancel-plan:hover:not(:disabled) {
    border-color: var(--loss);
    color: var(--loss);
    background: rgba(239, 68, 68, 0.08);
  }
  .btn-cancel-plan:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .confirm-box {
    background: rgba(239, 68, 68, 0.06);
    border: 1px solid rgba(239, 68, 68, 0.25);
    border-radius: var(--radius-sm);
    padding: var(--space-04) var(--space-04);
    display: flex;
    flex-direction: column;
    gap: var(--space-03);
  }
  .confirm-msg {
    margin: 0;
    font-size: var(--font-14);
    line-height: 1.4;
    color: var(--ink);
  }
  .confirm-actions {
    display: flex;
    gap: var(--space-03);
    justify-content: flex-end;
  }
  .btn-vazgec {
    background: var(--surface);
    border: 1px solid var(--hairline);
    color: var(--ink);
    padding: var(--space-02) var(--space-04);
    border-radius: var(--radius-sm);
    font-size: var(--font-12);
    font-weight: 500;
    cursor: pointer;
  }
  .btn-vazgec:hover:not(:disabled) {
    background: var(--surface-2);
  }
  .btn-confirm-delete {
    background: var(--loss);
    border: 1px solid var(--loss);
    color: #fff;
    padding: var(--space-02) var(--space-04);
    border-radius: var(--radius-sm);
    font-size: var(--font-12);
    font-weight: 500;
    cursor: pointer;
  }
  .btn-confirm-delete:hover:not(:disabled) {
    filter: brightness(1.1);
  }
  .btn-vazgec:disabled,
  .btn-confirm-delete:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .error-msg {
    margin: 0;
    font-size: var(--font-12);
    color: var(--loss);
  }
</style>
