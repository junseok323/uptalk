// 한글 파일(hwp, hwpx) 열기. 오픈소스 rhwp(MIT) 엔진으로 쪽마다 SVG 그림을 만든다. 파일은 이 기기 안에서만 읽는다.
import { WEB_URL } from './platform.js'

const ENGINE = `rhwp-${__RHWP__}.wasm.gz`
export const isHwp = (name) => /\.hwpx?$/i.test(name || '')

// ── 보기 창 열고 닫기 (창은 HwpViewer.jsx 의 HwpHost 하나) ──
let cur = null
const subs = new Set()
const set = (v) => { cur = v; subs.forEach((f) => f()) }
export const hwpStore = { get: () => cur, sub: (f) => { subs.add(f); return () => subs.delete(f) } }
export const openHwp = (url, name) => set({ url, name })
// 열려 있던 창을 닫았으면 true (안드로이드 뒤로 가기)
export const closeHwp = () => { if (!cur) return false; set(null); return true }
// 파일 링크(<a>)에 다는 onClick: 한글 파일이면 브라우저 대신 큐엠톡 안에서 연다
export const hwpClick = (url, name) => (isHwp(name) ? (e) => { e.preventDefault(); openHwp(url, name) } : undefined)

// ── 엔진: 처음 한 번만 받아서 이 기기(IndexedDB)에 둔다. PC 앱은 file:// 이라 Cache API 를 못 쓴다 ──
const idb = (mode, fn) => new Promise((ok, no) => {
  const o = indexedDB.open('qm-hwp', 1)
  o.onupgradeneeded = () => o.result.createObjectStore('engine')
  o.onerror = () => no(o.error)
  o.onsuccess = () => {
    const db = o.result, t = db.transaction('engine', mode), r = fn(t.objectStore('engine'))
    t.oncomplete = () => { db.close(); ok(r.result) }
    t.onerror = t.onabort = () => { db.close(); no(t.error) }
  }
})

async function download(onProgress) {
  const res = await fetch(`${WEB_URL}hwp/${ENGINE}`)
  if (!res.ok) throw new Error('engine ' + res.status)
  const total = Number(res.headers.get('content-length')) || 0
  const rd = res.body.getReader(), parts = []
  for (let got = 0; ;) {
    const { done, value } = await rd.read()
    if (done) break
    parts.push(value); got += value.length
    if (total) onProgress?.(Math.min(99, Math.round((got / total) * 100)))
  }
  return new Blob(parts).arrayBuffer()
}
async function compile(buf) {
  const h = new Uint8Array(buf, 0, 2)
  // 서버가 이미 압축을 풀어서 줬으면 그대로 쓴다
  if (h[0] === 0x1f && h[1] === 0x8b) buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  return WebAssembly.compile(buf)
}

let engine = null
function loadEngine(onProgress) {
  engine ||= (async () => {
    let mod = null
    const saved = await idb('readonly', (s) => s.get(ENGINE)).catch(() => null)
    if (saved) mod = await compile(saved).catch(() => null)
    if (!mod) {
      const buf = await download(onProgress)
      mod = await compile(buf)
      await idb('readwrite', (s) => { s.clear(); return s.put(buf, ENGINE) }).catch(() => {})
    }
    // 엔진이 줄바꿈을 계산할 때 글자 폭을 물어본다
    const ctx = document.createElement('canvas').getContext('2d')
    let font = ''
    globalThis.measureTextWidth = (f, text) => { if (f !== font) { ctx.font = f; font = f } return ctx.measureText(text).width }
    const m = await import('@rhwp/core')
    await m.default({ module_or_path: mod })
    return m
  })().catch((e) => { engine = null; throw e })
  return engine
}

const fail = (msg, retry) => Object.assign(new Error(msg), { shown: true, retry })

// 결과 { pages: [{ width, height }], svg(i), free() }. onStep('engine', 퍼센트) | onStep('file')
export async function readHwp(url, onStep) {
  const file = fetch(url).then((r) => { if (!r.ok) throw r; return r.arrayBuffer() })
  file.catch(() => {})
  let m
  try { m = await loadEngine((n) => onStep?.('engine', n)) } catch (e) {
    console.warn('hwp engine', e)
    throw fail('한글 뷰어를 준비하지 못했어요. 인터넷을 확인하고 다시 열어 주세요.', true)
  }
  onStep?.('file')
  let buf
  try { buf = await file } catch { throw fail('파일을 받지 못했어요. 인터넷을 확인하고 다시 열어 주세요.', true) }
  let doc
  try {
    doc = new m.HwpDocument(new Uint8Array(buf))
    const pages = Array.from({ length: doc.pageCount() }, (_, i) => { const { width, height } = JSON.parse(doc.getPageInfo(i)); return { width, height } })
    return { pages, svg: (i) => doc.renderPageSvg(i), free: () => { try { doc.free() } catch { /* 이미 닫힘 */ } } }
  } catch (e) {
    console.warn('hwp open', e)
    try { doc?.free() } catch { /* 무시 */ }
    throw fail(/비밀번호|암호|password|encrypt/i.test(String(e?.message || e)) ? '암호가 걸린 파일이라 여기서는 열 수 없어요. 파일을 받아서 한글로 열어 주세요.' : '이 파일은 여기서 열지 못했어요. 파일을 받아서 한글로 열어 주세요.')
  }
}
