<script lang="ts">
  import type { Snippet } from 'svelte'

  type Col = {
    key: string
    label: string
    align?: 'left' | 'right'
    sortable?: boolean
    fmt?: (v: any, row: any) => string
    /** 'sign' → colour the cell green when row[key] > 0, red when < 0 */
    tone?: 'sign'
    /** Render fmt result as HTML */
    html?: boolean
  }
  type Sort = { key: string; dir: 'asc' | 'desc' }
  let {
    columns = [],
    rows = [],
    initialSort = undefined,
    onRowClick = undefined,
    detail = undefined,
    rowKey = (row: any) => row,
  }: {
    columns?: Col[]
    rows?: any[]
    initialSort?: Sort
    onRowClick?: (row: any) => void
    /** When given, a row toggles open on click and renders this below itself. */
    detail?: Snippet<[any]>
    /** Stable identity for expand-state; needed when the caller rebuilds rows. */
    rowKey?: (row: any) => unknown
  } = $props()

  let userSort = $state<Sort | null>(null)
  const sort = $derived<Sort | null>(userSort ?? initialSort ?? null)

  let openKeys = $state<unknown[]>([])
  const isOpen = (row: any) => openKeys.includes(rowKey(row))
  function toggleRow(row: any) {
    const k = rowKey(row)
    openKeys = openKeys.includes(k) ? openKeys.filter((x) => x !== k) : [...openKeys, k]
  }
  function onRow(row: any) {
    if (detail) toggleRow(row)
    onRowClick?.(row)
  }

  const sorted = $derived.by(() => {
    if (!sort) return rows
    const { key, dir } = sort
    return [...rows].sort((a, b) => {
      const x = a[key]
      const y = b[key]
      const xNil = x == null || (typeof x === 'number' && isNaN(x))
      const yNil = y == null || (typeof y === 'number' && isNaN(y))
      if (xNil && yNil) return 0
      if (xNil) return 1
      if (yNil) return -1
      let c = 0
      if (typeof x === 'string' && typeof y === 'string') {
        c = x.localeCompare(y)
      } else {
        c = x < y ? -1 : x > y ? 1 : 0
      }
      return dir === 'asc' ? c : -c
    })
  })

  function toggle(col: Col) {
    if (!col.sortable) return
    userSort =
      sort?.key === col.key
        ? sort.dir === 'asc'
          ? { key: col.key, dir: 'desc' }
          : null
        : { key: col.key, dir: 'asc' }
  }
</script>

<div class="dt-wrap">
<table>
  <thead>
    <tr>
      {#each columns as col}
        <th
          style:text-align={col.align ?? 'left'}
          class:sortable={col.sortable}
          role={col.sortable ? 'button' : undefined}
          tabindex={col.sortable ? 0 : undefined}
          aria-sort={sort?.key === col.key
            ? sort.dir === 'asc'
              ? 'ascending'
              : 'descending'
            : 'none'}
          onclick={() => toggle(col)}
          onkeydown={(e) => {
            if (col.sortable && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault()
              toggle(col)
            }
          }}>{col.label}</th
        >
      {/each}
    </tr>
  </thead>
  <tbody>
    {#each sorted as row}
      <tr
        onclick={() => onRow(row)}
        class:clickable={!!onRowClick || !!detail}
        class:expanded={isOpen(row)}
      >
        {#each columns as col, ci}
          <td
            data-col={col.key}
            style:text-align={col.align ?? 'left'}
            class:num={col.align === 'right'}
            class:pos={col.tone === 'sign' && typeof row[col.key] === 'number' && row[col.key] > 0}
            class:neg={col.tone === 'sign' && typeof row[col.key] === 'number' && row[col.key] < 0}
          >
            {#if ci === 0 && detail}<span class="caret" aria-hidden="true"
                >{isOpen(row) ? '▾' : '▸'}</span
              >{/if}{#if col.html}{@html col.fmt ? col.fmt(row[col.key], row) : row[col.key]}{:else}{col.fmt ? col.fmt(row[col.key], row) : row[col.key]}{/if}
          </td>
        {/each}
      </tr>
      {#if detail && isOpen(row)}
        <tr class="detail-row">
          <td colspan={columns.length}>{@render detail(row)}</td>
        </tr>
      {/if}
    {/each}
  </tbody>
</table>
</div>

<style>
  .dt-wrap {
    overflow-x: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    color: var(--ink);
  }
  th,
  td {
    padding: var(--space-03) var(--space-03);
    border-bottom: 1px solid var(--hairline);
    text-align: left;
    white-space: nowrap;
    transition: background-color 120ms ease;
  }
  thead th {
    color: var(--ink-soft);
    font-weight: 600;
    font-size: max(var(--font-12), 0.85em);
    letter-spacing: 0.02em;
    border-bottom-color: var(--ink-soft);
  }
  th.sortable {
    cursor: pointer;
    user-select: none;
  }
  th.sortable:hover {
    color: var(--ink);
  }
  td.num {
    font-variant-numeric: tabular-nums;
    font-feature-settings: 'tnum' 1;
    color: var(--ink-num);
  }
  td.pos {
    color: var(--gain);
  }
  td.neg {
    color: var(--loss);
  }
  .caret {
    display: inline-block;
    width: 0.9em;
    margin-right: 0.15em;
    color: var(--ink-soft);
    font-size: max(var(--font-12), 0.8em);
  }
  tbody tr.clickable {
    cursor: pointer;
  }
  /* Trace the row your cursor is on — a faint warm wash, not a bright band. */
  tbody tr:not(.detail-row):hover > td {
    background: var(--row-hover);
  }
  tbody tr.expanded {
    background: var(--surface);
  }
  tbody tr.expanded .caret {
    color: var(--gold);
  }
  tr.detail-row > td {
    padding: 0;
    background: var(--surface);
    border-bottom: 2px solid var(--hairline);
    white-space: normal;
  }
</style>
