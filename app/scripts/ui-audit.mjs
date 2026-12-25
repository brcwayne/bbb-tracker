// Sayfaları başsız Chrome'da gerçek boyutta çizer, ekran görüntüsü alır ve ölçer.
// Kullanım: node scripts/ui-audit.mjs --out <klasör> [--base http://localhost:5233] [--modes v3,v2,classic] [--routes panorama,vergi] [--widths 390,1280]
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d }
const base = arg('base', 'http://localhost:5233')
const out = resolve(arg('out', join(tmpdir(), 'ui-audit')))
const modes = arg('modes', 'v3').split(',')
const widths = arg('widths', '390,1280').split(',').map(Number)
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

const read = (n) => { try { return JSON.parse(readFileSync(new URL(`../../data/${n}.json`, import.meta.url), 'utf8')) } catch { return [] } }
const hesap = read('personal_accounts')[0]?.kod
const kisi = read('people')[0]?.kod
const all = {
  panorama: '', portfoyler: 'portfoyler', kurumlar: 'kurumlar', pozisyonlar: 'pozisyonlar', aylik: 'aylik', banka: 'banka',
  temettu: 'temettu', vergi: 'vergi', ekle: 'ekle', log: 'log',
  hesaplar: 'h/hesaplar', ozet: 'h/ozet', harcamalar: 'h/harcamalar', taksitler: 'h/taksitler', tekrarlar: 'h/tekrarlar',
  borclar: 'h/borclar', kisiler: 'h/kisiler',
  ...(hesap ? { hesap: `h/hesap/${encodeURIComponent(hesap)}` } : {}),
  ...(kisi ? { kisi: `h/borclar/${encodeURIComponent(kisi)}` } : {}),
}
const routes = arg('routes', Object.keys(all).join(',')).split(',')

const profile = mkdtempSync(join(tmpdir(), 'ui-audit-profile-'))
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--hide-scrollbars', '--no-first-run', 'about:blank'])
const wsUrl = await new Promise((ok, no) => {
  chrome.stderr.on('data', (d) => { const m = String(d).match(/ws:\/\/\S+/); if (m) ok(m[0]) })
  chrome.on('exit', () => no(new Error('Chrome açılamadı')))
})
const port = new URL(wsUrl).port
const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page')
const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((ok) => (ws.onopen = ok))
let id = 0
const waiting = new Map(), errors = []
ws.onmessage = (e) => {
  const m = JSON.parse(e.data)
  if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id) }
  else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text)
}
const send = (method, params = {}) => new Promise((ok, no) => {
  waiting.set(++id, (m) => (m.error ? no(new Error(m.error.message)) : ok(m.result)))
  ws.send(JSON.stringify({ id, method, params }))
})
const run = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms))

// Sayfanın içinde çalışır.
const measure = `(() => {
  const vw = document.documentElement.clientWidth
  const vis = (el) => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none' }
  const name = (el) => el.tagName.toLowerCase() + (el.classList.length ? '.' + [...el.classList].filter(c => !c.startsWith('svelte-')).join('.') : '') + ' "' + (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 24) + '"'
  const scrolls = (el) => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { if (getComputedStyle(p).overflowX !== 'visible') return true } return false }
  const els = [...document.body.querySelectorAll('*')].filter(vis)
  const outside = els.filter(el => { const r = el.getBoundingClientRect(); return (r.right > vw + 1 || r.left < -1) && !scrolls(el) }).map(name)
  const tiny = els.filter(el => !el.closest('svg') && [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(el).fontSize) < 11.9).map(name)
  const clipped = els.filter(el => { const s = getComputedStyle(el); return s.overflowX === 'hidden' && s.textOverflow !== 'ellipsis' && el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 1 && el.textContent.trim() }).map(name)
  const controls = els.filter(el => el.matches('button, select, input:not([type=hidden]):not([type=checkbox]):not([type=radio]), a.btn, [role=button], nav a'))
  const small = controls.filter(el => { const r = el.getBoundingClientRect(); return r.height < 31.5 }).map(name)
  return { title: document.querySelector('h1, h2')?.textContent.trim().slice(0, 40) ?? '', overflowX: document.documentElement.scrollWidth - vw, outside: outside.slice(0, 8), outsideN: outside.length, tiny: tiny.slice(0, 8), tinyN: tiny.length, clipped: clipped.slice(0, 8), clippedN: clipped.length, small: small.slice(0, 8), smallN: small.length, height: document.documentElement.scrollHeight }
})()`

await send('Page.enable'); await send('Runtime.enable')
mkdirSync(out, { recursive: true })
const report = []
try {
  for (const mode of modes) {
    const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.setItem('bbb-ui-mode', '${mode}') } catch {}` })
    for (const width of widths) {
      const mobile = width < 672
      await send('Emulation.setDeviceMetricsOverride', { width, height: mobile ? 844 : 800, deviceScaleFactor: 1, mobile })
      await send('Emulation.setTouchEmulationEnabled', { enabled: mobile })
      for (const route of routes) {
        errors.length = 0
        await send('Page.navigate', { url: 'about:blank' })
        await send('Page.navigate', { url: `${base}/#/${all[route]}` })
        await sleep(1400)
        const m = await run(measure)
        const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: Math.min(m.height, 2200), scale: 1 } })
        const file = `${mode}-${width}-${route}.png`
        writeFileSync(join(out, file), Buffer.from(shot.data, 'base64'))
        report.push({ mode, width, route, ...m, errors: [...errors] })
      }
    }
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier })
  }
} finally {
  ws.close(); chrome.kill(); await sleep(500)
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
}
writeFileSync(join(out, 'rapor.json'), JSON.stringify(report, null, 1))
let bad = 0
for (const r of report) {
  const p = []
  if (r.overflowX > 0) p.push(`yatay taşma ${r.overflowX}px`)
  if (r.outsideN) p.push(`ekran dışı ${r.outsideN}: ${r.outside[0]}`)
  if (r.clippedN) p.push(`kırpık ${r.clippedN}: ${r.clipped[0]}`)
  if (r.tinyN) p.push(`12px altı ${r.tinyN}: ${r.tiny[0]}`)
  if (r.smallN) p.push(`32px altı kontrol ${r.smallN}: ${r.small[0]}`)
  if (r.errors.length) p.push(`HATA ${r.errors[0].slice(0, 120)}`)
  if (p.length) { bad++; console.log(`${r.mode} ${r.width} ${r.route} [${r.title}] — ${p.join(' | ')}`) }
}
console.log(`${report.length} görüntü, ${bad} tanesinde bulgu → ${out}`)
