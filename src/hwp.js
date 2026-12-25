// 한글 파일(hwp, hwpx). 오픈소스 rhwp(MIT) 엔진으로 쪽마다 SVG 그림을 만든다
import { BROKEN, LOCKED, fail, getFile, loadEngine, once } from './viewer.js'

const engine = once(async (onProgress) => {
  const mod = await loadEngine(`rhwp-${__RHWP__}.wasm.gz`, (b) => WebAssembly.compile(b), onProgress)
  // 엔진이 줄바꿈을 계산할 때 글자 폭을 물어본다
  const ctx = document.createElement('canvas').getContext('2d')
  let font = ''
  globalThis.measureTextWidth = (f, text) => { if (f !== font) { ctx.font = f; font = f } return ctx.measureText(text).width }
  const m = await import('@rhwp/core')
  await m.default({ module_or_path: mod })
  return m
})

export async function readHwp(url, onStep) {
  const file = getFile(url)
  file.catch(() => {})
  const m = await engine(onStep)
  onStep?.('file')
  const buf = await file
  let doc
  try {
    doc = new m.HwpDocument(new Uint8Array(buf))
    const pages = Array.from({ length: doc.pageCount() }, (_, i) => { const { width, height } = JSON.parse(doc.getPageInfo(i)); return { width, height } })
    return { kind: 'hwp', pages, svg: (i) => doc.renderPageSvg(i), free: () => { try { doc.free() } catch { /* 이미 닫힘 */ } } }
  } catch (e) {
    console.warn('hwp open', e)
    try { doc?.free() } catch { /* 무시 */ }
    throw fail(/비밀번호|암호|password|encrypt/i.test(String(e?.message || e)) ? LOCKED : BROKEN)
  }
}
