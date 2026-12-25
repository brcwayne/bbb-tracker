<script lang="ts">
  import { onMount } from 'svelte'
  import {
    currentRoute,
    onRouteChange,
    ROUTES,
    HESAP_ROUTES,
    visibleRoutes,
    KISILER_ROUTE,
    type CurrentRouteResult,
  } from './router'
  import ThemeToggle from './lib/ui/ThemeToggle.svelte'
  import VolumeSwitch from './lib/ui/VolumeSwitch.svelte'
  import EmptyState from './lib/ui/EmptyState.svelte'
  import ConnectDrive from './lib/ui/ConnectDrive.svelte'
  import HesapDegistir from './lib/ui/HesapDegistir.svelte'
  import QuickActionDrawer from './lib/ui/QuickActionDrawer.svelte'
  import { createAppStore, load, pickSource, deriveAll } from './lib/data/store'
  import { DriveSource } from './lib/data/drive'
  import { settings,
    setCurrency,
    setBasis,
    setPeriod,
    PERIODS,
    periodRange,
    isLiveRate,
    applyUiAttributes,
    type PeriodKey, levhaModu } from './lib/settings.svelte'
  import { dateShort, tryFmt } from './lib/format'
  import {
    prices,
    refreshPrices,
    hydratePrices,
    pricesStale,
    priceApiEnabled,
  } from './lib/prices.svelte'
  import Panorama from './routes/Panorama.svelte'
  import Portfoyler from './routes/Portfoyler.svelte'
  import Kurumlar from './routes/Kurumlar.svelte'
  import Pozisyonlar from './routes/Pozisyonlar.svelte'
  import AylikRapor from './routes/AylikRapor.svelte'
  import Banka from './routes/Banka.svelte'
  import Temettu from './routes/Temettu.svelte'
  import Vergi from './routes/Vergi.svelte'
  import EkleKaydi from './routes/EkleKaydi.svelte'
  import Log from './routes/Log.svelte'
  import Ozet from './routes/hesaplar/Ozet.svelte'
  import Harcamalar from './routes/hesaplar/Harcamalar.svelte'
  import Taksitler from './routes/hesaplar/Taksitler.svelte'
  import Borclar from './routes/hesaplar/Borclar.svelte'
  import Kisiler from './routes/hesaplar/Kisiler.svelte'
  import KisiDetay from './routes/hesaplar/KisiDetay.svelte'
  import Tekrarlayanlar from './routes/hesaplar/Tekrarlayanlar.svelte'
  import Hesaplar from './routes/hesaplar/Hesaplar.svelte'
  import HesapDetay from './routes/hesaplar/HesapDetay.svelte'
  import UyariSeridi from './lib/ui/UyariSeridi.svelte'
  import { levhaUygula } from './lib/v3/levha'
  import { collectWarnings } from './lib/data/uyarilar'

  const TAB_ICONS: Record<string, string> = {
    panorama: '🧭',
    portfoyler: '💼',
    kurumlar: '🏛️',
    pozisyonlar: '📊',
    aylik: '📅',
    banka: '🏦',
    temettu: '🌱',
    vergi: '⚖️',
    ekle: '➕',
    log: '📜',
    'h-hesaplar': '💳',
    'h-ozet': '📊',
    'h-harcamalar': '🧾',
    'h-taksitler': '🗓️',
    'h-tekrarlar': '🔄',
    'h-borclar': '🤝',
    'h-kisiler': '👥',
  }

  let cur = $state<CurrentRouteResult>(currentRoute())
  let route = $derived(cur.route)
  let volume = $derived(cur.volume)
  let ayarAcik = $state(false)
  // V3: her sayfa kendi Wada dörtlüsünü alır.
  $effect(() => {
    if (levhaModu()) levhaUygula(route)
  })
  const store = createAppStore()
  const source = pickSource()
  const drive = source instanceof DriveSource ? source : null
  onMount(() => {
    applyUiAttributes()
    hydratePrices()
    load(store, source)
    return onRouteChange((c) => {
      ayarAcik = false
      // V3: yeni sekme en baştan açılır, önceki sayfanın kaydırması taşınmaz.
      if (levhaModu()) window.scrollTo(0, 0)
      if (settings.uiMode !== 'classic' && typeof document !== 'undefined' && 'startViewTransition' in document) {
        ;(document as any).startViewTransition(() => {
          cur = c
        })
      } else {
        cur = c
      }
    })
  })
  const pages: Record<string, any> = {
    panorama: Panorama,
    portfoyler: Portfoyler,
    kurumlar: Kurumlar,
    pozisyonlar: Pozisyonlar,
    aylik: AylikRapor,
    banka: Banka,
    temettu: Temettu,
    vergi: Vergi,
    ekle: EkleKaydi,
    log: Log,
    'h-hesaplar': Hesaplar,
    'h-ozet': Ozet,
    'h-harcamalar': Harcamalar,
    'h-taksitler': Taksitler,
    'h-tekrarlar': Tekrarlayanlar,
    'h-borclar': Borclar,
    'h-kisiler': Kisiler,
    'h-hesap': HesapDetay,
  }
  const param = $derived(cur.param)
  const Active = $derived(
    route === 'h-kisiler' && param ? KisiDetay : pages[route],
  )
  const title = $derived(
    route === 'h-hesap'
      ? ($store.dataset?.personalAccounts?.find((a) => a.kod === param)?.ad ?? 'Hesap')
      : route === 'h-kisiler' && param
      ? ($store.dataset?.people?.find((p) => p.kod === param)?.ad ?? 'Kişi')
      : ([...ROUTES, ...HESAP_ROUTES, KISILER_ROUTE].find((r) => r.id === route)?.label ?? 'BBB'),
  )

  // Re-derive reactively when the global period changes (no reload).
  const activeDerived = $derived(
    $store.dataset
      ? settings.period === 'all'
        ? $store.derived
        : deriveAll($store.dataset, periodRange(settings.period))
      : undefined,
  )

  const warnings = $derived(
    $store.dataset && activeDerived
      ? collectWarnings($store.dataset, activeDerived, {
          bySymbol: prices.bySymbol,
          usdPerGram: prices.usdPerGram,
        })
      : [],
  )

  // `isLiveRate()` isn't reactive on its own — read `prices.asOf` here so the
  // caption recomputes after a refresh adopts a live TCMB rate.
  const rateNote = $derived(
    (() => {
      void prices.asOf
      const d = settings.rateDate ? dateShort(settings.rateDate) : ''
      return `1 USD = ${tryFmt(settings.rate)} · ${d} (TCMB, ${isLiveRate() ? 'canlı' : 'son bilinen'} kur)`
    })(),
  )

  const priceStamp = $derived(
    prices.asOf
      ? new Date(prices.asOf).toLocaleString('tr-TR', {
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
        })
      : null,
  )
  const priceStampFull = $derived(
    prices.asOf ? new Date(prices.asOf).toLocaleString('tr-TR') : '',
  )
  function onRefreshPrices() {
    if ($store.status === 'ready' && $store.dataset) refreshPrices($store.dataset, { fresh: true })
  }

  // Auto-refresh once per launch when the hydrated snapshot is missing or stale,
  // so re-opening the app in one evening doesn't need a manual click every time.
  let autoRefreshed = false
  $effect(() => {
    if (autoRefreshed || !priceApiEnabled()) return
    if ($store.status !== 'ready' || !$store.dataset) return
    autoRefreshed = true
    if (!pricesStale()) return
    const ds = $store.dataset
    queueMicrotask(() => void refreshPrices(ds))
  })

  function onSrcChange(e: Event) {
    const value = (e.currentTarget as HTMLSelectElement).value
    try {
      localStorage.setItem('bbb-source', value)
    } catch {
      /* ignore storage failures */
    }
    location.reload()
  }
