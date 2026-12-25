<script lang="ts" module>
  export interface Dilim {
    key: string
    ad: string
    /** Karonun alanını belirler. */
    deger: number
    yazi: string
    alt?: string
    /** Levhadaki renk sırası (1-4); verilmezse sırayla dağıtılır. */
    renk?: number
  }
</script>

<script lang="ts">
  import { onMount } from 'svelte'
  import { karola, sigar, type Yer } from './karola'

  let {
    dilimler,
    yukseklik = 320,
    etiket,
    secili = null,
    sec,
    acilis = null,
  }: {
    dilimler: Dilim[]
    yukseklik?: number
    etiket: string
    secili?: string | null
    sec?: (key: string, yer: Yer) => void
    /** Verilirse karolar bu dikdörtgenin içinden açılır (dokunulan karo). */
    acilis?: Yer | null
  } = $props()

  let kutu: HTMLDivElement
  let en = $state(0)
  const W = $derived(en || 400)
  const karolar = $derived(
    karola(dilimler, W, yukseklik).map((k, i) => ({
      ...k,
      no: k.renk ?? (i % 4) + 1,
      yazili: sigar(k.ad, k.w, k.h),
    })),
  )
  // Adı karosuna sığmayanlar ve alanı olmayanlar altta listelenir.
  const kucukler = $derived([
    ...karolar.filter((k) => !k.yazili),
    ...dilimler.filter((d) => !(d.deger > 0)).map((d) => ({ ...d, no: 0, x: 0, y: 0, w: 0, h: 0 })),
  ])
  // Karo adı sığdığı en büyük ölçek basamağını alır (tokens.css --font-*, DESIGN.md).
  const boy = (k: Yer & { ad: string }) => {
    const sigan = Math.min(Math.sqrt(k.w * k.h) / 6.5, ((k.w - 18) / Math.max(k.ad.length, 1)) * 1.6)
    return [36, 32, 28, 24, 20, 18, 16, 14].find((b) => b <= sigan) ?? 14
  }

  onMount(() => {
    en = kutu.clientWidth
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => (en = kutu.clientWidth))
    ro.observe(kutu)
    return () => ro.disconnect()
  })
</script>

<div class="v3-plaka" role="group" aria-label={etiket} bind:this={kutu} style:height="{yukseklik}px">
  {#each karolar as k (k.key)}
    <button
      type="button"
      class="karo r{k.no}"
      class:secili={secili === k.key}
      class:acilan={acilis != null}
      aria-pressed={sec ? secili === k.key : undefined}
      aria-label={[`${k.ad} ${k.yazi}`, k.alt].filter(Boolean).join(', ')}
      disabled={!sec}
      style:left="{(k.x / W) * 100}%"
      style:top="{k.y}px"
      style:width="{(k.w / W) * 100}%"
      style:height="{k.h}px"
      style:--dx={acilis ? `${acilis.x - k.x}px` : null}
      style:--dy={acilis ? `${acilis.y - k.y}px` : null}
      style:--sx={acilis ? acilis.w / k.w : null}
      style:--sy={acilis ? acilis.h / k.h : null}
      onclick={() => sec?.(k.key, k)}
    >
      {#if k.yazili}
        <b style:font-size="{boy(k)}px">{k.ad}</b>
        {#if k.h > 60 && k.w > k.yazi.length * 8.5 + 18}
          <span class="num">{k.yazi}{#if k.alt && k.w > k.alt.length * 7.5 + 18}<br />{k.alt}{/if}</span>
        {/if}
      {/if}
    </button>
  {/each}
</div>

{#if kucukler.length}
  <ul class="v3-kucukler">
    {#each kucukler as k (k.key)}
      <li>
        <button type="button" disabled={!sec} onclick={() => sec?.(k.key, k)}>
          <i class="r{k.no}" aria-hidden="true"></i>{k.ad}
          <span class="num">{k.yazi}</span>
        </button>
      </li>
    {/each}
  </ul>
{/if}

<style>
  .v3-plaka {
    position: relative;
    width: 100%;
    margin: 0 0 var(--space-03);
  }
  .karo {
    position: absolute;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    align-items: flex-start;
    gap: var(--space-02);
    overflow: hidden;
    padding: var(--space-03) var(--space-03);
    border: 0;
    outline: 2px solid var(--bg);
    outline-offset: -1px;
    text-align: left;
    font: inherit;
    cursor: pointer;
    transform-origin: top left;
  }
  .karo:disabled {
    cursor: default;
    opacity: 1;
  }
  .karo b {
    font-family: var(--font-display);
    font-weight: 700;
    line-height: 1.05;
  }
  .karo span {
    font-size: var(--font-12);
    line-height: 1.25;
    font-weight: 600;
    max-width: 100%;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .karo:not(:disabled):hover {
    filter: brightness(1.07);
  }
  .karo:focus-visible,
  .karo.secili {
    outline: 4px solid var(--ink);
    outline-offset: -4px;
    z-index: 1;
  }
  .r1 {
    background: var(--p1);
    color: var(--p1i);
  }
  .r2 {
    background: var(--p2);
    color: var(--p2i);
  }
  .r3 {
    background: var(--p3);
    color: var(--p3i);
  }
  .r4 {
    background: var(--p4);
    color: var(--p4i);
  }
  .karo.acilan {
    animation: acil 0.45s cubic-bezier(0.2, 0.7, 0.2, 1) both;
  }
  @keyframes acil {
    from {
      transform: translate(var(--dx), var(--dy)) scale(var(--sx), var(--sy));
    }
  }
  .v3-kucukler {
    list-style: none;
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-02) var(--space-05);
    margin: 0 0 var(--space-04);
    padding: 0;
  }
  .v3-kucukler button {
    display: inline-flex;
    align-items: center;
    gap: var(--space-02);
    border: 0;
    background: transparent;
    padding: var(--space-02) 0;
    color: var(--ink);
    font: inherit;
    font-size: var(--font-12);
    font-weight: 700;
    cursor: pointer;
  }
  .v3-kucukler button:disabled {
    cursor: default;
    opacity: 1;
  }
  .v3-kucukler i {
    width: 0.8rem;
    height: 0.8rem;
  }
  .v3-kucukler i.r0 {
    background: var(--surface-2);
  }
  .v3-kucukler span {
    font-weight: 400;
    color: var(--ink-soft);
  }
</style>
