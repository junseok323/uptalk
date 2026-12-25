// 워드(docx). docx-preview(Apache-2.0)로 HTML 을 만든다. 옛날 형식(.doc)은 읽지 못한다
import { BROKEN, LOCKED, fail, getFile } from './viewer.js'

export async function readDocx(url) {
  const buf = await getFile(url)
  // 암호가 걸린 docx 는 zip 이 아니라 옛 오피스 묶음(D0CF…)으로 저장된다
  const h = new Uint8Array(buf, 0, Math.min(2, buf.byteLength))
  if (h[0] === 0xd0 && h[1] === 0xcf) throw fail(LOCKED)
  try {
    const m = await import('docx-preview')
    const opt = { inWrapper: false, className: 'docx', useBase64URL: true, renderAltChunks: false, renderComments: false, renderChanges: false, ignoreLastRenderedPageBreak: false }
    const parsed = await m.parseAsync(buf, opt)
    return { kind: 'docx', free: () => {}, nodes: () => m.renderDocument(parsed, opt) }
  } catch (e) {
    console.warn('docx open', e)
    throw fail(BROKEN)
  }
}