</script>

<header class="running">
  <VolumeSwitch {volume} />
  <strong>{title}</strong>
  {#if settings.uiMode === 'v4'}
    <!-- V4 telefonda tek satır: ayarlar bu düğmeyle açılır (v4.css). -->
    <button
      type="button"
      class="ayar-dugmesi"
      aria-expanded={ayarAcik}
      aria-controls="ust-ayarlar"
      onclick={() => (ayarAcik = !ayarAcik)}
    >{ayarAcik ? 'Kapat' : 'Ayarlar'}{#if prices.status === 'error' || (priceStamp && pricesStale())} <span title="Fiyatlar güncel değil">⚠</span>{/if}</button>
  {/if}
  <div class="controls" id="ust-ayarlar" class:acik={ayarAcik}>
    {#if volume === 'yatirim'}
      <div class="seg" role="group" aria-label="Para birimi">
        <button class:on={settings.currency === 'USD'} onclick={() => setCurrency('USD')}>USD</button>
        <button class:on={settings.currency === 'TRY'} onclick={() => setCurrency('TRY')}>₺ TL</button>
      </div>
      <div class="seg" role="group" aria-label="Değerleme bazı" data-testid="basis-toggle">
        <button class:on={settings.basis === 'maliyet'} onclick={() => setBasis('maliyet')}>maliyet</button>
        <button class:on={settings.basis === 'deger'} onclick={() => setBasis('deger')}>değer</button>
      </div>
      <select
        class="period"
        aria-label="Dönem"
        value={settings.period}
        onchange={(e) => setPeriod((e.currentTarget as HTMLSelectElement).value as PeriodKey)}
      >
        {#each PERIODS as p}<option value={p.key}>{p.label}</option>{/each}
      </select>
    {/if}
    {#if source.id === 'local'}
      <span class="badge local-warn" data-testid="app-local-badge" title="Yerel dosya kopyası — canlı veri olmayabilir">
        ⚠ yerel kopya — canlı veri olmayabilir
      </span>
    {/if}
    <span class="stamp num" data-testid="source-stamp">{$store.sourceText ?? '—'}</span>
    {#if drive}
      <HesapDegistir {drive} onSwitched={() => load(store, source)} />
    {/if}
    <select class="src num" aria-label="Veri kaynağı" value={source.id} onchange={onSrcChange}>
      <option value="local">local</option>
      <option value="drive">Drive</option>
    </select>
    {#if priceApiEnabled()}
      <button
        class="pricebtn"
        onclick={onRefreshPrices}
        disabled={prices.status === 'loading'}
      >
        {prices.status === 'loading' ? 'Yenileniyor…' : 'Fiyatları yenile'}
      </button>
      {#if priceStamp}
        <span
          class="stamp num"
          class:stale={pricesStale()}
          data-testid="price-stamp"
          title={`Fiyatlar son yenilendi: ${priceStampFull}`}
        >
          {priceStamp}{#if pricesStale()} · eski{/if}
        </span>
      {/if}
      {#if prices.status === 'error'}<span class="priceerr">fiyat alınamadı</span>{/if}
    {/if}
    <ThemeToggle />
  </div>
</header>
{#if volume === 'yatirim' && settings.currency === 'TRY' && settings.rate > 1}
  <p class="ratenote">{rateNote}</p>
{/if}

{#if $store.status === 'loading'}
  <div class="loading-wrap">
    <div class="spinner" aria-hidden="true"></div>
    <p class="loading">Yükleniyor…</p>
  </div>
{:else if $store.status === 'error' && $store.errorKind === 'auth' && drive}
  <ConnectDrive
    connect={() => drive.connect()}
    chooseFolder={() => drive.chooseFolder()}
    hasFolder={() => drive.hasFolder()}
    onConnected={() => load(store, source)}
  />
{:else if $store.status === 'error'}
  <EmptyState title="Veri yüklenemedi" detail={$store.error} />
{:else}
  <UyariSeridi {warnings} />
  {#key `${route}:${param ?? ''}`}
    <Active dataset={$store.dataset} derived={activeDerived} view={activeDerived} source={source} store={store} {param} />
  {/key}
{/if}

<nav class="tabs" class:v2-dock={settings.uiMode !== 'classic'}>
  {#each visibleRoutes(volume, $store.dataset?.people ?? []) as r}
    <a href={r.path} class:active={r.id === route || (route === 'h-hesap' && r.id === 'h-hesaplar')}>
      {#if settings.uiMode !== 'classic' && TAB_ICONS[r.id]}
        <span aria-hidden="true" class="tab-icon">{TAB_ICONS[r.id]}</span>
      {/if}
      {r.label}
    </a>
  {/each}
  {#if settings.uiMode !== 'classic'}
    <button
      type="button"
      class="quick-action-btn"
      data-testid="quick-drawer-btn"
      onclick={() => (settings.quickDrawerOpen = true)}
      title="Hızlı Kayıt Çekmecesini Aç"
    >
      <span aria-hidden="true" class="quick-icon">＋</span> Hızlı Kayıt
    </button>
  {/if}
</nav>

{#if settings.uiMode !== 'classic'}
  <QuickActionDrawer dataset={$store.dataset} view={activeDerived} {source} {store} {volume} />
{/if}

<style>
  .running {
    display: flex;
    gap: var(--space-05);
    align-items: center;
    flex-wrap: wrap;
    padding: var(--space-04) var(--space-05);
    border-bottom: 1px solid var(--hairline);
  }
  .running strong {
    font-size: var(--font-18);
    letter-spacing: 0.01em;
  }
  .controls {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: var(--space-03);
    flex-wrap: wrap;
  }
  .seg {
    display: inline-flex;
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    overflow: hidden;
  }
  .seg button {
    appearance: none;
    border: 0;
    background: var(--surface);
    color: var(--ink-soft);
    font: inherit;
    font-size: var(--font-12);
    padding: var(--space-02) var(--space-03);
    cursor: pointer;
  }
  .seg button + button {
    border-left: 1px solid var(--hairline);
  }
  .seg button.on {
    background: var(--surface-2);
    color: var(--ink);
    box-shadow: inset 0 -2px 0 var(--gold);
  }
  .period,
  .src {
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--ink-soft);
    font: inherit;
    font-size: var(--font-12);
    padding: var(--space-02) var(--space-02);
  }
  .stamp {
    color: var(--ink-soft);
    font-size: var(--font-12);
  }
  .stamp.stale {
    color: var(--loss);
    opacity: 0.85;
  }
  .pricebtn {
    appearance: none;
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-size: var(--font-12);
    padding: var(--space-02) var(--space-03);
    cursor: pointer;
  }
  .pricebtn:hover:not(:disabled) {
    border-color: var(--gold);
  }
  .pricebtn:disabled {
    opacity: 0.6;
    cursor: default;
  }
  .priceerr {
    color: var(--loss);
    font-size: var(--font-12);
  }
  .ratenote {
    margin: 0;
    padding: var(--space-02) var(--space-05);
    font-size: var(--font-12);
    color: var(--ink-soft);
    border-bottom: 1px solid var(--hairline);
    background: var(--surface);
  }
  .loading-wrap {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: var(--space-09) var(--space-05);
    gap: var(--space-04);
  }
  .spinner {
    width: 2rem;
    height: 2rem;
    border: 3px solid var(--hairline);
    border-top-color: var(--gold);
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  .loading {
    margin: 0;
    padding: 0;
    color: var(--ink-soft);
    font-size: var(--font-16);
  }
  /* Excel-style sheet tabs, pinned bottom-left at every width. */
  .tabs {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    display: flex;
    overflow-x: auto;
    padding: 0 var(--space-03);
    border-top: 1px solid var(--hairline);
    background: var(--surface);
    z-index: 5;
  }
  .tabs a {
    flex: 0 0 auto;
    padding: var(--space-03) var(--space-05);
    color: var(--ink-soft);
    text-decoration: none;
    font-size: var(--font-14);
    letter-spacing: 0.01em;
    border-right: 1px solid var(--hairline);
    transition: color 0.12s ease, background 0.12s ease;
  }
  .tabs a:first-child {
    border-left: 1px solid var(--hairline);
  }
  .tabs a:hover {
    color: var(--ink);
  }
  .tabs a.active {
    color: var(--ink);
    background: var(--bg);
    box-shadow: inset 0 2px 0 var(--gold);
  }

  /* V2 Floating Bottom Dock */
  .tabs.v2-dock {
    position: fixed;
    left: 50%;
    transform: translateX(-50%);
    bottom: 1.15rem;
    right: auto;
    width: auto;
    max-width: min(96vw, 1150px);
    display: flex;
    align-items: center;
    gap: var(--space-02);
    padding: var(--space-02) var(--space-03);
    background: rgba(19, 24, 34, 0.88);
    backdrop-filter: blur(18px);
    -webkit-backdrop-filter: blur(18px);
    border: 1px solid rgba(232, 192, 122, 0.25);
    border-radius: var(--radius-full);
    box-shadow: 0 16px 40px -8px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(255, 255, 255, 0.04);
    z-index: 100;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .tabs.v2-dock::-webkit-scrollbar {
    display: none;
  }
  :global(html[data-ui='v2'][data-theme='light']) .tabs.v2-dock {
    background: rgba(255, 255, 255, 0.94);
    border-color: rgba(180, 130, 40, 0.25);
    box-shadow: 0 14px 36px -6px rgba(0, 0, 0, 0.12), 0 0 0 1px rgba(0, 0, 0, 0.04);
  }
  .tabs.v2-dock a {
    border: 0;
    border-radius: var(--radius-full);
    padding: var(--space-03) var(--space-04);
    font-size: var(--font-14);
    font-weight: 500;
    display: inline-flex;
    align-items: center;
    gap: var(--space-02);
    color: var(--ink-soft);
    white-space: nowrap;
    transition: all 0.15s ease;
  }
  .tabs.v2-dock a:hover {
    color: var(--ink);
    background: rgba(255, 255, 255, 0.06);
  }
  :global(html[data-ui='v2'][data-theme='light']) .tabs.v2-dock a:hover {
    background: rgba(0, 0, 0, 0.05);
  }
  .tabs.v2-dock a.active {
    background: rgba(232, 192, 122, 0.18);
    color: var(--gold);
    box-shadow: none;
    font-weight: 600;
  }
  :global(html[data-ui='v2'][data-theme='light']) .tabs.v2-dock a.active {
    background: rgba(180, 130, 40, 0.14);
    color: #926618;
  }
  .tab-icon {
    font-size: var(--font-16);
    line-height: 1;
  }
  .quick-action-btn {
    appearance: none;
    border: 0;
    background: linear-gradient(135deg, #e8c07a 0%, #caa050 100%);
    color: #0b0e14;
    font: inherit;
    font-size: var(--font-14);
    font-weight: 600;
    padding: var(--space-03) var(--space-05);
    border-radius: var(--radius-full);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: var(--space-02);
    margin-left: var(--space-02);
    white-space: nowrap;
    box-shadow: 0 2px 10px rgba(232, 192, 122, 0.4);
    transition: transform 0.12s ease, box-shadow 0.12s ease, filter 0.12s ease;
    flex-shrink: 0;
  }
  .quick-action-btn:hover {
    filter: brightness(1.08);
    transform: translateY(-1px);
    box-shadow: 0 4px 16px rgba(232, 192, 122, 0.55);
  }
  .quick-action-btn:active {
    transform: translateY(0);
  }
  .quick-icon {
    font-size: var(--font-16);
    font-weight: 700;
    line-height: 1;
  }
  :global(body) {
    padding-bottom: var(--space-08);
  }
</style>
