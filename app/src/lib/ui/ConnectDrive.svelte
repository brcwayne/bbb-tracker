<script lang="ts">
  let {
    onConnected,
    connect,
    chooseFolder,
    hasFolder,
  }: {
    onConnected: () => void
    connect: () => Promise<void>
    chooseFolder: () => Promise<string>
    hasFolder?: () => boolean
  } = $props()

  let busy = $state(false)
  let error = $state<string | undefined>(undefined)
  let yeniKlasor = $state(false)

  async function go(klasoruDeAc = false) {
    yeniKlasor = klasoruDeAc
    busy = true
    error = undefined
    try {
      await connect()
      // Only open the Picker when no folder is remembered — a return visitor
      // with a stored folder goes straight through. "Başka klasör seç" ile
      // gelindiğinde klasör unutulmuş olur, yani seçici yine açılır.
      if (yeniKlasor || !hasFolder?.()) await chooseFolder()
      onConnected()
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
    } finally {
      busy = false
    }
  }
</script>

<div class="connect">
  <div class="card">
    <h1>Google Drive'a bağlan</h1>
    <p>BBB verileri Drive'daki <code>BBB/</code> klasöründen okunur. Bağlan ve klasörü seç.</p>
    <button type="button" class="btn" onclick={() => go(false)} disabled={busy}>
      {busy ? 'Bağlanıyor…' : 'Google ile bağlan'}
    </button>
    <button type="button" class="btn ghost" onclick={() => go(true)} disabled={busy}>
      Başka hesap / klasör seç
    </button>
    {#if error}<p class="err">{error}</p>{/if}
  </div>
</div>

<style>
  .ghost {
    background: transparent;
    border: 1px solid var(--hairline, #30363d);
    color: var(--ink-soft, #8b949e);
    margin-top: var(--space-03);
  }

  .connect {
    position: fixed;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: var(--space-06);
    background: var(--surface);
  }
  .card {
    max-width: 22rem;
    text-align: center;
  }
  h1 {
    margin: 0 0 var(--space-03);
    font-size: var(--font-20);
    color: var(--ink);
  }
  p {
    margin: 0 0 var(--space-05);
    color: var(--ink-soft);
    font-size: var(--font-14);
    line-height: 1.5;
  }
  code {
    font-family: var(--font-num);
  }
  .btn {
    padding: var(--space-03) var(--space-05);
    border: 1px solid var(--gold);
    border-radius: var(--radius-sm);
    background: var(--gold);
    color: #1a1400;
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .btn:disabled {
    opacity: 0.6;
    cursor: default;
  }
  .err {
    margin: var(--space-05) 0 0;
    color: var(--loss);
    font-size: var(--font-14);
  }
</style>
