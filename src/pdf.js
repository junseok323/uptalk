// PDF. 파이어폭스의 pdf.js(Apache-2.0)로 쪽마다 캔버스에 그린다. 파일 해석은 따로 도는 워커가 한다
import { BROKEN, ENGINE_URL, LOCKED, fail, getFile, loadEngine, once } from './viewer.js'

const engine = once(async (onProgress) => {
  const src = await loadEngine(`pdf-${__PDFJS__}.js.gz`, (b) => URL.createObjectURL(new Blob([b], { type: 'text/javascript' })), onProgress)
  const m = await import('pdfjs-dist/legacy/build/pdf.min.mjs')
  return { m, src }
})

const MAX_PIXELS = 12e6 // 휴대폰(특히 아이폰) 캔버스가 버티는 크기
export async function readPdf(url, onStep) {
  const file = getFile(url)
  file.catch(() => {})
  const { m, src } = await engine(onStep)
  onStep?.('file')
  const data = await file
  const port = new Worker(src)
  const worker = m.PDFWorker.create({ port })
  const base = `${ENGINE_URL}pdf-${__PDFJS__}/`
  const task = m.getDocument({ data, worker, cMapUrl: base + 'cmaps/', cMapPacked: true, standardFontDataUrl: base + 'standard_fonts/', wasmUrl: base + 'wasm/', iccUrl: base + 'iccs/', useWorkerFetch: true })
  const free = () => { task.destroy().catch(() => {}).finally(() => { worker.destroy(); port.terminate() }) }
  try {
    const crashed = new Promise((_, no) => { port.onerror = (e) => no(new Error('pdf worker ' + (e.message || ''))) })
    const doc = await Promise.race([task.promise, crashed])
    const size = (p) => { const v = p.getViewport({ scale: 96 / 72 }); return { width: v.width, height: v.height } }
    // 쪽이 많으면 첫 쪽 크기로 자리를 잡아 두고, 그릴 때 제 크기로 고친다
    const first = size(await doc.getPage(1))
    return {
      kind: 'pdf', pages: Array.from({ length: doc.numPages }, () => first), free,
      size: async (i) => size(await doc.getPage(i + 1)),
      // canvas 에 가로 cssW 크기로 그린다. 돌려주는 cancel() 로 멈춘다
      draw: async (i, canvas, cssW, onTask) => {
        const page = await doc.getPage(i + 1)
        const v1 = page.getViewport({ scale: 1 })
        let k = (cssW * Math.min(3, window.devicePixelRatio || 1)) / v1.width
        k *= Math.min(1, Math.sqrt(MAX_PIXELS / (v1.width * v1.height * k * k)))
        const viewport = page.getViewport({ scale: k })
        canvas.width = Math.floor(viewport.width); canvas.height = Math.floor(viewport.height)
        const r = page.render({ canvas, viewport })
        onTask(() => r.cancel())
        await r.promise
      }
    }
  } catch (e) {
    console.warn('pdf open', e)
    free()
    throw fail(e?.name === 'PasswordException' ? LOCKED : BROKEN)
  }
}
