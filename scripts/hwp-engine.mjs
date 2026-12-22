// 한글 뷰어 엔진(rhwp)을 압축해 dist/hwp/ 에 둔다. web.yml 이 GitHub Pages 에 올리고, 모든 앱이 거기서 한 번 받아 쓴다 (src/hwp.js)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

const pkg = new URL('../node_modules/@rhwp/core/', import.meta.url)
const { version } = JSON.parse(readFileSync(new URL('package.json', pkg), 'utf8'))
const out = new URL('../dist/hwp/', import.meta.url)
mkdirSync(out, { recursive: true })
const gz = gzipSync(readFileSync(new URL('rhwp_bg.wasm', pkg)), { level: 9 })
writeFileSync(new URL(`rhwp-${version}.wasm.gz`, out), gz)
writeFileSync(new URL('LICENSE.txt', out), readFileSync(new URL('LICENSE', pkg)))
console.log(`rhwp ${version}: ${(gz.length / 1024 / 1024).toFixed(1)}MB`)
