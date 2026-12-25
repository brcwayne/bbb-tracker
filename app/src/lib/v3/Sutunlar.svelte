<script lang="ts" module>
  export interface Sutun {
    key: string
    etiket: string
    deger: number
    /** Aşağı doğru çizilen ikinci değer (çekilen gibi). */
    eksi?: number
    /** Seçilince ve ekran okuyucuda okunan tam metin. */
    yazi: string
  }
</script>

<script lang="ts">
  let {
    sutunlar,
    secili = null,
    sec,
    anahtar,
  }: {
    sutunlar: Sutun[]
    secili?: string | null
    sec?: (key: string) => void
    /** İki seride renklerin adı: [yukarı, aşağı]. */
    anahtar?: [string, string]
  } = $props()

  let dokunulan = $state<string | null>(null)
  const enBuyuk = $derived(Math.max(1e-9, ...sutunlar.map((s) => Math.max(Math.abs(s.deger), Math.abs(s.eksi ?? 0)))))
  const altVar = $derived(sutunlar.some((s) => (s.eksi ?? 0) > 0 || s.deger < 0))
  const aktif = $derived(sutunlar.find((s) => s.key === (dokunulan ?? secili)) ?? sutunlar[sutunlar.length - 1])
  // Tek seride bloklar levhanın renklerini sırayla alır; iki seride yön renkle ayrılır.
  const ikili = $derived(sutunlar.some((s) => s.eksi != null))
  const boy = (n: number) => `${(Math.abs(n) / enBuyuk) * 100}%`
</script>

{#if sutunlar.length}
  <figure class="v3-sutunlar">
    <figcaption class="num" aria-live="polite">{aktif?.yazi}</figcaption>
    <div class="sira">
      {#each sutunlar as s, i (s.key)}
        <button
          type="button"
          class:secili={aktif?.key === s.key}
          aria-pressed={secili === s.key}
          aria-label={s.yazi}
          onclick={() => {
            dokunulan = s.key
            sec?.(s.key)
          }}
        >
          <span class="ust" aria-hidden="true">
            {#if s.deger > 0}<span class="cubuk {ikili ? 'r1' : `r${(i % 4) + 1}`}" style:height={boy(s.deger)}></span>{/if}
          </span>
          {#if altVar}
            <span class="alt" aria-hidden="true">
              {#if s.deger < 0}<span class="cubuk eksi" style:height={boy(s.deger)}></span>{/if}
              {#if (s.eksi ?? 0) > 0}<span class="cubuk eksi" style:height={boy(s.eksi!)}></span>{/if}
            </span>
          {/if}
          <span class="etiket">{s.etiket}</span>
        </button>
      {/each}
    </div>
    {#if anahtar}
      <p class="anahtar">
        <span><i class="r1" aria-hidden="true"></i>{anahtar[0]}</span>
        <span><i class="r2" aria-hidden="true"></i>{anahtar[1]}</span>
      </p>
    {/if}
  </figure>
{/if}

<style>
  figure {
    margin: 0 0 var(--space-05);
  }
  figcaption {
    font-family: var(--font-display);
    font-size: var(--font-20);
    font-weight: 700;
    min-height: 1.4em;
    padding: 0 0 var(--space-03);
    border-bottom: 3px solid var(--ink);
    margin-bottom: var(--space-03);
  }
  .sira {
    display: flex;
    gap: var(--space-01);
  }
  button {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    background: transparent;
    border: 0;
    padding: 0;
    cursor: pointer;
    color: var(--ink-soft);
    font: inherit;
    font-size: var(--font-12);
  }
  button.secili {
    color: var(--ink);
    font-weight: 700;
  }
  .ust,
  .alt {
    display: flex;
    justify-content: center;
  }
  .ust {
    height: 9rem;
    align-items: flex-end;
  }
  .alt {
    height: 3.5rem;
    align-items: flex-start;
    border-top: 2px solid var(--bg);
  }
  .cubuk {
    width: 100%;
    min-height: 3px;
  }
  .r1 {
    background: var(--p1);
  }
  .r2 {
    background: var(--p2);
  }
  .r3 {
    background: var(--p3);
  }
  .r4 {
    background: var(--p4);
  }
  .cubuk.eksi {
    background: var(--p2);
  }
  button:hover .cubuk {
    filter: brightness(1.08);
  }
  .etiket {
    padding-top: var(--space-02);
    white-space: nowrap;
    overflow: hidden;
    border-bottom: 3px solid transparent;
  }
  button.secili .etiket {
    border-bottom-color: var(--ink);
  }
  .anahtar {
    display: flex;
    gap: var(--space-05);
    margin-top: var(--space-03);
    font-size: var(--font-12);
  }
  .anahtar i {
    display: inline-block;
    width: 0.8rem;
    height: 0.8rem;
    margin-right: var(--space-02);
  }
</style>
