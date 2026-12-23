// 알림 센터에 쌓인 큐엠톡 알림 장부: 휴대폰 등 다른 곳에서 읽은 알림을 PC 알림 센터에서도 지운다.
// Windows 알림은 id(Tag)로만 지울 수 있어서, 띄운 알림마다 id 와 어느 방·업무 것인지 적어 둔다.
// 프로그램이 다시 켜지면 알림 객체가 없어지므로 파일에도 적어 두고, 그런 알림은 removeByTag 로 지운다.
const fs = require('fs')

const MAX = 300
const KEEP = 24 * 3600e3 // 채팅이 아닌 알림(업무·일정·당번 등)은 하루가 지나면 지운다
const ms = (v) => { const t = typeof v === 'number' ? v : Date.parse(v); return Number.isFinite(t) ? t : null }

// removeByTag(tags): 이전 실행에서 띄운 알림 지우기, clearAll(): 이 앱 알림 모두 지우기
function createToastBook({ file, removeByTag, clearAll, now = Date.now }) {
  let list = [] // [{ tag, roomId, key, view, at, n? }] n 은 이번 실행에서 띄운 알림 객체
  let first = false
  try { list = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { first = true }
  if (!Array.isArray(list)) list = []
  const save = () => { try { fs.writeFileSync(file, JSON.stringify(list.map(({ n, ...x }) => x))) } catch {} }
  // 장부가 없던 버전에서 쌓인 알림은 어느 방 것인지 알 수 없어서 처음 한 번 모두 비운다
  if (first) { clearAll(); save() }

  const forget = (tag) => { const k = list.length; list = list.filter((x) => x.tag !== tag); if (list.length !== k) save() }
  function drop(test) {
    const gone = list.filter(test)
    if (!gone.length) return 0
    list = list.filter((x) => !gone.includes(x)) // close() 가 부르는 이벤트보다 먼저 뺀다
    save()
    for (const x of gone) if (x.n) try { x.n.close() } catch {}
    const old = gone.filter((x) => !x.n).map((x) => x.tag)
    if (old.length) removeByTag(old)
    return gone.length
  }
  return {
    add(n, tag, { roomId, key, view, at } = {}) {
      list.push({ tag, roomId: roomId ? String(roomId) : '', key: key || '', view: view || '', at: ms(at) ?? now(), n })
      if (list.length > MAX) list = list.slice(-MAX)
      save()
    },
    forget,
    // reads: { 방 id: 내가 읽은 시각 } → 그 시각까지 온 그 방 알림, keys: 처리된 업무 알림, view: 연 화면의 알림
    clear({ reads, keys, view } = {}) {
      const ks = new Set(keys || [])
      return drop((x) => {
        const read = x.roomId && reads ? ms(reads[x.roomId]) : null
        return (read !== null && x.at <= read) || (!!x.key && ks.has(x.key)) || (!!view && !x.roomId && x.view === view)
      })
    },
    expire: () => drop((x) => !x.roomId && now() - x.at > KEEP),
    size: () => list.length
  }
}

// 이전 실행에서 띄운 알림은 Electron 으로 지울 수 없어서 Windows 에 직접 부탁한다. tags 가 없으면 이 앱 알림을 모두 지운다
const GROUP = 'Notifications' // Electron 이 알림에 붙이는 기본 그룹 이름
function historyScript(appId, tags) {
  const q = (s) => `'${String(s).replace(/'/g, "''")}'`
  const h = '$h=[Windows.UI.Notifications.ToastNotificationManager,Windows.UI.Notifications,ContentType=WindowsRuntime]::History;'
  return h + (tags ? tags.map((t) => `$h.Remove(${q(t)},${q(GROUP)},${q(appId)})`).join(';') : `$h.Clear(${q(appId)})`)
}
function cleanHistory(appId, tags) {
  if (process.platform !== 'win32') return
  try {
    const exe = require('path').join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    require('child_process').execFile(exe, ['-NoProfile', '-NonInteractive', '-Command', historyScript(appId, tags)], { windowsHide: true, timeout: 30000 }, () => {})
  } catch {}
}

module.exports = { createToastBook, cleanHistory, historyScript }
