// 큐엠톡 데스크톱 앱: 창, 트레이 아이콘, 우측 하단 알림 팝업, 자동 업데이트
const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, nativeImage, shell, powerMonitor, screen, desktopCapturer } = require('electron')
const path = require('path')
const { autoUpdater } = require('electron-updater')

const DEV_URL = process.env.VITE_DEV_SERVER_URL
// 화면 밖에 둔 채팅방 창(작업표시줄 미리보기용)도 계속 그려지게: 가려진 창 그리기 멈춤을 끈다
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')
let win = null
let tray = null
let quitting = false
// 윈도우 시작할 때 자동 실행된 경우에는 창 없이 트레이에만 띄운다
// 조용한 업데이트 뒤 다시 켜질 때도 이전처럼 숨긴 상태로 시작한다 (표시 파일 사용)
const fs = require('fs')
const hiddenFlag = () => path.join(app.getPath('userData'), 'start-hidden.flag')
let startHidden = process.argv.includes('--hidden')
try { if (fs.existsSync(hiddenFlag())) { startHidden = true; fs.unlinkSync(hiddenFlag()) } } catch {}

// 한 PC에서 큐엠톡은 하나만 실행
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  // 알림의 [답장]/[읽음] 버튼은 qmtalk:// 주소로 이 프로그램을 다시 부른다
  app.on('second-instance', (_e, argv) => {
    const url = (argv || []).find((a) => String(a).startsWith('qmtalk://'))
    if (url) handleLink(url)
    else showWindow()
  })
}

app.setAppUserModelId('com.company.uptalk') // Windows 알림에 앱 이름이 뜨도록
try { if (process.platform === 'win32' && app.isPackaged) app.setAsDefaultProtocolClient('qmtalk') } catch {}
function handleLink(url) {
  const m = String(url).match(/^qmtalk:\/\/(open|reply|read|chat)\/([^/?#]*)/)
  if (!m) return showWindow()
  const rid = decodeURIComponent(m[2])
  if (m[1] === 'open') openRoom(rid)
  else if (m[1] === 'reply' || m[1] === 'chat') openPopout(rid) // 작은 창으로 바로 답장 / 작업표시줄 채팅 목록에서 고른 방
  else win?.webContents.send('mark-read', rid)
}

function icon() {
  // electron/ 폴더는 설치본에 들어가므로 아이콘도 여기 둔다 (build/ 는 설치본에 없음 → 트레이 아이콘이 안 보였던 원인)
  // Windows 는 여러 크기가 든 .ico 가 작업표시줄에서 선명하다
  const ico = path.join(__dirname, 'icon.ico')
  if (process.platform === 'win32') {
    const im = nativeImage.createFromPath(ico)
    if (!im.isEmpty()) return im
  }
  return nativeImage.createFromPath(path.join(__dirname, 'icon.png'))
}
// 작업표시줄·바로가기에 쓰는 아이콘 파일 (설치 폴더 resources\icon.ico, 없으면 exe 자체)
function iconFile() {
  const f = path.join(process.resourcesPath || '', 'icon.ico')
  return app.isPackaged && fs.existsSync(f) ? f : process.execPath
}

function showWindow() {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function createWindow() {
  win = new BrowserWindow({
    show: false,
    width: 1200,
    height: 800,
    minWidth: 760,
    minHeight: 520,
    title: '큐엠톡',
    icon: icon(),
    autoHideMenuBar: true,
    // 윈도우 기본 제목 표시줄 대신 앱 맨 위 막대를 제목 표시줄로 쓴다 (최소화·최대화·닫기 버튼만 오른쪽에 겹쳐 둠)
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#26282c', symbolColor: '#d4d5d8', height: 34 },
    backgroundColor: '#2f3136',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      backgroundThrottling: false, // 최소화·숨김 상태에서도 실시간 연결(접속 중 표시, 알림)이 끊기지 않게
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  // 작업표시줄 아이콘·고정을 이 프로그램(exe)의 QM 아이콘으로 확실히 묶는다 (빈 아이콘 방지)
  if (process.platform === 'win32') {
    try {
      win.setAppDetails({ appId: 'com.company.uptalk', appIconPath: iconFile(), appIconIndex: 0, relaunchCommand: `"${process.execPath}"`, relaunchDisplayName: '큐엠톡' })
    } catch {}
  }
  // 윈도우 시작 때(--hidden)는 작업표시줄에만 최소화해서 띄운다
  win.once('ready-to-show', () => { if (startHidden) { win.showInactive(); win.minimize() } else win.show() })

  if (DEV_URL) win.loadURL(DEV_URL)
  else win.loadFile(uiFile())

  // 링크는 기본 브라우저로 연다
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })

  // X 버튼은 트레이로 숨기기 (메신저처럼 계속 알림 받기)
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault()
      // 닫아도 작업표시줄에는 남겨 둔다 (최소화). 완전히 끄려면 트레이 메뉴 > 종료
      win.minimize()
    }
  })
}

// ---------- 절전 막기 (선택): 켜면 큐엠톡이 켜져 있는 동안 PC가 절전에 들어가지 않는다. 기본은 꺼짐 ----------
// 큐엠톡 자체는 최소화·숨김 상태에서도 멈추지 않는다 (webPreferences.backgroundThrottling: false)
const powerFile = () => path.join(app.getPath('userData'), 'power.json')
let noSleep = false
try { const p = JSON.parse(fs.readFileSync(powerFile(), 'utf8')); noSleep = p.chosen === true && p.noSleep === true } catch {}
let sleepBlock = null
function applyNoSleep() {
  const { powerSaveBlocker } = require('electron')
  if (noSleep && (sleepBlock === null || !powerSaveBlocker.isStarted(sleepBlock))) sleepBlock = powerSaveBlocker.start('prevent-app-suspension')
  if (!noSleep && sleepBlock !== null) { try { powerSaveBlocker.stop(sleepBlock) } catch {} sleepBlock = null }
}
function setNoSleep(v) {
  noSleep = !!v
  try { fs.writeFileSync(powerFile(), JSON.stringify({ noSleep, chosen: true })) } catch {}
  applyNoSleep()
  if (tray) createTrayMenu()
}
ipcMain.handle('power:get', () => noSleep)
ipcMain.handle('power:set', (_e, v) => { setNoSleep(v); return noSleep })

function createTray() {
  tray = new Tray(icon().resize({ width: 16, height: 16 }))
  tray.setToolTip('큐엠톡')
  createTrayMenu()
  tray.on('click', showWindow)
}
function createTrayMenu() {
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '큐엠톡 열기', click: showWindow },
    { label: '업데이트 확인', click: () => checkUpdates(true) },
    { label: 'PC 절전 막기 (켜져 있는 동안)', type: 'checkbox', checked: noSleep, click: (mi) => setNoSleep(mi.checked) },
    { label: '새 메시지 온 방을 작업표시줄에 따로 띄우기', type: 'checkbox', checked: autoChats, click: (mi) => setAutoChats(mi.checked) },
    { type: 'separator' },
    { label: '종료', click: () => { quitting = true; app.quit() } }
  ]))
}

