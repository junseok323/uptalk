// 파일 뷰어 엔진(한글 rhwp, PDF pdf.js, 엑셀 SheetJS, 캐드 acad-ts, 압축 libarchive)을 압축해 dist/hwp/ 에 둔다.
// web.yml 이 GitHub Pages 에 올리고, 모든 앱이 그 파일을 처음 열 때 한 번만 받아 쓴다 (src/viewer.js)
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

const mod = (p) => new URL('../node_modules/' + p, import.meta.url)
const version = (name) => JSON.parse(readFileSync(mod(name + '/package.json'), 'utf8')).version
const out = new URL('../dist/hwp/', import.meta.url)
mkdirSync(out, { recursive: true })

const pack = (src, name, edit = (b) => b) => {
  const gz = gzipSync(edit(readFileSync(mod(src))), { level: 9 })
  writeFileSync(new URL(name, out), gz)
  console.log(`${name}: ${(gz.length / 1024 / 1024).toFixed(1)}MB`)
}
// PC 앱(file://)은 모듈 워커를 못 띄운다. pdf.js 워커를 보통 스크립트로 바꾼다
const classic = (b) => {
  const s = b.toString('utf8'), out = s.replace(/export\s*\{[^}]*\};?\s*(\/\/# sourceMappingURL=\S*\s*)?$/, '').replaceAll('import.meta.url', 'self.location.href')
  if (/\bimport\.meta\b|^\s*(import|export)\s*[{*]/m.test(out) || out.length === s.length) throw new Error('pdf.js 워커가 바뀌어서 보통 스크립트로 못 바꿨어요 (viewer-engines.mjs)')
  return `(async()=>{${out}\n})()`
}
const pdf = version('pdfjs-dist')
pack('@rhwp/core/rhwp_bg.wasm', `rhwp-${version('@rhwp/core')}.wasm.gz`)
pack('pdfjs-dist/legacy/build/pdf.worker.min.mjs', `pdf-${pdf}.js.gz`, classic)
pack('xlsx/dist/xlsx.full.min.js', `xlsx-${version('xlsx')}.js.gz`)

// 캐드·압축도 마찬가지로 보통 스크립트로 바꾸고, self 에 걸어 둔다 (cad-worker.js, archive-worker.js 가 쓴다)
const must = (out, what) => { if (/\bimport\.meta\b|^\s*export\s/m.test(out)) throw new Error(what + ' 가 바뀌어서 보통 스크립트로 못 바꿨어요 (viewer-engines.mjs)'); return out }
const cad = (b) => {
  const s = b.toString('utf8'), i = s.lastIndexOf('export{')
  if (i < 0) throw new Error('acad-ts 의 export 를 못 찾았어요 (viewer-engines.mjs)')
  const names = s.slice(i + 7, s.indexOf('}', i)).split(',').map((x) => { const [a, n] = x.trim().split(/\s+as\s+/); return `${n || a}:${a}` })
  return must(`(()=>{${s.slice(0, i)}\nself.ACAD={${names.join(',')}}})()`, 'acad-ts')
}
const arc = (b) => must(b.toString('utf8').replaceAll('import.meta.url', 'self.location.href').replace(/export default libarchive;?/, 'self.Libarchive = libarchive'), 'libarchive')
pack('@node-projects/acad-ts/dist/index-min.js', `cad-${version('@node-projects/acad-ts')}.js.gz`, cad)
pack('libarchive.js/src/webworker/wasm-gen/libarchive.js', `archive-${version('libarchive.js')}.js.gz`, arc)
pack('libarchive.js/dist/libarchive.wasm', `archivewasm-${version('libarchive.js')}.wasm.gz`)

// PDF 에 글꼴이 안 들어 있을 때(한글 포함) 쓰는 글자표·기본 글꼴, 스캔 그림을 푸는 부품. 필요한 것만 그때그때 받는다
for (const d of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) cpSync(mod('pdfjs-dist/' + d), new URL(`pdf-${pdf}/${d}`, out), { recursive: true, filter: (f) => !/quickjs|nowasm/i.test(f) })

writeFileSync(new URL('LICENSE.txt', out), [['rhwp', '@rhwp/core/LICENSE'], ['pdf.js', 'pdfjs-dist/LICENSE'], ['SheetJS', 'xlsx/LICENSE'], ['docx-preview', 'docx-preview/LICENSE'], ['acad-ts', '@node-projects/acad-ts/LICENSE'], ['libarchive.js', 'libarchive.js/LICENSE']]
  .map(([n, p]) => `===== ${n} =====\n\n${readFileSync(mod(p), 'utf8')}`).join('\n\n'))
