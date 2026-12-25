<script lang="ts" module>
  export interface Odeme {
    key: string
    ad: string
    alt: string
    tarih: string
    tutar: string
    href?: string
  }
</script>

<script lang="ts">
  import { dayDiff } from '../data/ledger'
  import { dateShort } from '../format'

  let { odemeler, today, baslik }: { odemeler: Odeme[]; today: string; baslik: string } = $props()

  let hepsi = $state(false)
  const sirali = $derived([...odemeler].sort((a, b) => a.tarih.localeCompare(b.tarih)))
  const gelecek = $derived(sirali.filter((o) => o.tarih >= today))
  const gecmis = $derived(sirali.filter((o) => o.tarih < today).reverse())
  const gorunen = $derived(hepsi ? gelecek : gelecek.slice(0, 6))
  function kalan(tarih: string) {
    const g = dayDiff(today, tarih)
    if (g === 0) return 'bugün'
    return g > 0 ? `${g} gün sonra` : `${-g} gün geçti`
  }
</script>

{#snippet satir(o: Odeme, i: number)}
  <li>
    <b class="gun r{(i % 4) + 1}">{kalan(o.tarih)}</b>
    <span class="ad">
      {#if o.href}<a href={o.href}>{o.ad}</a>{:else}{o.ad}{/if}
      <small>{dateShort(o.tarih)} · {o.alt}</small>
    </span>
    <span class="tutar num">{o.tutar}</span>
  </li>
{/snippet}

{#if odemeler.length}
  <div class="odemeler" data-testid="v3-odemeler">
    <h3>{baslik}</h3>
    {#if gelecek.length}
      <ul>
        {#each gorunen as o, i (o.key)}{@render satir(o, i)}{/each}
      </ul>
      {#if gelecek.length > 6}
        <button type="button" onclick={() => (hepsi = !hepsi)}>
          {hepsi ? 'Kısalt' : `Tümünü göster (${gelecek.length})`}
        </button>
      {/if}
    {:else}
      <p>Önünde planlı ödeme yok.</p>
    {/if}
    {#if gecmis.length}
      <details class="gecmis">
        <summary>Tarihi geçmiş, kapanmamış görünen ({gecmis.length})</summary>
        <p>Ödediysen Harcamalar'dan onayla ya da kart ödemesini kaydet.</p>
        <ul>
          {#each gecmis as o, i (o.key)}{@render satir(o, i)}{/each}
        </ul>
      </details>
    {/if}
  </div>
{/if}

<style>
  .odemeler {
    margin-bottom: var(--space-05);
  }
  h3 {
    margin: 0 0 var(--space-03);
    padding-bottom: var(--space-03);
    border-bottom: 3px solid var(--ink);
    font-family: var(--font-display);
    font-size: var(--font-20);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  li {
    display: grid;
    grid-template-columns: 4.5rem minmax(0, 1fr) auto;
    gap: var(--space-04);
    align-items: center;
    padding: 1px 0;
  }
  .gun {
    align-self: stretch;
    display: grid;
    place-items: center;
    min-height: 3.25rem;
    padding: var(--space-02);
    text-align: center;
    font-size: var(--font-12);
    line-height: 1.2;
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
  .gecmis .gun {
    background: var(--loss);
    color: var(--bg);
  }
  .ad {
    font-weight: 700;
    overflow-wrap: anywhere;
  }
  small {
    display: block;
    font-weight: 400;
    color: var(--ink-soft);
    font-size: var(--font-12);
  }
  p {
    margin: var(--space-02) 0 var(--space-03);
    color: var(--ink-soft);
    font-size: var(--font-14);
  }
  summary {
    cursor: pointer;
    font-weight: 700;
    padding-top: var(--space-04);
  }
  a {
    color: var(--ink);
  }
  .tutar {
    font-family: var(--font-display);
    font-weight: 700;
    white-space: nowrap;
  }
  button {
    margin-top: var(--space-03);
    background: transparent;
    border: 2px solid var(--ink);
    color: var(--ink);
    padding: var(--space-02) var(--space-05);
    cursor: pointer;
    font: inherit;
    font-size: var(--font-14);
    font-weight: 700;
  }
</style>
