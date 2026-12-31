// 파일 바로 보기: 한글(hwp, hwpx)·엑셀(xlsx, xlsm, xls)·워드(docx)·PDF·캐드(dwg, dxf)·압축파일(zip, 7z, rar, tar)을 다른 앱 없이 큐엠톡 안에서 연다.
// 파일은 이 기기 안에서만 읽는다. 창은 FileViewer.jsx, 읽는 방법은 hwp.js · sheet.js · docx.js · pdf.js · cad.js · archive.js
import { WEB_URL } from './platform.js'
import { openable } from './fileurl.js'

const KINDS = [['hwp', /\.hwpx?$/i], ['sheet', /\.(xlsx|xlsm|xls)$/i], ['docx', /\.docx$/i], ['pdf', /\.pdf$/i], ['cad', /\.(dwg|dxf)$/i], ['archive', /\.(zip|7z|rar|tar|tgz)$|\.tar\.gz$/i]]
// 압축파일 안에서만: 사진과 글 (채팅의 사진은 원래 보던 창으로 본다)
const INNER = [['image', /\.(jpe?g|png|gif|webp|bmp)$/i], ['text', /\.(txt|csv|log|ini|json|xml|md)$/i]]
const find = (list, name) => list.find(([, re]) => re.test(name || ''))?.[0] || null
export const kindOf = (name, inner) => find(KINDS, name) || (inner ? find(INNER, name) : null)
export const canView = (name) => !!kindOf(name)

// ── 보기 창 열고 닫기 (창은 FileViewer.jsx 의 ViewerHost 하나) ──
// 압축파일 안의 파일을 열면 목록 창 위에 하나 더 쌓인다. 닫으면 목록으로 돌아온다
let stack = []
const subs = new Set()
const set = (v) => { stack = v; subs.forEach((f) => f()) }
export const viewerStore = { get: () => stack, sub: (f) => { subs.add(f); return () => subs.delete(f) } }
export const openViewer = (url, name) => set([{ url, name }])
// load(): 파일 내용(ArrayBuffer)을 돌려주는 함수
export const openInner = (load, name) => set([...stack, { url: load, name, inner: true }])
// 맨 위 창을 닫는다. all 이면 전부. 열려 있던 창을 닫았으면 true (안드로이드 뒤로 가기)
export const closeViewer = (all) => { if (!stack.length) return false; set(all === true ? [] : stack.slice(0, -1)); return true }
// 파일 링크(<a>)에 다는 onClick: 볼 수 있는 파일이면 브라우저 대신 큐엠톡 안에서 연다
export const viewClick = (url, name) => (canView(name) ? (e) => { e.preventDefault(); openViewer(url, name) } : undefined)

// 업무·결재 첨부: 사진도 큐엠톡 안에서 연다
export const canOpen = (name) => !!kindOf(name, true)
export const openClick = (url, name) => (canOpen(name) ? (e) => { e.preventDefault(); set([{ url, name, any: true }]) } : undefined)
// 아직 안 올린 파일을 보내기 전에 열어 본다
export const openLocal = (file) => set([{ url: () => file.arrayBuffer(), name: file.name, any: true, local: true }])

// 직원에게 그대로 보여 줄 오류
export const fail = (msg, retry) => Object.assign(new Error(msg), { shown: true, retry })
export const LOCKED = '암호가 걸린 파일이라 여기서는 열 수 없어요. 파일을 받아서 열어 주세요.'
export const BROKEN = '이 파일은 여기서 열지 못했어요. 파일을 받아서 열어 주세요.'

// url: 주소 또는 내용을 돌려주는 함수 (압축파일 안의 파일)
export async function getFile(url) {
  if (typeof url === 'function') return url()
  try {
    const r = await fetch(await openable(url))
    if (!r.ok) throw r
    return await r.arrayBuffer()
  } catch { throw fail('파일을 받지 못했어요. 인터넷을 확인하고 다시 열어 주세요.', true) }
}

// ── 엔진: 처음 한 번만 받아서 이 기기(IndexedDB)에 둔다. PC 앱은 file:// 이라 Cache API 를 못 쓴다 ──
export const ENGINE_URL = `${WEB_URL}hwp/`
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
async function download(name, onProgress) {
  const res = await fetch(ENGINE_URL + name)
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
async function unzip(buf) {
  const h = new Uint8Array(buf, 0, 2)
  // 서버가 이미 압축을 풀어서 줬으면 그대로 쓴다
  return h[0] === 0x1f && h[1] === 0x8b ? new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : buf
}
// name: '<엔진>-<버전>.…gz'. use(압축 푼 내용) 의 결과를 돌려준다. 저장해 둔 것이 깨졌으면 다시 받는다
export async function loadEngine(name, use, onProgress) {
  const saved = await idb('readonly', (s) => s.get(name)).catch(() => null)
  if (saved) try { return await use(await unzip(saved)) } catch { /* 다시 받는다 */ }
  const buf = await download(name, onProgress)
  const out = await use(await unzip(buf))
  await idb('readwrite', (s) => {
    // 같은 엔진의 예전 버전은 지운다
    const all = s.getAllKeys()
    all.onsuccess = () => all.result.forEach((k) => { if (k !== name && k.split('-')[0] === name.split('-')[0]) s.delete(k) })
    return s.put(buf, name)
  }).catch(() => {})
  return out
}
// 한 번 준비한 엔진은 계속 쓰고, 실패하면 다음에 다시 해 본다
export function once(make) {
  let p = null
  return (onStep) => {
    p ||= make((n) => onStep?.('engine', n)).catch((e) => { p = null; console.warn('viewer engine', e); throw fail('파일 뷰어를 준비하지 못했어요. 인터넷을 확인하고 다시 열어 주세요.', true) })
    return p
  }
}
