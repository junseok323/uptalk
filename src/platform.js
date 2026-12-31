// 실행 환경별 기능 모음: Windows 앱(Electron), 안드로이드 앱(Capacitor), 그냥 브라우저
import { Capacitor, registerPlugin } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import { App as CapApp } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { desktop } from './util.js'
import { openableAll } from './fileurl.js'
import qmSound from './qm_baby.ogg?inline'

export const isAndroid = Capacitor.getPlatform() === 'android'
// 아이폰 정식 앱 (Capacitor, ios/ 폴더)
export const isIOSApp = Capacitor.getPlatform() === 'ios'
// 휴대폰 앱 (안드로이드 또는 아이폰)
export const isNative = isAndroid || isIOSApp
// 아이폰·아이패드 (아이패드 사파리는 맥처럼 보이므로 터치 여부로 가린다)
export const isIOS = !isAndroid && typeof navigator !== 'undefined' &&
  (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
// 홈 화면에 추가해서 앱처럼 연 웹앱
export const isStandalone = typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true)
// 설치 프로그램 없이 브라우저에서 연 큐엠톡 (아이폰 웹앱 포함)
export const isWebApp = !isAndroid && !desktop && typeof location !== 'undefined' && location.protocol === 'https:'

// 웹앱: 서비스 워커(오프라인 화면, 알림)
export const swReady = isWebApp && 'serviceWorker' in navigator
  ? navigator.serviceWorker.register('./sw.js').then(() => navigator.serviceWorker.ready).catch(() => null)
  : Promise.resolve(null)
// 웹 알림 권한: 'granted' | 'denied' | 'default' | null(지원 안 함. 아이폰은 홈 화면에 추가한 앱에서만 된다)
export const webNotifyState = () => (isWebApp && typeof Notification !== 'undefined' ? Notification.permission : null)
export const askWebNotify = () => (webNotifyState() ? Notification.requestPermission().catch(() => 'denied') : Promise.resolve(null))
export const REPO = 'junseok323/uptalk'
// 안드로이드 앱은 고정 프리릴리스 'android' 에 올린다 (PC 자동 업데이트의 '최신 릴리스'와 섞이지 않게)
// 아이폰·브라우저용 웹앱 주소 (GitHub Pages, .github/workflows/web.yml)
export const WEB_URL = 'https://junseok323.github.io/uptalk/'
// 웹앱: 새 화면이 올라왔는지 (version.json 의 build 가 내 것보다 크면 true). 확인 못 하면 null
export async function checkWebUpdate() {
  try {
    const r = await fetch('./version.json', { cache: 'no-store' })
    if (!r.ok) return null
    return (await r.json()).build > __UI_BUILD__
  } catch { return null }
}
// 아이폰 앱 설치 링크 (TestFlight 공개 링크, 직원 그룹). 앱스토어로 옮기면 바꾼다
export const IOS_URL = 'https://testflight.apple.com/join/y5tdyzjc'
export const APK_URL = `https://github.com/${REPO}/releases/download/android/uptalk.apk`