// ---------- 화면 핫 업데이트 (재설치·재시작 없이 화면만 바로 교체) ----------
// 릴리스마다 ui.json({version, shellApi}) 과 ui.html(화면 전체 한 파일)을 올린다.
// 이 프로그램(껍데기)이 지원하는 shellApi 이하인 화면만 받아서 쓴다. main/preload 를 바꾸면 SHELL_API 를 올릴 것.
const SHELL_API = 2
// 프로그램(electron/ 폴더) 자체를 바꿀 때만 올린다. 이 숫자가 올라간 릴리스만 설치 파일로 업데이트하고,
// 나머지는 화면만 바꿔서 창이 닫히지 않는다.
const SHELL_BUILD = 22
const UI_BASE = 'https://github.com/junseok323/uptalk/releases/latest/download/'
const uiDir = () => path.join(app.getPath('userData'), 'ui')
const newer = (a, b) => {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number)
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0)
  return false
}
function readUiState() {
  try { return JSON.parse(fs.readFileSync(path.join(uiDir(), 'current.json'), 'utf8')) } catch { return null }
}
let uiVersion = app.getVersion()
function uiFile() {
  const st = readUiState()
  const f = st && path.join(uiDir(), st.file)
  if (st && newer(st.version, app.getVersion()) && st.shellApi <= SHELL_API && fs.existsSync(f)) {
    uiVersion = st.version
    return f
  }
  return path.join(__dirname, '..', 'dist', 'index.html')
}
let uiPending = false
let uiError = ''
// 화면 파일 받기: electron net.fetch 가 실패하면 Node https 로 한 번 더 (리다이렉트 따라감)
async function getBuf(url) {
  try {
    const { net } = require('electron')
    const r = await net.fetch(url, { cache: 'no-store' })
    if (r.ok) return Buffer.from(await r.arrayBuffer())
    if (r.status === 404) return null
  } catch {}
  const https = require('https')
  return new Promise((resolve) => {
    const go = (u, n) => https.get(u, { headers: { 'User-Agent': 'qmtalk', 'Cache-Control': 'no-cache' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && n < 5) { res.resume(); return go(new URL(res.headers.location, u).toString(), n + 1) }
      if (res.statusCode !== 200) { res.resume(); return resolve(null) }
      const parts = []; res.on('data', (c) => parts.push(c)); res.on('end', () => resolve(Buffer.concat(parts))); res.on('error', () => resolve(null))
    }).on('error', () => resolve(null)).setTimeout(60000, function () { this.destroy(); resolve(null) })
    go(url, 0)
  })
}
let uiChecking = null
function checkUi() {
  if (!uiChecking) uiChecking = checkUiOnce().finally(() => { uiChecking = null })
  return uiChecking
}
async function checkUiOnce() {
  if (!app.isPackaged) return
  try {
    const j = await getBuf(UI_BASE + 'ui.json?t=' + Date.now())
    if (!j) { uiError = '버전 정보를 못 받았어요'; return }
    const info = JSON.parse(j.toString('utf8'))
    if (!newer(info.version, uiVersion) || info.shellApi > SHELL_API) { uiError = ''; return }
    const html = await getBuf(UI_BASE + 'ui.html?t=' + Date.now())
    if (!html || html.length < 10000 || !html.includes(info.version)) { uiError = '새 화면 파일을 못 받았어요'; return }
    fs.mkdirSync(uiDir(), { recursive: true })
    const file = `ui-${info.version}.html`
    fs.writeFileSync(path.join(uiDir(), file), html)
    fs.writeFileSync(path.join(uiDir(), 'current.json'), JSON.stringify({ version: info.version, shellApi: info.shellApi, file }))
    // 예전 화면 파일 정리
    for (const f of fs.readdirSync(uiDir())) if (f.startsWith('ui-') && f !== file) try { fs.unlinkSync(path.join(uiDir(), f)) } catch {}
    uiVersion = info.version
    uiError = ''
    uiPending = true
    applyUi()
  } catch (e) { uiError = String(e?.message || e) }
}
// 쓰는 중이면 기다렸다가(창 숨김·포커스 없음·1분 무입력) 화면을 새로 불러온다. 로그인은 유지된다.
function applyUi() {
  if (!uiPending || !win) return
  const busy = win.isVisible() && win.isFocused() && powerMonitor.getSystemIdleTime() < 60
  if (busy) return
  uiPending = false
  win.loadFile(uiFile())
  for (const [rid, p] of pops) if (!p.isDestroyed()) p.loadFile(uiFile(), { hash: 'pop=' + rid })
}
ipcMain.handle('app:ui-version', () => uiVersion)

// ---------- 자동 업데이트 ----------
// GitHub Releases에 새 버전이 올라오면 백그라운드로 받아두고,
// 다 받으면 화면에 "재시작해서 업데이트" 안내를 띄운다. 그냥 두어도 다음 종료 때 설치된다.
autoUpdater.autoDownload = false // 프로그램이 바뀐 릴리스(shellBuild 증가)일 때만 받는다
autoUpdater.autoInstallOnAppQuit = true

function sendUpdate(state, extra = {}) {
  win?.webContents.send('update', { state, ...extra })
}

autoUpdater.on('checking-for-update', () => sendUpdate('checking'))
async function shellChanged() {
  try {
    const { net } = require('electron')
    const r = await net.fetch(UI_BASE + 'ui.json', { cache: 'no-store' })
    if (!r.ok) return false
    const info = await r.json()
    return (info.shellBuild || 0) > SHELL_BUILD
  } catch { return false }
}
let downloading = false
autoUpdater.on('update-available', async (i) => {
  if (downloading || !(await shellChanged())) return sendUpdate('latest')
  downloading = true
  sendUpdate('downloading', { version: i.version })
  autoUpdater.downloadUpdate().catch(() => {}).finally(() => { downloading = false })
})
autoUpdater.on('update-not-available', () => sendUpdate('latest'))
autoUpdater.on('download-progress', (p) => sendUpdate('downloading', { percent: Math.round(p.percent) }))
let pendingUpdate = false
autoUpdater.on('update-downloaded', (i) => {
  pendingUpdate = true
  sendUpdate('ready', { version: i.version })
  if (installNow) { quitting = true; autoUpdater.quitAndInstall(true, true); return }
  tryInstallQuietly()
})

