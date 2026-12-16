// 업무톡 데스크톱 앱: 창, 트레이 아이콘, 알림, 자동 업데이트
const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, nativeImage, shell, powerMonitor } = require('electron')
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

// 한 PC에서 업무톡은 하나만 실행
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => showWindow())
}

app.setAppUserModelId('com.company.uptalk') // Windows 알림에 앱 이름이 뜨도록

function icon() {
  return nativeImage.createFromPath(path.join(__dirname, '..', 'build', 'icon.png'))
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
    title: '업무톡',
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
  tray.setToolTip('업무톡')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '업무톡 열기', click: showWindow },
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
  const link = path.join(app.getPath('desktop'), '업무톡.lnk')
  const ok = shell.writeShortcutLink(link, 'create', {
    target: process.execPath,
    icon: process.execPath,
    iconIndex: 0,
    appUserModelId: 'com.company.uptalk',
    description: '업무톡'
  })
  return { ok, message: ok ? '바탕화면에 업무톡 바로가기를 만들었어요.' : '바로가기를 만들지 못했어요.' }
})

// ---------- 알림 ----------
ipcMain.handle('notify', (_e, { title, body }) => {
  if (!Notification.isSupported()) return
  const n = new Notification({ title: String(title).slice(0, 80), body: String(body).slice(0, 200), icon: icon() })
  n.on('click', showWindow)
  n.show()
  if (win && !win.isFocused()) win.flashFrame(true)
})

ipcMain.handle('badge', (_e, count) => {
  // 작업표시줄에 안 읽은 수 표시 (Windows는 오버레이 점)
  if (process.platform === 'win32' && win) {
    win.setOverlayIcon(count > 0 ? icon().resize({ width: 16, height: 16 }) : null, count > 0 ? `안 읽은 메시지 ${count}개` : '')
  } else {
    app.setBadgeCount(count)
  }
  tray?.setToolTip(count > 0 ? `업무톡 (안 읽음 ${count})` : '업무톡')
})

app.whenReady().then(() => {
  // 윈도우 켜면 자동으로 트레이에서 실행
  if (app.isPackaged && process.platform === 'win32') {
    app.setLoginItemSettings({ openAtLogin: true, args: ['--hidden'] })
  }
  createWindow()
  createTray()
  checkUpdates()
  setInterval(checkUpdates, 30 * 60 * 1000) // 30분마다 새 버전 확인
})

app.on('before-quit', () => { quitting = true })
app.on('window-all-closed', () => { /* 트레이에 남아 있음 */ })
