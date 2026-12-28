// 압축파일. 안의 목록을 보여 주고, 고른 파일만 그때 푼다. 휴대폰이나 PC 에 따로 저장하지 않는다.
// zip 은 직접 읽고, 7z·rar·tar 는 libarchive(BSD)를 따로 도는 워커에서 쓴다
import { BROKEN, fail, getFile, loadEngine, once } from './viewer.js'
import workerCode from './archive-worker.js?raw'

const MAX_FILES = 5000
const MAX_SIZE = 300 * 1024 * 1024 // 푼 크기가 이보다 크면 휴대폰이 멈출 수 있다
const LOCK = '암호가 걸린 압축파일이라 여기서는 열 수 없어요. 파일을 받아서 풀어 주세요.'
const BIG = '파일이 너무 커서 여기서는 열 수 없어요. 압축파일을 받아서 풀어 주세요.'
const BAD = '압축을 풀지 못했어요. 암호가 걸렸거나 깨진 파일일 수 있어요. 압축파일을 받아서 풀어 주세요.'

const HIDE = /(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db|desktop\.ini)(\/|$)/i // 맥·윈도가 넣은 숨김 파일
const tidy = (list) => list.filter((f) => f.path && !f.path.endsWith('/') && !HIDE.test(f.path)).slice(0, MAX_FILES)
  .map((f) => ({ ...f, name: f.path.split('/').pop(), dir: f.path.split('/').slice(0, -1).join('/') }))
  .sort((a, b) => a.dir.localeCompare(b.dir, 'ko', { numeric: true }) || a.name.localeCompare(b.name, 'ko', { numeric: true }))

export async function readArchive(url, onStep) {
  const buf = await getFile(url)
  const h = new Uint8Array(buf, 0, Math.min(4, buf.byteLength))
  if (h[0] === 0x50 && h[1] === 0x4b) {
    const z = readZip(buf)
    if (z) return { kind: 'archive', files: tidy(z), free: () => {} }
  }
  return readOther(buf, onStep)
}

// ── zip ──
const utf8 = new TextDecoder('utf-8', { fatal: true })
const korean = new TextDecoder('euc-kr')
// 윈도에서 만든 zip 은 이름이 한글 완성형(cp949)이라 그대로 읽으면 깨진다
const nameOf = (b) => { try { return utf8.decode(b) } catch { return korean.decode(b) } }
function readZip(buf) {
  const v = new DataView(buf), len = buf.byteLength
  let e = -1
  for (let i = len - 22; i >= Math.max(0, len - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { e = i; break }
  if (e < 0) throw fail(BROKEN)
  let count = v.getUint16(e + 10, true), at = v.getUint32(e + 16, true)
  const big = (o) => Number(v.getBigUint64(o, true))
  try {
    if ((count === 0xffff || at === 0xffffffff) && v.getUint32(e - 20, true) === 0x07064b50) { const q = big(e - 12); count = big(q + 32); at = big(q + 48) } // 4GB·65535개를 넘는 zip
    const out = []
    for (let n = 0; n < count && out.length < MAX_FILES * 2; n++) {
      if (v.getUint32(at, true) !== 0x02014b50) throw new Error('central directory')
      const flag = v.getUint16(at + 8, true), method = v.getUint16(at + 10, true), nl = v.getUint16(at + 28, true), xl = v.getUint16(at + 30, true)
      let csize = v.getUint32(at + 20, true), size = v.getUint32(at + 24, true), pos = v.getUint32(at + 42, true)
      for (let x = at + 46 + nl, end = x + xl; x + 4 <= end; x += 4 + v.getUint16(x + 2, true)) {
        if (v.getUint16(x, true) !== 1) continue
        let y = x + 4
        if (size === 0xffffffff) { size = big(y); y += 8 }
        if (csize === 0xffffffff) { csize = big(y); y += 8 }
        if (pos === 0xffffffff) pos = big(y)
      }
      const path = nameOf(new Uint8Array(buf, at + 46, nl)).replaceAll('\\', '/')
      if (method !== 0 && method !== 8 && !(flag & 1)) return null // 드문 방식은 libarchive 로
      out.push({ path, size, locked: !!(flag & 1), load: () => inflate(buf, { flag, method, csize, size, pos }) })
      at += 46 + nl + xl + v.getUint16(at + 32, true)
    }
    return out
  } catch (x) { console.warn('zip', x); throw fail(BROKEN) }
}
async function inflate(buf, f) {
  if (f.flag & 1) throw fail(LOCK)
  if (f.size > MAX_SIZE) throw fail(BIG)
  try {
    const v = new DataView(buf)
    const at = f.pos + 30 + v.getUint16(f.pos + 26, true) + v.getUint16(f.pos + 28, true)
    const raw = new Uint8Array(buf, at, f.csize)
    if (!f.method) return raw.slice().buffer
    // 적힌 크기와 다르게 끝없이 풀리는 파일은 중간에 멈춘다
    const out = new Uint8Array(f.size)
    let n = 0
    const rd = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
    for (;;) {
      const { done, value } = await rd.read()
      if (done) break
      if (n + value.length > f.size) { rd.cancel(); throw new Error('size') }
      out.set(value, n); n += value.length
    }
    if (n !== f.size) throw new Error('size')
    return out.buffer
  } catch (x) { console.warn('unzip', x); throw fail(BAD) }
}

// ── 7z, rar, tar ──
const engine = once(async (onProgress) => {
  const js = await loadEngine(`archive-${__LIBARCHIVE__}.js.gz`, (b) => URL.createObjectURL(new Blob([b, '\n;', workerCode], { type: 'text/javascript' })))
  const wasm = await loadEngine(`archivewasm-${__LIBARCHIVE__}.wasm.gz`, (b) => b, onProgress)
  return { js, wasm }
})
async function readOther(buf, onStep) {
  const { js, wasm } = await engine(onStep)
  onStep?.('file')
  // 워커는 부를 때마다 새로 띄우고 끝나면 닫는다 (메모리를 돌려받는다)
  const ask = (index) => new Promise((ok, no) => {
    const w = new Worker(js)
    const end = (f, x) => { clearTimeout(t); w.terminate(); f(x) }
    const t = setTimeout(() => end(no, new Error('시간 초과')), 90000)
    w.onmessage = ({ data }) => (data.error ? end(no, new Error(data.error)) : end(ok, data))
    w.onerror = (e) => end(no, new Error(e.message || 'worker'))
    w.postMessage({ buf, wasm, index, max: MAX_SIZE })
  })
  const list = await ask(-1).catch((e) => { console.warn('archive', e); throw fail(/passphrase|encrypt/i.test(e.message) ? LOCK : BROKEN) })
  if (!list.files.length) throw fail(list.locked ? LOCK : BROKEN)
  const files = list.files.map((f) => ({
    ...f, path: f.path.replaceAll('\\', '/').replace(/^\.\//, ''),
    load: async () => {
      if (f.locked) throw fail(LOCK)
      if (f.size > MAX_SIZE) throw fail(BIG)
      try { return (await ask(f.index)).data } catch (e) { console.warn('extract', e); throw fail(/passphrase|encrypt/i.test(e.message) ? LOCK : BAD) }
    }
  }))
  return { kind: 'archive', files: tidy(files), free: () => {} }
}
