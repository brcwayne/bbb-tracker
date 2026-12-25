<script lang="ts">
  import type { Snippet } from 'svelte'
  let { baslik, buyuk, alt, children }: { baslik: string; buyuk: string; alt?: string; children?: Snippet } = $props()
  // Birden çok para birimi alt alta yazılır; kurla toplanmaz.
  const parcalar = $derived(buyuk.split(' · '))
</script>

<div class="v3-kapak" data-testid="v3-kapak">
  <p class="baslik">{baslik}</p>
  <p class="buyuk num" class:cok={parcalar.length > 1}>
    {#each parcalar as parca}<span class="parca">{parca}</span>{/each}
  </p>
  {#if alt}<p class="alt">{alt}</p>{/if}
  {@render children?.()}
</div>

<style>
  .v3-kapak {
    padding: var(--space-02) 0 var(--space-04);
  }
  p {
    margin: 0;
  }
  .baslik {
    font-size: var(--font-14);
    font-weight: 600;
  }
  .alt {
    font-size: var(--font-14);
    color: var(--ink-soft);
  }
  .buyuk {
    font-family: var(--font-display);
    font-size: clamp(var(--font-42), 13vw, var(--font-60));
    font-weight: 700;
    letter-spacing: -0.02em;
    line-height: 1;
    margin: var(--space-02) 0 var(--space-03);
    overflow-wrap: anywhere;
  }
  .parca {
    display: block;
  }
  .cok {
    font-size: clamp(var(--font-32), 9vw, var(--font-42));
    line-height: 1.1;
  }
</style>