// 카톡처럼 보이는 메시지 알림 (android/.../QmNotifyPlugin.java)
const QmNotify = isAndroid ? registerPlugin('QmNotify') : null
// 아이폰 푸시(APNs)와 앱 아이콘 숫자 (ios/App/App/CapacitorView.swift 의 QmPushPlugin)
const QmPush = isIOSApp ? registerPlugin('QmPush') : null
// 아이폰: 키보드 위 틈으로 비치는 바탕색을 화면 색과 맞춘다. css: 'rgb(26, 26, 26)'
export const setAppBackground = (css) => {
  const [r, g, b] = (String(css).match(/\d+/g) || []).map(Number)
  if (b != null) QmPush?.setBackground({ r, g, b }).catch(() => {})
}
// 그 방을 보면 알림창에 쌓인 그 방 알림을 지운다
export const clearRoomNotify = (roomId) => (QmNotify || QmPush)?.clear({ roomId: String(roomId) }).catch(() => {})
// 아이폰 앱 아이콘의 빨간 숫자 (안드로이드는 쌓인 알림 수로 휴대폰이 알아서 단다)
export const setAppBadge = (count) => QmPush?.setBadge({ count }).catch(() => {})
// PC: 읽은 시각까지 온 방 알림을 Windows 알림 센터에서 지운다. reads = { 방 id: 읽은 시각 } (예전 PC 앱에는 이 기능이 없다)
export const clearReadNotify = (reads) => desktop?.clearNotify?.({ reads })?.catch(() => {})
// PC: 이미 처리한 업무의 알림을 지운다 (notify 의 key 로 찾는다)
export const clearKeyNotify = (keys) => { if (keys.length) desktop?.clearNotify?.({ keys })?.catch(() => {}) }
// 업무·캘린더 화면을 열면 알림창에 남은 업무·일정 알림을 지운다 (홈 화면 아이콘 숫자도 같이 줄어든다)
export const clearViewNotify = (view) => {
  QmNotify?.clearView?.({ view: String(view) }).catch(() => {})
  desktop?.clearNotify?.({ view: String(view) })?.catch(() => {})
}
// 알림의 답장/읽음 버튼: fn('reply'|'read', { roomId, text })
export function onNotifyAction(fn) {
  if (!QmNotify) return () => {}
  const hs = ['reply', 'read'].map((t) => QmNotify.addListener(t, (d) => fn(t, d)))
  return () => hs.forEach((h) => h.then((x) => x.remove()))
}

// 알림 채널 (안드로이드). 채널 소리는 만든 뒤 못 바꿔서, 큐엠 목소리 알림음으로 바꾸며 새 채널을 쓴다
export const CHAT_CHANNEL = 'chat_voice'
// 큐엠 목소리 알림음: 안드로이드 res/raw/qm_baby.ogg, 아이폰 앱 번들 qm_baby.wav, PC 는 src/qm_baby.ogg (화면 파일에 들어간다)
export const NOTIFY_SOUND = 'qm_baby.wav'

let notifId = 1
let notifReady = null
// 안드로이드 13 이상은 알림 권한을 한 번 물어본다
export function askNotifyPermission() {
  if (!isNative) return Promise.resolve(false)
  notifReady ||= LocalNotifications.checkPermissions()
    .then((p) => (p.display === 'granted' ? p : LocalNotifications.requestPermissions()))
    .then((p) => p.display === 'granted')
    .then(async (ok) => {
      if (ok && isAndroid) {
        await LocalNotifications.deleteChannel({ id: 'chat' }).catch(() => {})
        await LocalNotifications.createChannel({
          id: CHAT_CHANNEL, name: '채팅·업무 알림', importance: 5, visibility: 1, vibration: true, lights: true, lightColor: '#FFC000', sound: NOTIFY_SOUND
        }).catch(() => {})
      }
      return ok
    })
    .catch(() => false)
    // 거절했다가 나중에 휴대폰 설정에서 켤 수 있으니, 꺼짐은 기억해 두지 않고 다음에 다시 확인한다
    .then((ok) => { if (!ok) notifReady = null; return ok })
  return notifReady
}

