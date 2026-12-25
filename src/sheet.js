// 엑셀(xlsx, xlsm, xls). SheetJS(Apache-2.0)로 읽는다. 이상한 파일이 앱을 멈추거나 건드리지 못하게 따로 도는 워커에서만 읽고,
// 화면에는 글자와 모양 값만 받아 온다 (sheet-worker.js)
import { BROKEN, LOCKED, fail, getFile, loadEngine, once } from './viewer.js'
import workerCode from './sheet-worker.js?raw'

const engine = once((onProgress) => loadEngine(`xlsx-${__XLSX__}.js.gz`, (b) => URL.createObjectURL(new Blob([b, '\n;', workerCode], { type: 'text/javascript' })), onProgress))

export async function readSheet(url, onStep) {
  const file = getFile(url)
  file.catch(() => {})
  const src = await engine(onStep)
  onStep?.('file')
  const buf = await file
  const w = new Worker(src)
  try {
    const r = await new Promise((ok, no) => {
      const t = setTimeout(() => no(new Error('시간 초과')), 45000)
      w.onmessage = (e) => { clearTimeout(t); ok(e.data) }
      w.onerror = (e) => { clearTimeout(t); no(new Error(e.message || 'worker')) }
      w.postMessage(buf, [buf])
    })
    if (r.error) throw new Error(r.error)
    return { kind: 'sheet', ...r, free: () => {} }
  } catch (e) {
    console.warn('sheet open', e)
    throw fail(/password|encrypt/i.test(e.message) && !/zip/i.test(e.message) ? LOCKED : BROKEN)
  } finally { w.terminate() }
}