// 새 버전을 다 받았으면, 직원이 안 쓰고 있을 때(창이 숨겨져 있거나 2분 이상 입력 없음) 알아서 설치하고 다시 켠다
function tryInstallQuietly() {
  if (!pendingUpdate) return
  const away = !win || !win.isVisible() || win.isMinimized() || !win.isFocused() || powerMonitor.getSystemIdleTime() >= 60
  if (!away) return
  quitting = true
  const visible = win && win.isVisible() && !win.isMinimized()
  if (!visible) { try { fs.writeFileSync(hiddenFlag(), '1') } catch {} }
  autoUpdater.quitAndInstall(true, true) // 조용히 설치하고 자동으로 다시 실행
}
setInterval(() => { tryInstallQuietly(); applyUi() }, 30 * 1000)
autoUpdater.on('error', (err) => sendUpdate('error', { message: String(err?.message || err) }))

function checkUpdates(manual = false) {
  if (!app.isPackaged) {
    if (manual) sendUpdate('latest')
    return
  }
  autoUpdater.checkForUpdates().catch(() => {})
}

ipcMain.handle('update:check', () => checkUpdates(true))
ipcMain.handle('update:install', () => {
  quitting = true
  autoUpdater.quitAndInstall(true, true)
})
// 맨 위 [업데이트] 버튼: 지금 바로 최신으로 (화면만 바뀐 건 즉시 새로고침, 프로그램이 바뀐 건 받아서 바로 설치·재실행)
let installNow = false
ipcMain.handle('update:now', async () => {
  if (!app.isPackaged) return { state: 'latest' }
  if (pendingUpdate) { quitting = true; autoUpdater.quitAndInstall(true, true); return { state: 'installing' } }
  if (await shellChanged()) { installNow = true; autoUpdater.checkForUpdates().catch(() => {}); return { state: 'downloading' } }
  await checkUi()
  if (uiPending && win) { uiPending = false; win.loadFile(uiFile()); for (const [rid, p] of pops) if (!p.isDestroyed()) p.loadFile(uiFile(), { hash: 'pop=' + rid }); return { state: 'reloading' } }
  if (uiError) return { state: 'error', message: uiError }
  return { state: 'latest', version: uiVersion }
})
ipcMain.handle('app:version', () => app.getVersion())

// ---------- 창: 맨 위 고정, 투명도(플로팅) ----------
const winOpts = new WeakMap() // 창마다 { opacity, dim, pin }
function applyOpacity(w) {
  if (!w || w.isDestroyed()) return
  const o0 = winOpts.get(w) || {}
  const o = Math.min(1, Math.max(0.3, Number(o0.opacity) || 1))
  w.setOpacity(o0.dim ? (w.isFocused() ? 1 : o) : o)
}
ipcMain.handle('win:set', (e, o = {}) => {
  const w = BrowserWindow.fromWebContents(e.sender)
  if (!w) return
  const cur = { ...(winOpts.get(w) || {}), ...o }
  winOpts.set(w, cur)
  w.setAlwaysOnTop(!!cur.pin, 'floating')
  applyOpacity(w)
  return cur
})
ipcMain.handle('win:overlay', (e, { color, symbol } = {}) => {
  try { BrowserWindow.fromWebContents(e.sender)?.setTitleBarOverlay({ color, symbolColor: symbol, height: 34 }) } catch {}
})

