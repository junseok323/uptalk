import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { readFileSync } from 'node:fs'

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

// 화면 전체를 index.html 한 파일로 만든다 → 이 파일만 내려받으면 재설치 없이 화면이 바로 바뀐다 (핫 업데이트)
// 안드로이드 앱(Capacitor)도 같은 한 파일을 그대로 쓴다. UI_BUILD(커밋 시각)는 휴대폰 화면 자동 업데이트의 순서 번호
export default defineConfig({ plugins: [react(), viteSingleFile()], base: './', define: { __APP_VERSION__: JSON.stringify(version), __UI_BUILD__: JSON.stringify(Number(process.env.UI_BUILD) || 0) } })
