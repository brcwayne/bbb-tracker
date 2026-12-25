<script lang="ts">
  import { getTheme, setTheme, type Theme } from '../theme'
  import { settings, toggleUiMode, setFontScale, type FontScale } from '../settings.svelte'

  const order: Theme[] = ['system', 'light', 'dark']
  const labels: Record<Theme, string> = { system: 'Sistem', light: 'Açık', dark: 'Koyu' }

  let current = $state<Theme>(getTheme())

  function cycle() {
    current = order[(order.indexOf(current) + 1) % order.length]
    setTheme(current)
  }
</script>

<div class="theme-capsule">
  {#if settings.uiMode !== 'classic'}
    <div class="font-scale-group" data-testid="font-scale-group" role="group" aria-label="Okuma boyutu">
      <button
        type="button"
        class="scale-btn"
        class:active={settings.fontScale === 16}
        onclick={() => setFontScale(16)}
        title="Standart Okuma Boyutu (16px)"
        aria-label="Okuma boyutu: 16px"
      >A</button>
      <button
        type="button"
        class="scale-btn"
        class:active={settings.fontScale === 18}
        onclick={() => setFontScale(18)}
        title="Rahat Okuma Boyutu (18px - Varsayılan)"
        aria-label="Okuma boyutu: 18px"
      >A+</button>
      <button
        type="button"
        class="scale-btn"
        class:active={settings.fontScale === 20}
        onclick={() => setFontScale(20)}
        title="Büyük Okuma Boyutu (20px)"
        aria-label="Okuma boyutu: 20px"
      >A++</button>
    </div>
  {/if}

  <button
    type="button"
    class="v2-toggle"
    class:v2-active={settings.uiMode !== 'classic'}
    data-testid="v2-toggle"
    onclick={() => toggleUiMode()}
    title="Tasarımlar arasında gez: V1, V2, V3, V4"
  >
    {settings.uiMode === 'classic' ? '✨ V2 Tasarım' : settings.uiMode === 'v2' ? '✨ V3 Tasarım' : settings.uiMode === 'v3' ? '✨ V4 Tasarım' : 'V1 Tasarım'}
  </button>

  <button
    type="button"
    class="theme-toggle num"
    aria-label={`Tema: ${labels[current]}`}
    onclick={cycle}>{labels[current]}</button
  >
</div>

<style>
  .theme-capsule {
    display: inline-flex;
    align-items: center;
    gap: var(--space-02);
  }
  .theme-toggle {
    padding: var(--space-02) var(--space-03);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--ink-soft);
    font: inherit;
    font-size: max(var(--font-12), 0.85em);
    letter-spacing: 0.02em;
    cursor: pointer;
    transition: all 0.12s ease;
  }
  .theme-toggle:hover {
    color: var(--ink);
    border-color: var(--ink-soft);
  }
  .v2-toggle {
    appearance: none;
    padding: var(--space-02) var(--space-04);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--ink-soft);
    font: inherit;
    font-size: var(--font-12);
    font-weight: 500;
    cursor: pointer;
    transition: all 0.15s ease;
    white-space: nowrap;
  }
  .v2-toggle:hover {
    color: var(--gold);
    border-color: var(--gold);
  }
  .v2-toggle.v2-active {
    background: rgba(232, 192, 122, 0.14);
    border-color: var(--gold);
    color: var(--gold);
    box-shadow: 0 0 10px rgba(232, 192, 122, 0.2);
  }
  .font-scale-group {
    display: inline-flex;
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    overflow: hidden;
    background: var(--surface);
  }
  .scale-btn {
    appearance: none;
    border: 0;
    background: transparent;
    color: var(--ink-soft);
    font: inherit;
    font-size: var(--font-12);
    font-weight: 600;
    padding: var(--space-02) var(--space-03);
    cursor: pointer;
    transition: all 0.12s ease;
  }
  .scale-btn + .scale-btn {
    border-left: 1px solid var(--hairline);
  }
  .scale-btn:hover {
    color: var(--ink);
  }
  .scale-btn.active {
    background: rgba(232, 192, 122, 0.22);
    color: var(--gold);
  }
</style>
