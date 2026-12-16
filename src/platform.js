// 실행 환경별 기능 모음: Windows 앱(Electron), 안드로이드 앱(Capacitor), 그냥 브라우저
import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import { App as CapApp } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { desktop } from './util.js'

export const isAndroid = Capacitor.getPlatform() === 'android'
export const REPO = 'junseok323/uptalk'
// 안드로이드 앱은 고정 프리릴리스 'android' 에 올린다 (PC 자동 업데이트의 '최신 릴리스'와 섞이지 않게)
export const APK_URL = `https://github.com/${REPO}/releases/download/android/uptalk.apk`

let notifId = 1
let notifReady = null
// 안드로이드 13 이상은 알림 권한을 한 번 물어본다
export function askNotifyPermission() {
  if (!isAndroid) return Promise.resolve(false)
  notifReady ||= LocalNotifications.checkPermissions()
    .then((p) => (p.display === 'granted' ? p : LocalNotifications.requestPermissions()))
    .then((p) => p.display === 'granted')
    .then(async (ok) => {
      if (ok) {
        await LocalNotifications.createChannel({
          id: 'chat', name: '채팅·업무 알림', importance: 5, visibility: 1, vibration: true, lights: true, lightColor: '#FFC000'
        }).catch(() => {})
      }
      return ok
    })
    .catch(() => false)
  return notifReady
}

// n: { title, body, roomId?, view?, initial?, color?, ink? } (PC 알림 팝업과 같은 형식)
export async function notify(n) {
  if (desktop) return desktop.notify(n)
  if (!isAndroid) return
  if (!(await askNotifyPermission())) return
  notifId = (notifId % 100000) + 1
  const extra = { roomId: n.roomId || null, view: n.view || null }
  await LocalNotifications.schedule({
    notifications: [{ id: notifId, title: String(n.title || '큐엠톡').slice(0, 80), body: String(n.body || '').slice(0, 200), channelId: 'chat', extra, group: 'uptalk' }]
  }).catch(() => {})
}

export function onNotifyTap(cb) {
  if (!isAndroid) return () => {}
  const h = LocalNotifications.addListener('localNotificationActionPerformed', (a) => cb(a.notification?.extra || {}))
  return () => { h.then((x) => x.remove()) }
}

export async function appVersion() {
  if (desktop) return desktop.version()
  if (isAndroid) return (await CapApp.getInfo()).version
  return __APP_VERSION__
}

// 'android' 릴리스에 올라간 앱 버전 (예: '0.6.7'). 제목이 "큐엠톡 안드로이드 v0.6.7". 실패하면 null
export async function latestVersion() {
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases/tags/android`, { headers: { Accept: 'application/vnd.github+json' } })
    if (!r.ok) return null
    const j = await r.json()
    if (!j.assets?.some((a) => a.name === 'uptalk.apk')) return null
    return (j.name || '').match(/(\d+\.\d+\.\d+)/)?.[1] || null
  } catch { return null }
}

export const newer = (a, b) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0)
  return false
}

export const openUrl = (url) => (isAndroid ? Browser.open({ url }) : window.open(url, '_blank'))

export { CapApp }

// 앱이 화면에 떠 있는지 (안드로이드는 백그라운드로 가도 hasFocus 가 true 로 남는 경우가 있다)
let active = true
if (isAndroid) CapApp.addListener('appStateChange', (s) => { active = s.isActive })
export const onScreen = () => (isAndroid ? active && document.visibilityState === 'visible' : document.hasFocus())