// n: { title, body, roomId?, view?, initial?, color?, ink?, at?(메시지 시각), key?(업무 알림 이름: ask:업무id 는 수락하면, task:업무id 는 끝나면 지운다) } (PC 알림 팝업과 같은 형식)
export async function notify(n) {
  if (notifyOff()) return // 이 기기의 알림을 모두 껐다
  // 알림 끈 방 (이 기기 설정). 나를 @부른 메시지는 그래도 알린다
  try {
    if (n.roomId && JSON.parse(localStorage.getItem('qm-room-mute') || '[]').includes(n.roomId) && !String(n.body || '').includes('(나를 언급)')) return
  } catch {}
  if (desktop) {
    // PC: 알림이 실제로 떴으면(창을 보고 있지 않으면) 큐엠 목소리를 들려준다. 예전 PC 앱은 결과를 안 돌려줘서 소리 없이 기본음
    const shown = await desktop.notify(n)
    if (shown === true) playNotifySound()
    return
  }
  if (!isNative) {
    // 웹앱(아이폰 홈 화면 앱 등): 알림을 허용했으면 화면을 안 보고 있을 때 알린다
    if (webNotifyState() !== 'granted' || document.visibilityState === 'visible') return
    const reg = await swReady
    return reg?.showNotification(String(n.title || '큐엠톡').slice(0, 80), { body: String(n.body || '').slice(0, 200), tag: n.roomId ? `room-${n.roomId}` : undefined, icon: './icon-192.png' }).catch(() => {})
  }
  // 아이폰: 앱을 보고 있지 않으면 채팅 알림은 서버 푸시가 띄운다 (둘 다 띄우면 두 번 울린다)
  if (isIOSApp && n.msgId && !active && localStorage.getItem(PUSH_KEY)) return
  if (!(await askNotifyPermission())) return
  if (QmNotify) {
    return QmNotify.show({
      msgId: n.msgId ? String(n.msgId) : '', title: String(n.title || '큐엠톡').slice(0, 80), body: String(n.body || '').slice(0, 300),
      sender: n.sender || '', text: String(n.text ?? n.body ?? '').slice(0, 300),
      roomId: n.roomId ? String(n.roomId) : '', view: n.view || '', initial: n.initial || '', color: n.color || '', ink: n.ink || ''
    }).catch(() => {})
  }
  notifId = (notifId % 100000) + 1
  const extra = { roomId: n.roomId || null, view: n.view || null }
  await LocalNotifications.schedule({
    notifications: [{ id: notifId, title: String(n.title || '큐엠톡').slice(0, 80), body: String(n.body || '').slice(0, 200), channelId: CHAT_CHANNEL, sound: NOTIFY_SOUND, extra, group: 'uptalk' }]
  }).catch(() => {})
}

// PC 알림음 (같은 소리가 겹치지 않게 1.5초에 한 번)
let lastSound = 0
export function playNotifySound() {
  if (Date.now() - lastSound < 1500) return
  lastSound = Date.now()
  try { const a = new Audio(qmSound); a.volume = 0.9; a.play().catch(() => {}) } catch {}
}

