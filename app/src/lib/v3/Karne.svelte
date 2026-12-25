<script lang="ts">
  import { money } from '../settings.svelte'
  import { pct, DASH } from '../format'
  import Plaka from './Plaka.svelte'

  let {
    stats,
  }: {
    stats: {
      win: number
      loss: number
      kazanmaOrani: number
      ortKazancPct: number
      ortKayipPct: number
      enBuyukKazanc: number
      enBuyukKayip: number
      riskOdul: number | null
    }
  } = $props()

  const toplam = $derived(stats.win + stats.loss)
  const enBuyukOrt = $derived(Math.max(1e-9, Math.abs(stats.ortKazancPct), Math.abs(stats.ortKayipPct)))
  const en = (p: number) => `${(Math.abs(p) / enBuyukOrt) * 100}%`
</script>

<div class="karne" data-testid="v3-karne">
  <div class="isabet">
    <p class="cumle">
      Satış yaptığın {toplam} varlığın <strong class="num">{stats.win}</strong> tanesi kârlı
    </p>
    <p class="oran num">{pct(stats.kazanmaOrani)}</p>
    <Plaka
      etiket="Kârlı ve zararlı satışların oranı"
      yukseklik={220}
      dilimler={[
        { key: 'kar', ad: 'Kârlı', deger: stats.win, yazi: `${stats.win} varlık`, renk: 2 },
        { key: 'zarar', ad: 'Zararlı', deger: stats.loss, yazi: `${stats.loss} varlık`, renk: 3 },
      ]}
    />
  </div>
  <dl>
    <div>
      <dt>Kazanırken ortalama</dt>
      <dd class="num">{pct(stats.ortKazancPct)}</dd>
      <span class="iz" aria-hidden="true"><span style:width={en(stats.ortKazancPct)}></span></span>
    </div>
    <div>
      <dt>Kaybederken ortalama</dt>
      <dd class="num">{pct(stats.ortKayipPct)}</dd>
      <span class="iz" aria-hidden="true"><span class="zarar" style:width={en(stats.ortKayipPct)}></span></span>
    </div>
    <p class="uclar">
      En büyük kazanç <b class="num">{money(stats.enBuyukKazanc)}</b>, en büyük kayıp
      <b class="num">{money(stats.enBuyukKayip)}</b>. Risk/ödül
      <b class="num">{stats.riskOdul == null ? DASH : stats.riskOdul.toFixed(2)}</b>.
    </p>
  </dl>
</div>

<style>
  .karne {
    display: grid;
    gap: var(--space-05);
    margin-bottom: var(--space-05);
  }
  @media (min-width: 672px) {
    .karne {
      grid-template-columns: 1fr 1fr;
      align-items: end;
    }
  }
  p,
  dl,
  dd {
    margin: 0;
  }
  .cumle {
    font-weight: 600;
  }
  .oran {
    font-family: var(--font-display);
    font-size: clamp(var(--font-42), 13vw, var(--font-60));
    font-weight: 700;
    line-height: 1;
    margin: var(--space-02) 0 var(--space-04);
  }
  dl {
    display: grid;
    gap: var(--space-04);
  }
  dl > div {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: var(--space-02) var(--space-04);
  }
  dt {
    font-weight: 600;
  }
  dd {
    font-family: var(--font-display);
    font-weight: 700;
    font-size: var(--font-24);
  }
  .iz {
    grid-column: 1 / -1;
    height: 1.25rem;
    background: var(--surface);
  }
  .iz span {
    display: block;
    height: 100%;
    background: var(--p2);
  }
  .iz .zarar {
    background: var(--p3);
  }
  .uclar {
    color: var(--ink-soft);
    font-size: var(--font-14);
  }
  .uclar b {
    color: var(--ink);
  }
</style>
