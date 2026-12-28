import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { readFileSync } from 'node:fs'

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'))
const { version } = read('./package.json')
const lib = (name) => JSON.stringify(read(`./node_modules/${name}/package.json`).version)

// 한글 뷰어 엔진(rhwp, 약 12MB)은 화면 파일에 넣지 않는다. 처음 한글 파일을 열 때만 받는다 (src/viewer.js, scripts/viewer-engines.mjs).
// 이 줄을 그대로 두면 vite 가 엔진을 화면 파일 안에 통째로 넣어 버린다
const hwpEngineOutside = {
  name: 'hwp-engine-outside',
  enforce: 'pre',
  transform(code, id) {
    if (!/@rhwp\/core\/rhwp\.js/.test(id)) return
    const out = code.replace("new URL('rhwp_bg.wasm', import.meta.url)", 'undefined')
    if (out === code) throw new Error('rhwp 가 바뀌어서 엔진을 화면 파일 밖으로 빼지 못했어요 (vite.config.js)')
    return { code: out, map: null }
  }
}

// 화면 전체를 index.html 한 파일로 만든다 → 이 파일만 내려받으면 재설치 없이 화면이 바로 바뀐다 (핫 업데이트)
// 안드로이드 앱(Capacitor)도 같은 한 파일을 그대로 쓴다. UI_BUILD(커밋 시각)는 휴대폰 화면 자동 업데이트의 순서 번호
export default defineConfig({
  plugins: [hwpEngineOutside, react(), viteSingleFile()],
  base: './',
  optimizeDeps: { exclude: ['@rhwp/core'] },
  define: { __APP_VERSION__: JSON.stringify(version), __UI_BUILD__: JSON.stringify(Number(process.env.UI_BUILD) || 0), __RHWP__: lib('@rhwp/core'), __PDFJS__: lib('pdfjs-dist'), __XLSX__: lib('xlsx'), __CAD__: lib('@node-projects/acad-ts'), __LIBARCHIVE__: lib('libarchive.js') }
})
