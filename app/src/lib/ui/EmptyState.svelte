<script lang="ts">
  let { title, detail = undefined }: { title: string; detail?: string } = $props()
</script>

<div class="empty-state">
  <p class="empty-title">{title}</p>
  {#if detail}<p class="empty-detail">{detail}</p>{/if}
</div>

<style>
  .empty-state {
    text-align: center;
    padding: var(--space-07) var(--space-05);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--ink-soft);
  }
  .empty-title {
    margin: 0;
    font-weight: 600;
    color: var(--ink);
  }
  .empty-detail {
    margin: var(--space-02) 0 0;
    font-size: max(var(--font-12), 0.85em);
  }
</style>