// ── 앱을 닫아도 오는 푸시 (안드로이드: Firebase Cloud Messaging, 아이폰: APNs) ──
// 이 휴대폰의 푸시 주소를 서버(push_tokens)에 올려 두면, 새 메시지가 오면 Edge Function 'push' 가 이 주소로 보낸다.
// sb: supabase 클라이언트. 로그인 뒤 한 번 부른다. Firebase 설정 없이 만든 앱이면 아무것도 안 한다
const PUSH_KEY = 'qm-push-token'
const mutedRooms = () => { try { return JSON.parse(localStorage.getItem('qm-room-mute') || '[]').map(String) } catch { return [] } }
let pushFor = null // { sb, userId } 로그인한 사람
let pushJob = Promise.resolve(true)
export function registerPush(sb, userId) {
  if (!userId || !(QmPush || QmNotify)) return
  pushFor = { sb, userId }
  return syncPush()
}
// 서버의 푸시 주소를 지금 설정에 맞춘다 (켜짐: 올린다, 꺼짐: 지운다). 빠르게 껐다 켜도 순서가 섞이지 않게 하나씩 한다.
// 꺼짐인데 서버에서 못 지웠으면 false (주소를 기억해 뒀다가 다시 연결되면 또 지운다)
const syncPush = () => (pushJob = pushJob.then(doSync).catch(() => false))
async function doSync() {
  if (!pushFor) return true
  const { sb, userId } = pushFor
  if (notifyOff()) {
    await cancelAlarms()
    const token = localStorage.getItem(PUSH_KEY)
    if (!token) return true
    const { error } = await sb.from('push_tokens').delete().eq('token', token)
    if (error) return false
    localStorage.removeItem(PUSH_KEY)
    window.dispatchEvent(new Event('qm-notify-off'))
    return true
  }
  if (!(await askNotifyPermission())) return true
  // 답이 안 오면 20초 뒤 포기한다 (뒤에 누른 끄기가 계속 기다리지 않게)
  const { token } = await Promise.race([QmPush ? QmPush.register() : QmNotify.pushToken(), new Promise((res) => setTimeout(res, 20000, {}))])
  if (!token || pushFor?.userId !== userId) return true
  // 아이폰: 주소와 함께 알림 끈 방도 올린다 (앱이 꺼져 있으면 아이폰이 거를 수 없어서 서버가 거른다)
  const { error } = await sb.from('push_tokens').upsert({ token, user_id: userId, ...(QmPush ? { platform: 'ios', muted: mutedRooms() } : {}), updated_at: new Date().toISOString() })
  if (!error) localStorage.setItem(PUSH_KEY, token)
  return true
}
if ((QmPush || QmNotify) && typeof window !== 'undefined') {
  const again = () => { if (pushFor && (QmPush || notifyOff())) syncPush() }
  window.addEventListener('qm-room-prefs', again) // 방 알림을 켜고 끌 때
  window.addEventListener('qm-active', again) // 휴대폰 설정에서 알림을 켜고 돌아왔을 때
  window.addEventListener('online', again) // 인터넷이 끊긴 채 껐으면 다시 연결됐을 때 지운다
}
// 로그아웃 전에 부른다: 이 휴대폰으로 다른 사람 메시지 알림이 가지 않게
export async function unregisterPush(sb) {
  pushFor = null
  setAppBadge(0)
  const token = localStorage.getItem(PUSH_KEY)
  if (!token) return
  localStorage.removeItem(PUSH_KEY)
  await sb.from('push_tokens').delete().eq('token', token).then(() => {}, () => {})
}

// ── 이 기기의 알림 전체 켜기/끄기 (설정에서 누른다. 기기마다 따로, localStorage 'qm-notify-off') ──
// 끄면 팝업·소리·예약 알림을 띄우지 않고, 휴대폰은 서버의 푸시 주소도 지워서 앱을 닫아도 오지 않는다
const OFF_KEY = 'qm-notify-off'
export const notifyOff = () => { try { return localStorage.getItem(OFF_KEY) === '1' } catch { return false } }
// 껐지만 서버에서 푸시 주소를 아직 못 지웠다 (인터넷이 끊긴 채 껐을 때)
export const pushLeft = () => { try { return notifyOff() && !!localStorage.getItem(PUSH_KEY) } catch { return false } }
export function setNotifyOff(off) {
  try { off ? localStorage.setItem(OFF_KEY, '1') : localStorage.removeItem(OFF_KEY) } catch {}
  window.dispatchEvent(new Event('qm-notify-off'))
  return pushFor ? syncPush() : Promise.resolve(true)
}
export function onNotifyOff(fn) {
  window.addEventListener('qm-notify-off', fn); window.addEventListener('storage', fn)
  return () => { window.removeEventListener('qm-notify-off', fn); window.removeEventListener('storage', fn) }
}
// 예약 알림(일정·당번·납품·주간 리포트)을 걸어도 되는지
export const canNotify = () => (notifyOff() ? Promise.resolve(false) : askNotifyPermission())
// 걸어 둔 예약 알림을 모두 푼다. 다시 켜면 각 화면(reminders, duty, orderalarm, Weekly)이 새로 건다
async function cancelAlarms() {
  if (!isNative) return
  const p = await LocalNotifications.getPending().catch(() => null)
  const notifications = (p?.notifications || []).map((x) => ({ id: x.id }))
  if (notifications.length) await LocalNotifications.cancel({ notifications }).catch(() => {})
}