// ---------- 채팅방 따로 띄우기 (카카오톡처럼 방마다 작은 창) ----------
const pops = new Map() // roomId -> BrowserWindow
const boundsFile = () => path.join(app.getPath('userData'), 'popout-bounds.json')
const readBounds = () => { try { return JSON.parse(fs.readFileSync(boundsFile(), 'utf8')) } catch { return {} } }
// quiet: 새 메시지가 와서 저절로 띄우는 창. 화면을 가리지 않게 화면 밖에 두고 작업표시줄에서만 분홍색으로 깜빡인다
// (카카오톡처럼 큐엠 아이콘에 마우스를 올리면 방마다 미리보기가 보임). 직원이 그 미리보기를 누르면 원래 자리로 온다
const OFF = -20000
function openPopout(roomId, quiet = false) {
  if (!roomId) return
  const had = pops.get(roomId)
  if (had && !had.isDestroyed()) {
    if (quiet) { if (!had.isFocused()) had.flashFrame(true); return }
    if (had.isMinimized()) had.restore(); had.show(); had.focus(); return
  }
  const b = readBounds()[roomId] || {}
  const p = new BrowserWindow({
    width: b.width || 420, height: b.height || 640, x: quiet ? OFF : b.x, y: quiet ? OFF : b.y, minWidth: 340, minHeight: 400,
    title: '큐엠톡', icon: icon(), autoHideMenuBar: true, show: false, backgroundColor: '#2f3136',
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#26282c', symbolColor: '#d4d5d8', height: 34 },
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false }
  })
  if (process.platform === 'win32') { try { p.setAppDetails({ appId: 'com.company.uptalk', appIconPath: iconFile(), appIconIndex: 0 }) } catch {} }
  if (quiet) {
    p.qmQuiet = true
    p.once('ready-to-show', () => { p.showInactive(); p.flashFrame(true) })
    // 미리보기를 눌러 이 창으로 오면 화면 안 원래 자리로 옮긴다
    p.on('focus', () => {
      p.flashFrame(false)
      if (!p.qmQuiet) return
      p.qmQuiet = false
      const nb = readBounds()[roomId]
      const wa = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
      const w = nb?.width || 420, h = nb?.height || 640
      const onScreenB = nb && screen.getAllDisplays().some((d) => nb.x >= d.workArea.x - 50 && nb.x < d.workArea.x + d.workArea.width - 50 && nb.y >= d.workArea.y - 10 && nb.y < d.workArea.y + d.workArea.height - 50)
      p.setBounds(onScreenB ? nb : { width: w, height: h, x: Math.round(wa.x + (wa.width - w) / 2), y: Math.round(wa.y + (wa.height - h) / 2) })
    })
  } else {
    p.once('ready-to-show', () => p.show())
    p.on('focus', () => p.flashFrame(false))
  }
  p.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' } })
  const save = () => { if (p.qmQuiet) return; try { const all = readBounds(); all[roomId] = p.getNormalBounds(); fs.writeFileSync(boundsFile(), JSON.stringify(all)) } catch {} }
  p.on('resized', save); p.on('moved', save)
  p.on('focus', () => applyOpacity(p)); p.on('blur', () => applyOpacity(p))
  p.on('closed', () => pops.delete(roomId))
  pops.set(roomId, p)
  if (DEV_URL) p.loadURL(DEV_URL + '#pop=' + roomId)
  else p.loadFile(uiFile(), { hash: 'pop=' + roomId })
}
// ---------- 작업표시줄 큐엠 아이콘 오른쪽 클릭 목록(점프 목록): 최근 채팅방 ----------
// 카카오톡처럼 아이콘에서 바로 방을 고르면 그 방이 작은 창으로 따로 뜬다 → 그 창은 아이콘에 마우스를 올리면 미리보기로 보인다
let jumpKey = '', jumpTimer = null
function applyJumpList(list) {
  if (process.platform !== 'win32' || !app.isPackaged) return
  let removed = []
  try { removed = (app.getJumpListSettings().removedItems || []).map((x) => x.args) } catch {}
  const items = (Array.isArray(list) ? list : [])
    .filter((r) => r && r.id)
    .map((r) => {
      const n = Math.max(0, Number(r.unread) || 0)
      const name = String(r.title || '채팅방').replace(/[\r\n]+/g, ' ').slice(0, 60)
      return {
        type: 'task', program: process.execPath, args: 'qmtalk://chat/' + encodeURIComponent(String(r.id)),
        title: n > 0 ? `${name}  (${n > 99 ? '99+' : n})` : name,
        description: n > 0 ? `안 읽은 메시지 ${n}개 · 눌러서 열기` : '눌러서 채팅방 열기',
        iconPath: iconFile(), iconIndex: 0
      }
    })
    .filter((it) => !removed.includes(it.args)) // 직원이 목록에서 직접 뺀 방은 다시 넣으면 Windows 가 거부한다
    .slice(0, 12)
  const key = JSON.stringify(items.map((i) => [i.args, i.title]))
  if (key === jumpKey) return
  jumpKey = key
  try {
    app.setJumpList(items.length ? [{ type: 'custom', name: '채팅', items }] : null)
  } catch {}
}
// 새 메시지가 온 방은 작은 창을 저절로 띄워 작업표시줄에서 분홍색으로 깜빡이게 한다 (설정에서 끌 수 있음)
const autoFile = () => path.join(app.getPath('userData'), 'taskbar-chats.json')
let autoChats = true
try { autoChats = JSON.parse(fs.readFileSync(autoFile(), 'utf8')).on !== false } catch {}
function setAutoChats(v) {
  autoChats = !!v
  try { fs.writeFileSync(autoFile(), JSON.stringify({ on: autoChats })) } catch {}
  if (!autoChats) for (const p of pops.values()) if (!p.isDestroyed() && p.qmQuiet) p.close()
  if (tray) createTrayMenu()
  return autoChats
}
ipcMain.handle('autochats:get', () => autoChats)
ipcMain.handle('autochats:set', (_e, v) => setAutoChats(v))
let lastUnread = null // 처음 받은 목록(켜기 전에 쌓인 안 읽음)으로는 창을 띄우지 않는다
function syncAutoChats(list) {
  const now = {}
  for (const r of Array.isArray(list) ? list : []) if (r && r.id) now[r.id] = Math.max(0, Number(r.unread) || 0)
  const prev = lastUnread
  lastUnread = now
  if (!prev) return
  for (const [id, p] of pops) {
    // 메인 창 등 다른 곳에서 읽었으면, 아직 한 번도 안 본 자동 창은 닫는다
    if (!p.isDestroyed() && p.qmQuiet && !now[id]) p.close()
  }
  if (!autoChats) return
  for (const [id, n] of Object.entries(now)) {
    if (n <= (prev[id] || 0)) continue
    // 지금 그 방을 메인 창에서 보고 있으면 띄우지 않는다
    if (win && win.isFocused()) continue
    const quietOpen = [...pops.values()].filter((p) => !p.isDestroyed() && p.qmQuiet).length
    if (!pops.get(id) && quietOpen >= 8) continue // 너무 많이 뜨지 않게
    openPopout(id, true)
  }
}
ipcMain.handle('jumplist', (_e, list) => {
  syncAutoChats(list)
  clearTimeout(jumpTimer)
  jumpTimer = setTimeout(() => applyJumpList(list), 1500) // 메시지가 몰려 올 때 너무 자주 바꾸지 않게
})
// ---------- 공지 확인 창: "읽음"을 누를 때까지 화면 맨 위에 떠 있는다 ----------
const noticeWins = new Map() // messageId -> BrowserWindow
function layoutNotices() {
  const wa = screen.getPrimaryDisplay().workArea
  let i = 0
  for (const w of noticeWins.values()) if (!w.isDestroyed()) { w.setPosition(wa.x + wa.width - 412, wa.y + 16 + i * 236); i++ }
}
function showNotice({ id, roomId, title, body, author, at, important }) {
  id = String(id)
  if (noticeWins.has(id) || noticeWins.size >= 3) return
  const w = new BrowserWindow({
    width: 396, height: 220, frame: false, resizable: false, alwaysOnTop: true, skipTaskbar: false, show: false,
    minimizable: false, maximizable: false, backgroundColor: '#26282c', title: '큐엠톡 공지', icon: icon(),
    webPreferences: { sandbox: true, contextIsolation: true, javascript: true }
  })
  w.setAlwaysOnTop(true, 'screen-saver')
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    *{box-sizing:border-box;margin:0}
    body{font:13.5px/1.5 Pretendard,"Malgun Gothic",sans-serif;background:#26282c;color:#dcdde0;height:100vh;display:flex;flex-direction:column;
      border:1px solid #43464d;border-top:4px solid ${important ? '#e5534b' : '#e8b100'};-webkit-app-region:drag;animation:in .3s ease-out}
    @keyframes in{from{transform:translateY(-14px);opacity:0}}
    .h{display:flex;align-items:center;gap:8px;padding:12px 16px 4px;font-size:12px;color:#9a9ca3}
    .tag{font-weight:700;color:${important ? '#fff' : '#1e1e1e'};background:${important ? '#e5534b' : '#e8b100'};padding:0 6px}
    .t{padding:2px 16px;font-size:16px;font-weight:700;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .b{padding:4px 16px;flex:1;overflow:hidden;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;white-space:pre-wrap;color:#c8c9cc}
    .f{display:flex;gap:8px;padding:10px 16px 14px;-webkit-app-region:no-drag}
    button{font:inherit;border:0;padding:7px 14px;cursor:pointer}
    .ok{background:#e8b100;color:#1e1e1e;font-weight:700;flex:1}
    .op{background:#36393f;color:#dcdde0}
  </style></head><body>
    <div class="h"><span class="tag">${important ? '중요 공지' : '공지'}</span><span>${esc(author)} · ${esc(at)}</span></div>
    <div class="t">${esc(title)}</div>
    <div class="b">${esc(body)}</div>
    <div class="f"><button class="op" onclick="location.href='qmtalk://open'">내용 보기</button><button class="ok" onclick="location.href='qmtalk://ack'">읽음</button></div>
  </body></html>`
  w.webContents.on('will-navigate', (e, url) => {
    e.preventDefault()
    if (url.startsWith('qmtalk://ack')) { win?.webContents.send('notice-ack', id); w.close() }
    else if (url.startsWith('qmtalk://open')) openRoom(roomId)
  })
  w.on('closed', () => { noticeWins.delete(id); layoutNotices() })
  noticeWins.set(id, w)
  layoutNotices()
  w.once('ready-to-show', () => { w.showInactive(); w.flashFrame(true) })
  w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
}
ipcMain.handle('notice:show', (_e, n) => showNotice(n || {}))
// id 는 "메시지id|회차" 또는 메시지id (그 공지의 모든 회차 창을 닫는다)
ipcMain.handle('notice:close', (_e, id) => {
  id = String(id)
  for (const [k, w] of noticeWins) if ((k === id || k.startsWith(id + '|')) && !w.isDestroyed()) w.close()
})

// ---------- 사진 보기 창: 카톡 PC 처럼 따로 뜨는 창. 창의 X 는 사진 창만 닫는다 ----------
let photoWin = null
function openPhotos({ items, index } = {}) {
  const list = (Array.isArray(items) ? items : []).filter((x) => x && /^https:\/\//.test(String(x.url || ''))).slice(0, 500)
    .map((x) => ({ url: String(x.url), thumb: /^https:\/\//.test(String(x.thumb || '')) ? String(x.thumb) : '', name: String(x.name || '사진').slice(0, 200), who: String(x.who || '').slice(0, 60), at: String(x.at || '').slice(0, 40) }))
  if (!list.length) return
  const start = Math.min(Math.max(0, Number(index) || 0), list.length - 1)
  if (photoWin && !photoWin.isDestroyed()) photoWin.close()
  const wa = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
  const w = new BrowserWindow({
    width: Math.min(1100, wa.width - 80), height: Math.min(820, wa.height - 60), minWidth: 420, minHeight: 320,
    title: '사진 보기 - 큐엠톡', icon: icon(), autoHideMenuBar: true, backgroundColor: '#111214', show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
  })
  photoWin = w
  const data = JSON.stringify(list).replace(/</g, '\\u003c')
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
  <title>사진 보기 - 큐엠톡</title><style>
  *{box-sizing:border-box;margin:0}
  html,body{height:100%;background:#111214;color:#e6e6e8;font:13px/1.5 Pretendard,"Malgun Gothic",sans-serif;overflow:hidden;user-select:none}
  #st{position:absolute;inset:0 0 56px 0;overflow:hidden;cursor:grab}
  #st.drag{cursor:grabbing}
  #im{position:absolute;inset:0;margin:auto;max-width:100%;max-height:100%;transform-origin:center center;transition:transform .08s ease-out;will-change:transform}
  .nav{position:absolute;top:50%;transform:translateY(-50%);width:44px;height:64px;border:0;border-radius:10px;background:#0008;color:#fff;font-size:26px;cursor:pointer;opacity:.0;transition:opacity .15s}
  body:hover .nav{opacity:.85}.nav:hover{background:#000c}.nav[hidden]{display:none}
  #pv{left:12px}#nx{right:12px}
  .bar{position:absolute;left:0;right:0;bottom:0;height:56px;display:flex;align-items:center;gap:8px;padding:0 14px;background:#17181a;border-top:1px solid #26282b}
  .nm{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.nm small{color:#8b8e95;margin-left:8px}
  .ct{color:#8b8e95;min-width:54px;text-align:center}
  button.b{font:inherit;border:1px solid #2f3136;background:#1e1f22;color:#e6e6e8;padding:6px 12px;border-radius:8px;cursor:pointer}
  button.b:hover{background:#2a2c30}button.p{background:#ffc000;border-color:#ffc000;color:#141414;font-weight:700}button.p:hover{background:#ffcc33}
  .zm{color:#8b8e95;width:46px;text-align:right}
  #ld{position:absolute;top:12px;left:50%;transform:translateX(-50%);background:#000b;color:#fff;font-size:12px;padding:4px 12px;border-radius:999px;pointer-events:none}#ld[hidden]{display:none}
  </style></head><body>
  <div id="st"><img id="im" alt="" draggable="false"><div id="ld" hidden>원본 불러오는 중…</div></div>
  <button class="nav" id="pv" title="이전 (←)">‹</button><button class="nav" id="nx" title="다음 (→)">›</button>
  <div class="bar"><div class="nm" id="nm"></div><span class="ct" id="ct"></span>
    <button class="b" id="zo" title="축소 (-)">−</button><span class="zm" id="zl">100%</span><button class="b" id="zi" title="확대 (+)">+</button>
    <button class="b" id="fit" title="창에 맞추기 (0)">맞춤</button><button class="b p" id="sv" title="저장 (Ctrl+S)">저장</button></div>
  <script>
  const L=${data};let i=${start},z=1,x=0,y=0;const im=document.getElementById('im'),st=document.getElementById('st');
  const ap=()=>{im.style.transform='translate('+x+'px,'+y+'px) scale('+z+')';document.getElementById('zl').textContent=Math.round(z*100)+'%'};
  const reset=()=>{z=1;x=0;y=0;ap()};
  let tk=0;const ld=document.getElementById('ld');
  // 미리보기(저용량)를 바로 보여주고, 원본을 다 받으면 바꿔 끼운다
  const load=(it)=>{const k=++tk;if(!it.thumb||it.thumb===it.url){ld.hidden=true;im.onerror=null;im.src=it.url;return}
    ld.hidden=false;im.onerror=()=>{if(k===tk){im.onerror=null;im.src=it.url}};im.src=it.thumb;
    const o=new Image();o.onload=o.onerror=()=>{if(k===tk){im.onerror=null;im.src=it.url;ld.hidden=true}};o.src=it.url};
  const show=()=>{const it=L[i];load(it);const n=document.getElementById('nm');n.textContent=it.name;if(it.who||it.at){const s=document.createElement('small');s.textContent=[it.who,it.at].filter(Boolean).join(' · ');n.appendChild(s)}
    document.getElementById('ct').textContent=(i+1)+' / '+L.length;document.getElementById('pv').hidden=i<=0;document.getElementById('nx').hidden=i>=L.length-1;document.title=it.name+' - 사진 보기';reset()};
  const go=(d)=>{const n=i+d;if(n>=0&&n<L.length){i=n;show()}};
  const zoom=(f)=>{z=Math.min(8,Math.max(.2,z*f));if(z<=1){x=0;y=0}ap()};
  document.getElementById('pv').onclick=()=>go(-1);document.getElementById('nx').onclick=()=>go(1);
  document.getElementById('zi').onclick=()=>zoom(1.25);document.getElementById('zo').onclick=()=>zoom(.8);document.getElementById('fit').onclick=reset;
  const save=()=>window.open('qmsave:'+i);document.getElementById('sv').onclick=save;
  st.addEventListener('wheel',(e)=>{e.preventDefault();zoom(e.deltaY<0?1.15:.87)},{passive:false});
  st.addEventListener('dblclick',()=>{z>1?reset():(z=2,ap())});
  let dr=null;st.addEventListener('mousedown',(e)=>{dr={sx:e.clientX-x,sy:e.clientY-y};st.classList.add('drag')});
  addEventListener('mousemove',(e)=>{if(dr){x=e.clientX-dr.sx;y=e.clientY-dr.sy;ap()}});addEventListener('mouseup',()=>{dr=null;st.classList.remove('drag')});
  addEventListener('keydown',(e)=>{if(e.key==='ArrowLeft')go(-1);else if(e.key==='ArrowRight')go(1);else if(e.key==='Escape')window.close();
    else if(e.key==='+'||e.key==='=')zoom(1.25);else if(e.key==='-')zoom(.8);else if(e.key==='0')reset();else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();save()}});
  show();
  </script></body></html>`
  w.webContents.setWindowOpenHandler(({ url }) => {
    const m = /^qmsave:(\d+)$/.exec(url)
    const it = m && list[Number(m[1])]
    if (it) w.webContents.downloadURL(it.url + (it.url.includes('?') ? '&' : '?') + 'download=' + encodeURIComponent(it.name)) // 저장할 곳을 묻는 창이 뜬다
    return { action: 'deny' }
  })
  w.webContents.on('will-navigate', (e) => e.preventDefault())
  w.once('ready-to-show', () => { w.show(); w.focus() })
  w.on('closed', () => { if (photoWin === w) photoWin = null })
  w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
}
ipcMain.handle('photo:open', (_e, o) => openPhotos(o || {}))

// 현장 사진 받기: 회사 저장소(Supabase)의 파일을 이 PC의 폴더에 바로 저장한다 (같은 이름이 있으면 _1, _2 …)
const FILE_HOST = 'https://tscojyhbyrzmnyvbpmyi.supabase.co/'
// ---------- 계측 점검 (계측 점검 PC) ----------
// 회사 계측 사이트를 이 PC 큐엠톡 안의 숨은 창에서 열어 조회만 한다 (GET, 버튼 클릭 없음).
// 화면은 desktop.measCheck 가 있을 때만 이 기능을 쓰므로 SHELL_API 는 그대로 둔다.
// 로그인은 [계측 사이트 로그인]으로 창을 띄워 직원이 직접 한다. 로그인 정보는 이 PC의 'persist:qms' 저장소에만 남는다.
const MEAS = 'https://qms.synology.me'
const { measCheck } = require('./meascheck.cjs')
let measWin = null
let measRun = null
function measWindow() {
  if (measWin && !measWin.isDestroyed()) return measWin
  measWin = new BrowserWindow({
    show: false, width: 1100, height: 820, title: '계측 사이트 로그인 (큐엠톡)', icon: icon(), autoHideMenuBar: true,
    webPreferences: { partition: 'persist:qms', contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false }
  })
  measWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  measWin.on('close', (e) => { if (!quitting) { e.preventDefault(); measWin.hide() } })
  return measWin
}
const measReady = (w) => { try { const u = new URL(w.webContents.getURL()); return u.origin === MEAS && u.pathname.startsWith('/site-list') } catch { return false } }
ipcMain.handle('meas:login', async () => {
  const w = measWindow()
  await w.loadURL(MEAS + '/site-list').catch(() => {})
  w.show(); w.focus()
  return { ok: measReady(w) }
})
ipcMain.handle('meas:status', async () => {
  const w = measWindow()
  await w.loadURL(MEAS + '/site-list').catch(() => {})
  return { ok: measReady(w) }
})
async function runMeas(sender) {
  const w = measWindow()
  try { await w.loadURL(MEAS + '/site-list') } catch (err) { return { ok: false, error: '계측 사이트를 열지 못했어요 (' + String(err?.message || err).slice(0, 100) + ')' } }
  if (!measReady(w)) return { ok: false, login: true, error: '계측 점검 PC가 계측 사이트에 로그인돼 있지 않아요' }
  const tick = setInterval(async () => {
    try { const p = await w.webContents.executeJavaScript('window.__qmMeas || null'); if (p && !sender.isDestroyed()) sender.send('meas-progress', p) } catch {}
  }, 2000)
  try {
    const result = await w.webContents.executeJavaScript(`(${measCheck.toString()})()`, true)
    return { ok: true, result }
  } catch (err) {
    return { ok: false, error: String(err?.message || err).slice(0, 300) }
  } finally { clearInterval(tick) }
}
ipcMain.handle('meas:check', (e) => {
  if (!measRun) measRun = runMeas(e.sender).finally(() => { measRun = null })
  return measRun
})

ipcMain.handle('file:save', async (_e, o) => {
  try {
    const { dir, name, url } = o || {}
    if (!dir || !path.isAbsolute(String(dir))) return { ok: false, error: '저장할 폴더가 올바르지 않아요' }
    if (!String(url || '').startsWith(FILE_HOST)) return { ok: false, error: '회사 저장소 파일만 받을 수 있어요' }
    const safe = String(name || 'photo').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^\.+/, '').slice(0, 180) || 'photo'
    fs.mkdirSync(dir, { recursive: true })
    const ext = path.extname(safe), base = safe.slice(0, safe.length - ext.length)
    let target = path.join(dir, safe)
    for (let i = 1; fs.existsSync(target); i++) target = path.join(dir, `${base}_${i}${ext}`)
    const buf = await getBuf(url)
    if (!buf || !buf.length) return { ok: false, error: '파일을 받지 못했어요' }
    fs.writeFileSync(target, buf, { flag: 'wx' })
    return { ok: true, path: target }
  } catch (err) { return { ok: false, error: String(err?.message || err) } }
})
// 카톡으로 보내기: 채팅 파일을 받아 클립보드에 파일로 넣고 PC 카톡을 연다 (clipfiles.cjs). 화면은 desktop.copyFiles 가 있을 때만 쓴다
const { copyFiles, kakaoExe } = require('./clipfiles.cjs')
async function openKakao() {
  const exe = kakaoExe()
  return !!exe && !(await shell.openPath(exe))
}
ipcMain.handle('kakao:open', async () => ({ kakao: await openKakao() }))
ipcMain.handle('kakao:files', async (_e, o) => {
  try {
    const files = (Array.isArray(o?.files) ? o.files : []).slice(0, 50)
    if (!files.length || files.some((f) => !String(f?.url || '').startsWith(FILE_HOST))) return { ok: false, error: '회사 저장소 파일만 보낼 수 있어요' }
    await copyFiles({ root: path.join(app.getPath('temp'), 'qmtalk-kakao'), files, getBuf })
    return { ok: true, kakao: await openKakao() }
  } catch (err) { return { ok: false, error: String(err?.message || err) } }
})
ipcMain.handle('folder:pick', async (_e, defaultPath) => {
  const { dialog } = require('electron')
  const r = await dialog.showOpenDialog(win, { title: '사진을 저장할 폴더 고르기', defaultPath: defaultPath || undefined, properties: ['openDirectory', 'createDirectory'] })
  return r.canceled ? null : r.filePaths[0] || null
})

ipcMain.handle('win:popout', (_e, roomId) => openPopout(String(roomId || '')))
// 알림을 눌렀을 때: 따로 띄운 창이 있으면 그 창을, 없으면 메인 창에서 방을 연다
function openRoom(roomId) {
  const p = roomId && pops.get(roomId)
  if (p && !p.isDestroyed()) { if (p.isMinimized()) p.restore(); p.show(); p.focus(); return }
  showWindow()
  if (roomId) win?.webContents.send('open-room', roomId)
}

// 바탕화면 바로가기 만들기 (Windows)
ipcMain.handle('shortcut:create', () => {
  if (process.platform !== 'win32') return { ok: false, message: 'Windows에서만 쓸 수 있어요.' }
  const link = path.join(app.getPath('desktop'), '큐엠톡.lnk')
  const ok = shell.writeShortcutLink(link, 'create', {
    target: process.execPath,
    icon: iconFile(),
    iconIndex: 0,
    appUserModelId: 'com.company.uptalk',
    description: '큐엠톡'
  })
  return { ok, message: ok ? '바탕화면에 큐엠톡 바로가기를 만들었어요.' : '바로가기를 만들지 못했어요.' }
})

// ---------- 우측 하단 알림 팝업 (카카오톡처럼 살짝 떴다가 사라짐) ----------
const toasts = []
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

function layoutToasts() {
  const wa = screen.getPrimaryDisplay().workArea
  toasts.forEach((t, i) => {
    if (!t.isDestroyed()) t.setPosition(wa.x + wa.width - 352, wa.y + wa.height - 104 * (i + 1) - 4)
  })
}

function showToast({ title, body, roomId, initial, color, ink }) {
  // 보고 있는 창이 맨 앞이면 띄우지 않는다
  if (win && win.isVisible() && win.isFocused()) return
  while (toasts.length >= 3) { const old = toasts.shift(); if (!old.isDestroyed()) old.close() }
  const t = new BrowserWindow({
    width: 340, height: 96, frame: false, resizable: false, movable: false, alwaysOnTop: true,
    skipTaskbar: true, focusable: false, show: false, backgroundColor: '#161616',
    webPreferences: { sandbox: true, contextIsolation: true, javascript: true }
  })
  t.setAlwaysOnTop(true, 'screen-saver')
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    *{box-sizing:border-box;margin:0}
    body{font:13px/1.45 "Malgun Gothic",sans-serif;background:#161616;color:#eee;overflow:hidden;cursor:pointer;
      border-left:4px solid #ffc000;height:100vh;display:flex;gap:12px;padding:12px 14px;
      animation:in .25s ease-out, out .4s ease-in 4.6s forwards}
    @keyframes in{from{transform:translateX(30px);opacity:0}}
    @keyframes out{to{opacity:0}}
    body:hover{background:#202020;animation-play-state:running,paused}
    .av{width:40px;height:40px;flex:none;display:grid;place-items:center;font-weight:700;font-size:16px;background:${esc(color || '#ffc000')};color:${esc(ink || '#141414')}}
    .t{font-weight:700;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .b{color:#bbb;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;margin-top:2px}
    .x{position:absolute;top:6px;right:8px;color:#777;font-size:14px}
    .app{position:absolute;bottom:6px;right:10px;color:#666;font-size:11px}
  </style></head><body onclick="location.href='qmtalk://open/${encodeURIComponent(roomId || '')}'">
    <div class="av">${esc(initial || 'Q')}</div>
    <div style="min-width:0;flex:1"><div class="t">${esc(title)}</div><div class="b">${esc(body)}</div></div>
    <span class="x" onclick="event.stopPropagation();location.href='qmtalk://close'">×</span><span class="app">큐엠톡</span>
  </body></html>`
  t.webContents.on('will-navigate', (e, url) => {
    e.preventDefault()
    if (url.startsWith('qmtalk://open/')) {
      const rid = decodeURIComponent(url.slice('qmtalk://open/'.length))
      openRoom(rid)
    }
    if (!t.isDestroyed()) t.close()
  })
  t.on('closed', () => { const i = toasts.indexOf(t); if (i >= 0) toasts.splice(i, 1); layoutToasts() })
  t.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
  t.once('ready-to-show', () => { toasts.push(t); layoutToasts(); t.showInactive() })
  // 마우스를 올려 두면 닫지 않는다
  const close = () => {
    if (t.isDestroyed()) return
    const p = screen.getCursorScreenPoint(), b = t.getBounds()
    const over = p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height
    if (over) return setTimeout(close, 1500)
    t.close()
  }
  setTimeout(close, 5000)
  if (win && !win.isFocused()) win.flashFrame(true)
}

// Windows 기본 알림(오른쪽 아래 알림 센터 팝업). 창을 닫아 트레이에만 있어도 뜬다.
// 앱 이름·아이콘은 설치 때 만든 시작 메뉴 바로가기(AppUserModelId = com.company.uptalk, 이름 큐엠톡)를 따른다.
// 띄운 알림은 장부(toastbook)에 적어 둔다: 객체를 잡아 둬야 클릭이 동작하고, 다른 기기에서 읽으면 알림 센터에서 지울 수 있다
const { createToastBook, cleanHistory } = require('./toastbook.cjs')
const APP_ID = 'com.company.uptalk'
let book = null
const toastBook = () => (book ||= createToastBook({
  file: path.join(app.getPath('userData'), 'toasts.json'),
  removeByTag: (tags) => cleanHistory(APP_ID, tags),
  clearAll: () => { if (app.isPackaged) cleanHistory(APP_ID) }
}))
// 알림을 띄웠으면 true 를 돌려준다 → 화면 쪽이 큐엠 목소리 알림음을 들려준다 (Windows 기본 소리는 끈다)
function nativeToast({ title, body, roomId, at, key, view }) {
  if (win && win.isVisible() && win.isFocused()) return false
  const pp = roomId && pops.get(roomId)
  if (pp && !pp.isDestroyed() && pp.isFocused()) return false
  if (!Notification.isSupported()) { showToast({ title, body, roomId }); return true }
  const t = String(title || '큐엠톡').slice(0, 80), b = String(body || '').slice(0, 250)
  const x = (v) => String(v).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]))
  const tag = require('crypto').randomUUID()
  const opts = { id: tag, title: t, body: b, icon: icon(), silent: true }
  // Windows: 방 알림에는 [답장] [읽음] 버튼을 붙인다
  if (process.platform === 'win32' && app.isPackaged && roomId) {
    const r = encodeURIComponent(roomId)
    opts.toastXml = `<toast launch="qmtalk://open/${r}" activationType="protocol"><visual><binding template="ToastGeneric"><text>${x(t)}</text><text>${x(b)}</text></binding></visual>` +
      `<actions><action content="답장" activationType="protocol" arguments="qmtalk://reply/${r}"/><action content="읽음" activationType="protocol" arguments="qmtalk://read/${r}"/></actions><audio silent="true"/></toast>`
  }
  const n = new Notification(opts)
  toastBook().add(n, tag, { roomId, at, key, view })
  const done = () => toastBook().forget(tag)
  n.on('click', () => { openRoom(roomId); done() })
  // 시간이 지나 팝업만 사라진 것(timedOut)은 알림 센터에 남아 있으니 장부에 둔다
  n.on('close', (e) => { if (e?.reason === 'userCanceled') done() })
  n.on('failed', () => { done(); showToast({ title, body, roomId }) })
  n.show()
  if (win && !win.isFocused()) win.flashFrame(true)
  return true
}
ipcMain.handle('notify', (_e, data) => nativeToast(data || {}))
// 다른 기기에서 읽었거나 처리한 알림을 알림 센터에서 지운다 { reads, keys, view }
ipcMain.handle('notify:clear', (_e, o) => toastBook().clear(o || {}))

// ---------- 화면 캡처 (카카오톡처럼): 내 창을 잠깐 숨기고 화면 전체를 찍어서 돌려준다. 자르기는 화면에서 ----------
ipcMain.handle('capture:screen', async (e) => {
  const w = BrowserWindow.fromWebContents(e.sender)
  const wasVisible = w && w.isVisible() && !w.isMinimized()
  try {
    if (wasVisible) { w.hide(); await new Promise((r) => setTimeout(r, 350)) }
    const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    const size = { width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) }
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size })
    const src = sources.find((x) => String(x.display_id) === String(d.id)) || sources[0]
    return src ? src.thumbnail.toDataURL() : null
  } catch { return null } finally {
    if (wasVisible) { w.show(); w.focus() }
  }
})

function badgeIcon() {
  // 작업표시줄 아이콘 위 노란 점
  const s = 16, buf = Buffer.alloc(s * s * 4)
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const d = (x - 7.5) ** 2 + (y - 7.5) ** 2, i = (y * s + x) * 4
    if (d < 49) { buf[i] = 0; buf[i + 1] = 192; buf[i + 2] = 255; buf[i + 3] = 255 } // BGRA: 노랑
  }
  return nativeImage.createFromBitmap(buf, { width: s, height: s })
}

ipcMain.handle('badge', (_e, count) => {
  // 작업표시줄에 안 읽은 수 표시 (Windows는 오버레이 점)
  if (process.platform === 'win32' && win) {
    win.setOverlayIcon(count > 0 ? badgeIcon() : null, count > 0 ? `안 읽은 메시지 ${count}개` : '')
  } else {
    app.setBadgeCount(count)
  }
  tray?.setToolTip(count > 0 ? `큐엠톡 (안 읽음 ${count})` : '큐엠톡')
})

app.whenReady().then(() => {
  // 윈도우 켜면 자동으로 트레이에서 실행
  if (app.isPackaged && process.platform === 'win32') {
    app.setLoginItemSettings({ openAtLogin: true, args: ['--hidden'] })
  }
  // 예전 설치(업무톡, Program Files)의 바로가기를 정리한다. 같은 AppUserModelID 를 가진 깨진 바로가기가 남아 있으면
  // Windows 가 그걸 보고 작업표시줄 아이콘을 빈 종이로 그린다. 지금 실행 중인 exe 를 가리키지 않는 우리 바로가기는 지운다
  if (process.platform === 'win32' && app.isPackaged) {
    const progData = process.env.ProgramData || 'C:\\ProgramData'
    const pub = process.env.PUBLIC || 'C:\\Users\\Public'
    const dirs = [
      path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
      path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', '업무톡'),
      path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', '큐엠톡'),
      app.getPath('desktop'),
      path.join(progData, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
      path.join(pub, 'Desktop')
    ]
    const ours = (l) => /업무톡|큐엠톡|uptalk/i.test(path.basename(l.target || '')) || l.appUserModelId === 'com.company.uptalk'
    for (const dir of dirs) {
      let files = []
      try { files = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.lnk')) } catch { continue }
      for (const f of files) {
        const full = path.join(dir, f)
        try {
          const l = shell.readShortcutLink(full)
          if (ours(l) && path.resolve(l.target || '') !== path.resolve(process.execPath)) {
            fs.unlinkSync(full)
            if (dir === app.getPath('desktop') || dir === path.join(pub, 'Desktop')) global.qmHadDesktop = true
          }
        } catch {}
      }
    }
  }
  // 설치 위치가 바뀌었을 수 있으니(모든 사용자 → 내 계정) 시작 메뉴·바탕화면 바로가기를 지금 exe 로 다시 맞춘다
  if (process.platform === 'win32' && app.isPackaged) {
    const opts = { target: process.execPath, icon: iconFile(), iconIndex: 0, appUserModelId: 'com.company.uptalk', description: '큐엠톡' }
    const start = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', '큐엠톡.lnk')
    const desk = path.join(app.getPath('desktop'), '큐엠톡.lnk')
    for (const l of [start, desk]) {
      try {
        let cur = null
        try { cur = shell.readShortcutLink(l) } catch {}
        if (l === start || cur || (l === desk && global.qmHadDesktop)) {
          if (!cur || cur.target !== process.execPath || cur.appUserModelId !== opts.appUserModelId || cur.icon !== opts.icon) shell.writeShortcutLink(l, cur ? 'replace' : 'create', opts)
        }
      } catch {}
    }
  }
  // 예전 이름(업무톡) 바탕화면 바로가기가 있으면 큐엠톡으로 바꾼다
  if (process.platform === 'win32' && app.isPackaged) {
    try {
      const old = path.join(app.getPath('desktop'), '업무톡.lnk')
      if (fs.existsSync(old)) {
        shell.writeShortcutLink(path.join(app.getPath('desktop'), '큐엠톡.lnk'), 'create',
          { target: process.execPath, icon: iconFile(), iconIndex: 0, appUserModelId: 'com.company.uptalk', description: '큐엠톡' })
        fs.unlinkSync(old)
      }
    } catch {}
  }
  createWindow()
  createTray(); applyNoSleep()
  toastBook().expire()
  setInterval(() => toastBook().expire(), 10 * 60 * 1000)
  // 꺼져 있을 때 작업표시줄 채팅 목록에서 방을 고르면 그 주소를 받아 켜진다
  const link = process.argv.find((a) => String(a).startsWith('qmtalk://'))
  if (link) handleLink(link)
  checkUpdates(); checkUi()
  // 3분마다, 그리고 창을 다시 볼 때마다 새 버전 확인
  setInterval(() => { checkUi(); checkUpdates() }, 3 * 60 * 1000)
  let lastCheck = 0
  win.on('focus', () => { if (Date.now() - lastCheck > 60 * 1000) { lastCheck = Date.now(); checkUi(); checkUpdates() } })
  win.on('hide', () => { applyUi(); tryInstallQuietly() })
  win.on('minimize', () => setTimeout(() => { applyUi(); tryInstallQuietly() }, 3000))
  win.on('focus', () => applyOpacity(win))
  win.on('blur', () => applyOpacity(win))
  win.on('blur', () => setTimeout(() => { applyUi(); tryInstallQuietly() }, 5000))
})

app.on('before-quit', () => { quitting = true })
app.on('window-all-closed', () => { /* 트레이에 남아 있음 */ })
