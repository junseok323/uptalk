// 큐엠톡 데스크톱 앱: 창, 트레이 아이콘, 우측 하단 알림 팝업, 자동 업데이트
const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, nativeImage, shell, powerMonitor, screen } = require('electron')
const path = require('path')
const { autoUpdater } = require('electron-updater')

const DEV_URL = process.env.VITE_DEV_SERVER_URL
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
  app.on('second-instance', () => showWindow())
}

app.setAppUserModelId('com.company.uptalk') // Windows 알림에 앱 이름이 뜨도록

function icon() {
  // electron/ 폴더는 설치본에 들어가므로 아이콘도 여기 둔다 (build/ 는 설치본에 없음 → 트레이 아이콘이 안 보였던 원인)
  return nativeImage.createFromPath(path.join(__dirname, 'icon.png'))
}

function showWindow() {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function createWindow() {
  win = new BrowserWindow({
    show: !startHidden,
    width: 1200,
    height: 800,
    minWidth: 760,
    minHeight: 520,
    title: '큐엠톡',
    icon: icon(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  if (DEV_URL) win.loadURL(DEV_URL)
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))

  // 링크는 기본 브라우저로 연다
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })

  // X 버튼은 트레이로 숨기기 (메신저처럼 계속 알림 받기)
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault()
      win.hide()
    }
  })
}

function createTray() {
  tray = new Tray(icon().resize({ width: 16, height: 16 }))
  tray.setToolTip('큐엠톡')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '큐엠톡 열기', click: showWindow },
    { label: '업데이트 확인', click: () => checkUpdates(true) },
    { type: 'separator' },
    { label: '종료', click: () => { quitting = true; app.quit() } }
  ]))
  tray.on('click', showWindow)
}

// ---------- 자동 업데이트 ----------
// GitHub Releases에 새 버전이 올라오면 백그라운드로 받아두고,
// 다 받으면 화면에 "재시작해서 업데이트" 안내를 띄운다. 그냥 두어도 다음 종료 때 설치된다.
autoUpdater.autoDownload = true
autoUpdater.autoInstallOnAppQuit = true

function sendUpdate(state, extra = {}) {
  win?.webContents.send('update', { state, ...extra })
}

autoUpdater.on('checking-for-update', () => sendUpdate('checking'))
autoUpdater.on('update-available', (i) => sendUpdate('downloading', { version: i.version }))
autoUpdater.on('update-not-available', () => sendUpdate('latest'))
autoUpdater.on('download-progress', (p) => sendUpdate('downloading', { percent: Math.round(p.percent) }))
let pendingUpdate = false
autoUpdater.on('update-downloaded', (i) => {
  pendingUpdate = true
  sendUpdate('ready', { version: i.version })
  tryInstallQuietly()
})

// 새 버전을 다 받았으면, 직원이 안 쓰고 있을 때(창이 숨겨져 있거나 2분 이상 입력 없음) 알아서 설치하고 다시 켠다
function tryInstallQuietly() {
  if (!pendingUpdate) return
  const away = !win || !win.isVisible() || win.isMinimized() || powerMonitor.getSystemIdleTime() >= 120
  if (!away) return
  quitting = true
  const visible = win && win.isVisible() && !win.isMinimized()
  if (!visible) { try { fs.writeFileSync(hiddenFlag(), '1') } catch {} }
  autoUpdater.quitAndInstall(true, true) // 조용히 설치하고 자동으로 다시 실행
}
setInterval(tryInstallQuietly, 60 * 1000)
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
ipcMain.handle('app:version', () => app.getVersion())

// 바탕화면 바로가기 만들기 (Windows)
ipcMain.handle('shortcut:create', () => {
  if (process.platform !== 'win32') return { ok: false, message: 'Windows에서만 쓸 수 있어요.' }
  const link = path.join(app.getPath('desktop'), '큐엠톡.lnk')
  const ok = shell.writeShortcutLink(link, 'create', {
    target: process.execPath,
    icon: process.execPath,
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
      showWindow()
      if (rid) win?.webContents.send('open-room', rid)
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
const live = new Set() // 알림 객체를 잡아 둬야 클릭이 동작한다
function nativeToast({ title, body, roomId }) {
  if (win && win.isVisible() && win.isFocused()) return
  if (!Notification.isSupported()) return showToast({ title, body, roomId })
  const n = new Notification({ title: String(title || '큐엠톡').slice(0, 80), body: String(body || '').slice(0, 250), icon: icon(), silent: false })
  live.add(n)
  const done = () => live.delete(n)
  n.on('click', () => { showWindow(); if (roomId) win?.webContents.send('open-room', roomId); done() })
  n.on('close', done)
  n.on('failed', () => { done(); showToast({ title, body, roomId }) })
  n.show()
  if (win && !win.isFocused()) win.flashFrame(true)
}
ipcMain.handle('notify', (_e, data) => nativeToast(data || {}))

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
  // 예전 이름(업무톡) 바탕화면 바로가기가 있으면 큐엠톡으로 바꾼다
  if (process.platform === 'win32' && app.isPackaged) {
    try {
      const old = path.join(app.getPath('desktop'), '업무톡.lnk')
      if (fs.existsSync(old)) {
        shell.writeShortcutLink(path.join(app.getPath('desktop'), '큐엠톡.lnk'), 'create',
          { target: process.execPath, icon: process.execPath, iconIndex: 0, appUserModelId: 'com.company.uptalk', description: '큐엠톡' })
        fs.unlinkSync(old)
      }
    } catch {}
  }
  createWindow()
  createTray()
  checkUpdates()
  setInterval(checkUpdates, 30 * 60 * 1000) // 30분마다 새 버전 확인
})

app.on('before-quit', () => { quitting = true })
app.on('window-all-closed', () => { /* 트레이에 남아 있음 */ })