// 알림 끈 방 목록을 앱 본체에 알려 둔다 (앱이 꺼져 있을 때 온 푸시도 따르게). 화면을 내릴 때마다 맞춘다
if (QmNotify && typeof document !== 'undefined') {
  const sync = () => {
    QmNotify.setMuted({ rooms: mutedRooms() }).catch(() => {})
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') sync() })
  sync()
}

export function onNotifyTap(cb) {
  if (!isNative) return () => {}
  const h = LocalNotifications.addListener('localNotificationActionPerformed', (a) => cb(a.notification?.extra || {}))
  const push = QmPush?.addListener('tap', (d) => cb(d || {})) // 아이폰: 서버가 보낸 알림을 눌렀을 때
  return () => { h.then((x) => x.remove()); push?.then((x) => x.remove()) }
}

export async function appVersion() {
  if (desktop) return desktop.version()
  if (isNative) return (await CapApp.getInfo()).version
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

export const openUrl = (url) => (isNative && /^(tel|mailto|sms):/.test(url) ? (window.location.href = url) : isNative ? Browser.open({ url }) : window.open(url, '_blank'))

export { CapApp }

// 앱이 화면에 떠 있는지 (안드로이드는 백그라운드로 가도 hasFocus 가 true 로 남는 경우가 있다)
let active = true // (notify 도 쓴다)
// 앱이 다시 앞으로 오면 'qm-active' 를 알린다 (visibilitychange 가 먼저 와서 active 가 아직 false 인 경우 대비)
if (isNative) CapApp.addListener('appStateChange', (s) => { active = s.isActive; if (s.isActive) window.dispatchEvent(new Event('qm-active')) })
export const onScreen = () => (isNative ? active && document.visibilityState === 'visible' : document.hasFocus())

// 홈 화면 캘린더 위젯 (안드로이드 전용, android/.../QmWidgetPlugin.java)
const QmWidget = isAndroid ? registerPlugin('QmWidget') : null
export const widget = {
  update: (data, at) => QmWidget?.update({ data: JSON.stringify(data), ...(at || {}) }).catch(() => {}),
  status: () => (QmWidget ? QmWidget.status().catch(() => null) : Promise.resolve(null)),
  pin: () => (QmWidget ? QmWidget.pin().then((r) => r?.ok).catch(() => false) : Promise.resolve(false))
}
// 바탕화면 바로가기: 누르면 qmtalk://photo/load 로 앱이 열려 바로 카메라가 뜬다 (native 19+, android/.../QmShortcutPlugin.java)
const QmShortcut = isAndroid ? registerPlugin('QmShortcut') : null
export const photoShortcut = {
  // { canPin, pinned: ['load', 'gear'] }. 쓸 수 없는 앱이면 null
  status: async () => (QmShortcut && (await nativeLevel()) >= 19 ? QmShortcut.status().catch(() => null) : null),
  pin: (kind) => QmShortcut.pin({ kind }).then((r) => !!r?.ok).catch(() => false)
}
// 위젯을 누르면 qmtalk://cal/2026-12-16 같은 주소로 앱이 열린다
export function onAppLink(fn) {
  if (!isAndroid) return () => {}
  // 같은 주소가 두 길(appUrlOpen, 네이티브 보관)로 와도 한 번만
  let lastUrl = '', lastAt = 0
  // 사진 바로가기는 한 번 누르면 한 번만: 꺼내면 비워지는 네이티브 보관함으로만 받는다 (getLaunchUrl 은 화면이 새로고침될 때마다 같은 주소를 또 준다)
  const isPhoto = (url) => /^qmtalk:\/\/photo\//.test(url || '')
  const go = (url) => { if (!url || isPhoto(url) || (url === lastUrl && Date.now() - lastAt < 3000)) return; lastUrl = url; lastAt = Date.now(); fn(url) }
  const take = () => QmShareP?.takeLink().then((r) => (isPhoto(r?.url) ? fn(r.url) : go(r?.url))).catch(() => {})
  CapApp.getLaunchUrl().then((r) => r?.url && go(r.url)).catch(() => {})
  take()
  const hs = [
    CapApp.addListener('appUrlOpen', (e) => go(e.url)),
    CapApp.addListener('appStateChange', (s) => { if (s.isActive) setTimeout(take, 50) }),
    ...(QmShareP ? [QmShareP.addListener('link', take)] : [])
  ]
  return () => hs.forEach((h) => h.then((x) => x.remove()))
}
const QmShareP = isAndroid ? registerPlugin('QmShare') : null

// 자동 업데이트 (android/.../QmUpdatePlugin.java)
// 'android' 릴리스의 파일 이름으로 판단한다:
//   ui-<빌드>-n<필요 네이티브>.html : 새 화면 (재설치 없이 바꿔 끼움)
//   native-<N>.txt                   : 올라간 APK 의 네이티브 단계. 내 것보다 높으면 APK 를 받아 설치 창을 띄운다
const QmUpdate = isAndroid ? registerPlugin('QmUpdate') : null
// 내비 앱 열기 (native 10+). 펼친 폴드에서는 화면 분할 옆 창으로
const QmNav = isAndroid ? registerPlugin('QmNav') : null
export const openNavApp = async (url, adjacent) => {
  if (QmNav && (await nativeLevel()) >= 10) return QmNav.open({ url, adjacent: !!adjacent }).then((r) => r.installed !== false).catch(() => false)
  window.location.href = url
  return true
}
export const canAutoUpdate = !!QmUpdate
let fetched = 0, apkAsked = '', uiPending = false, checking = null
// 겹쳐 부르면 진행 중인 확인을 같이 기다린다. 둘이 한 파일에 동시에 받으면 화면 파일이 깨져 하얀 화면이 된다
export function autoUpdate(o) {
  if (!checking) checking = checkUpdate(o).finally(() => { checking = null })
  return checking
}
// 0.9.0 이하 APK 의 getLong 은 21억보다 작은 수를 0 으로 읽어서 지금 쓰는 화면 폴더에 덮어썼다. 1000 을 곱해 넘기고 읽을 때 되돌린다
const toNative = (b) => b * 1000
const fromNative = (b) => (b > 1e11 ? Math.floor(b / 1000) : b || 0)
// 답이 안 오면 15초 뒤 포기한다 (기다리는 확인이 끝나지 않으면 [업데이트 확인]을 눌러도 계속 멈춰 있다)
async function getJson(url, opt) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 15000)
  try { const r = await fetch(url, { ...opt, signal: c.signal }); return r.ok ? await r.json() : null } catch { return null } finally { clearTimeout(t) }
}
// 새 화면은 두 곳에서 찾는다: 깃허브 릴리스, 웹앱 주소(version.json).
// 릴리스 목록은 같은 인터넷 주소를 쓰는 사람들이 합쳐 1시간에 60번까지만 볼 수 있어서 막힐 때가 있다
async function checkUpdate({ onApk } = {}) {
  if (!QmUpdate) return null
  const info = await QmUpdate.info().catch(() => null)
  if (!info) return null
  const [rel, web] = await Promise.all([
    getJson(`https://api.github.com/repos/${REPO}/releases/tags/android`, { headers: { Accept: 'application/vnd.github+json' } }),
    getJson(`${WEB_URL}version.json?t=${Date.now()}`, { cache: 'no-store' })
  ])
  if (!rel && !web) throw new Error('새 버전이 있는지 확인하지 못했어요. 인터넷 연결을 확인해 주세요.')
  const assets = rel?.assets || []
  const apkN = Math.max(0, ...assets.map((a) => +(a.name.match(/^native-(\d+)\.txt$/)?.[1] || 0)))
  if (apkN > info.native && !info.play) { // 플레이에서 깐 앱은 플레이 스토어가 업데이트한다
    // 앱 본체가 바뀜: APK 를 받아 설치 창 (켤 때마다 한 번)
    // 같은 새 버전은 1시간에 한 번만 설치 창 (창을 닫아 버려도 나중에 다시 뜬다)
    const key = apkN + ':' + Math.floor(Date.now() / 3600e3)
    if (apkAsked !== key) { apkAsked = key; onApk?.() }
    return 'apk'
  }
  const have = Math.max(fromNative(info.uiBuild), __UI_BUILD__, fetched)
  const found = assets.map((a) => { const m = a.name.match(/^ui-(\d+)-n(\d+)\.html$/); return m && { url: a.browser_download_url, build: +m[1], need: +m[2] } })
  if (web?.ui) found.push({ url: WEB_URL + web.ui, build: web.build, need: web.need })
  const ok = found.filter((x) => x && x.build > have && x.need <= info.native).sort((a, b) => b.build - a.build)
  if (!ok.length) return uiPending ? 'ui' : null
  let err
  for (const ui of ok.filter((x) => x.build === ok[0].build)) {
    try {
      await QmUpdate.fetchUi({ url: ui.url, build: toNative(ui.build) })
      fetched = ui.build; uiPending = true
      return 'ui'
    } catch (e) { err = e }
  }
  throw new Error(`새 화면을 받지 못했어요 (${err?.message || err}). 잠시 뒤 다시 눌러 주세요.`)
}
// 받아 둔 새 화면으로 바꾼다 (화면이 새로고침된다. 앱이 뒤로 갔을 때 부른다)
export const applyUi = () => { if (uiPending) { uiPending = false; return QmUpdate?.apply() } }
export const uiReady = () => QmUpdate?.ready().catch(() => {})
export const nativeLevel = () => (QmUpdate ? QmUpdate.info().then((i) => i?.native || 0).catch(() => 0) : Promise.resolve(0))
export const installApk = () => QmUpdate?.installApk({ url: APK_URL })

