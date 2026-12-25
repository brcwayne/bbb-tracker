<script lang="ts">
  let {
    title,
    rows,
    onEdit,
    onDelete,
  }: {
    title: string
    rows: { key: string; tarih: string; summary: string; canEdit?: boolean }[]
    onEdit: (key: string) => void
    onDelete: (row: { key: string; tarih: string; summary: string; canEdit?: boolean }) => void
  } = $props()
</script>

<div class="manual-list">
  <h3>{title}</h3>
  {#if rows.length === 0}
    <p class="empty">Manuel kayıt yok.</p>
  {:else}
    <ul>
      {#each rows as row (row.key)}
        <li>
          {#if row.tarih !== '—'}<span class="tarih">{row.tarih}</span>{/if}
          <span class="summary">{row.summary}</span>
          <span class="actions">
            {#if row.canEdit !== false}
              <button onclick={() => onEdit(row.key)}>Düzenle</button>
            {/if}
            <button class="danger" onclick={() => onDelete(row)}>Sil</button>
          </span>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .manual-list h3 {
    font-size: var(--font-16);
    margin: 0 0 var(--space-03);
  }
  .empty {
    color: var(--ink-soft);
    font-size: var(--font-14);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  li {
    display: flex;
    align-items: center;
    gap: var(--space-03);
    padding: var(--space-03) 0;
    border-bottom: 1px solid var(--hairline);
    font-size: var(--font-14);
  }
  .tarih {
    color: var(--ink-soft);
    white-space: nowrap;
  }
  .summary {
    flex: 1;
  }
  .actions {
    display: flex;
    gap: var(--space-03);
  }
  button {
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
  button.danger {
    color: var(--loss);
    border-color: var(--loss);
  }
</style>
