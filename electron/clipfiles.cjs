// 사진·파일을 이 PC 의 클립보드에 '파일'로 넣는다 (탐색기에서 Ctrl+C 한 것과 같다). 카톡 대화방에서 Ctrl+V 하면 보내진다.
// electron 의 clipboard 는 여러 파일을 못 넣어서 Windows 에 들어 있는 PowerShell 을 쓴다. 파일 이름은 명령에 섞지 않고 환경 변수로 넘긴다
const fs = require('fs')
const path = require('path')
const { execFile } = require('child_process')

const KEEP = 24 * 3600e3 // 붙여넣을 수 있게 하루 두었다가 지운다
const safeName = (name) => {
  const s = String(name || '파일').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^\.+/, '').replace(/[. ]+$/, '') || '파일'
  const ext = path.extname(s).slice(0, 20)
  return s.slice(0, s.length - path.extname(s).length).slice(0, 120) + ext
}

function cleanOld(root) {
  try {
    for (const d of fs.readdirSync(root)) {
      const p = path.join(root, d)
      try { if (Date.now() - fs.statSync(p).mtimeMs > KEEP) fs.rmSync(p, { recursive: true, force: true }) } catch {}
    }
  } catch {}
}

function putFiles(paths) {
  const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  return new Promise((ok, no) => {
    execFile(exe, ['-NoProfile', '-NonInteractive', '-STA', '-Command', "$ErrorActionPreference='Stop'; [string[]]$f = $env:QM_FILES | ConvertFrom-Json; Set-Clipboard -LiteralPath $f"],
      { windowsHide: true, timeout: 20000, env: { ...process.env, QM_FILES: JSON.stringify(paths) } },
      (e) => (e ? no(new Error('파일을 복사하지 못했어요')) : ok()))
  })
}

// files: [{ url, name }], getBuf(url) → Buffer | null. 하나라도 못 받으면 아무것도 복사하지 않는다
async function copyFiles({ root, files, getBuf, put = putFiles }) {
  cleanOld(root)
  fs.mkdirSync(root, { recursive: true })
  const dir = fs.mkdtempSync(path.join(root, 'k'))
  const used = new Set()
  const paths = files.map((f) => {
    const n = safeName(f.name), ext = path.extname(n), base = n.slice(0, n.length - ext.length)
    let t = n
    for (let i = 1; used.has(t.toLowerCase()); i++) t = `${base}_${i}${ext}`
    used.add(t.toLowerCase())
    return path.join(dir, t)
  })
  let next = 0
  const work = async () => {
    while (next < files.length) {
      const i = next++
      const buf = await getBuf(files[i].url)
      if (!buf || !buf.length) throw new Error('파일을 받지 못했어요')
      await fs.promises.writeFile(paths[i], buf)
    }
  }
  try {
    await Promise.all([work(), work(), work()])
    await put(paths)
  } catch (e) { try { fs.rmSync(dir, { recursive: true, force: true }) } catch {} throw e }
  return paths
}

// 설치된 PC 카톡 (없으면 null)
const kakaoExe = () => [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean)
  .map((d) => path.join(d, 'Kakao', 'KakaoTalk', 'KakaoTalk.exe')).find((p) => fs.existsSync(p)) || null

module.exports = { copyFiles, putFiles, kakaoExe, safeName }