// 다른 앱에서 '공유 → 큐엠톡'. fn({ text, files: File[], failed })
// 안드로이드: QmSharePlugin.java. 아이폰: ios/App/ShareExtension 이 받아 두고 qmtalk://share 로 앱을 열면 CapacitorView.swift 의 QmShareIn 으로 가져온다
const QmShare = QmShareP
const QmShareIn = isIOSApp ? registerPlugin('QmShareIn') : QmShareP
export function onShare(fn) {
  if (!QmShareIn) return () => {}
  const take = async () => {
    const r = await QmShareIn.take().catch(() => null)
    const s = r?.share
    if (!s) return
    const files = []
    let failed = s.failed || 0
    for (const f of s.files || []) {
      try {
        const blob = await (await fetch(Capacitor.convertFileSrc(f.path))).blob()
        files.push(new File([blob], f.name, { type: f.type || blob.type || 'application/octet-stream' }))
      } catch { failed++ }
    }
    if (files.length || s.text) fn({ text: s.text || '', files, failed })
  }
  take()
  const hs = isIOSApp
    ? [CapApp.addListener('appUrlOpen', (e) => { if (/^qmtalk:\/\/share/.test(e.url || '')) take() }),
        CapApp.addListener('appStateChange', (s) => { if (s.isActive) take() })]
    : [QmShareIn.addListener('shared', take)]
  return () => hs.forEach((h) => h.then((x) => x.remove()))
}

// 큐엠톡 → 카톡으로 내보내기. files: [{ url, name, type }]
// 안드로이드 앱(native 18+)은 카톡을 바로 열고 (카톡이 없으면 공유 목록), 아이폰·웹은 공유 목록에서 카톡을 고른다.
// 결과 { ok, how: 'kakao' | 'chooser' | 'share' | 'copied', error }
export const KAKAO_PKG = 'com.kakao.talk'
export async function shareOut({ text = '', files = [] }) {
  const urls = await openableAll(files.map((f) => f.url))
  files = files.map((f, i) => ({ ...f, url: urls[i] }))
  const links = files.map((f) => `${f.url}\n(파일 주소는 6시간 동안 열려요)`)
  if (QmShare && (await nativeLevel()) >= 18) {
    try {
      const r = await QmShare.send({ text, files, pkg: KAKAO_PKG })
      return { ok: true, how: r?.app === KAKAO_PKG ? 'kakao' : 'chooser' }
    } catch (e) { return { ok: false, error: e?.message || String(e) } }
  }
  if (navigator.share) {
    try {
      const fs = []
      for (const f of files) {
        const blob = await (await fetch(f.url)).blob()
        fs.push(new File([blob], f.name || 'file', { type: f.type || blob.type }))
      }
      const data = fs.length && navigator.canShare?.({ files: fs }) ? { files: fs, ...(text ? { text } : {}) } : { text: [text, ...links].filter(Boolean).join('\n') }
      await navigator.share(data)
      return { ok: true, how: 'share' }
    } catch (e) {
      if (e?.name === 'AbortError') return { ok: false }
    }
  }
  // 공유를 못 하는 곳 (예전 안드로이드 앱, PC): 글(파일은 주소)을 복사해 두고 카톡에 붙여넣게
  const t = [text, ...links].filter(Boolean).join('\n')
  try { await navigator.clipboard.writeText(t); return { ok: true, how: 'copied' } } catch { return { ok: false, error: '복사하지 못했어요' } }
}

// 클립보드 읽기 (폰): { text } 또는 { file } (캡처한 사진). 못 읽으면 {}
const QmClip = isAndroid ? registerPlugin('QmClip') : null
export async function readClip() {
  try {
    if (QmClip) {
      const r = await QmClip.read()
      if (r?.path) {
        const blob = await (await fetch(Capacitor.convertFileSrc(r.path))).blob()
        return { file: new File([blob], r.name || '붙여넣은 사진.png', { type: r.type || blob.type }) }
      }
      return r?.text ? { text: r.text } : {}
    }
    if (navigator.clipboard?.read) {
      for (const it of await navigator.clipboard.read()) {
        const t = it.types.find((x) => x.startsWith('image/'))
        if (t) return { file: new File([await it.getType(t)], '붙여넣은 사진.png', { type: t }) }
      }
    }
    const text = await navigator.clipboard?.readText?.()
    return text ? { text } : {}
  } catch { return {} }
}

// 아이폰(앱·사파리): 키보드가 올라오면 화면 높이를 키보드 위까지로 줄여 입력창이 가려지지 않게 한다
if (isIOS && typeof window !== 'undefined' && window.visualViewport) {
  const vv = window.visualViewport
  const fit = () => {
    document.documentElement.style.setProperty('--vvh', `${vv.height}px`)
    document.documentElement.classList.toggle('kb-open', window.innerHeight - vv.height > 120)
    if (window.scrollY) window.scrollTo(0, 0)
  }
  vv.addEventListener('resize', fit)
  vv.addEventListener('scroll', fit)
  fit()
}

// 현장 사진을 폰 갤러리에 저장. 결과 { ok, error }
// 안드로이드: native 12 이상 (android/.../QmPhotoPlugin.java). 아이폰: ios/App/App/CapacitorView.swift 의 QmPhotoPlugin
const QmPhoto = isNative ? registerPlugin('QmPhoto') : null
const OLD_APP = '앱을 새 버전으로 업데이트해야 갤러리에 저장돼요'
export async function saveToGallery(file, album, name) {
  if (!QmPhoto) return { ok: false, error: '앱에서만 돼요' }
  if (isAndroid && (await nativeLevel()) < 12) return { ok: false, error: OLD_APP }
  const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(file) })
  return QmPhoto.save({ data, album, name, mime: file.type || 'image/jpeg' }).catch((e) => ({ ok: false, error: e?.code === 'UNIMPLEMENTED' ? OLD_APP : e?.message || String(e) }))
}
