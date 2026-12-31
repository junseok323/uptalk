// 승인된 직원만 들어갈 수 있는 실시간 채널 (부르기, 접속 중 표시). 권한은 supabase/migrations/035_staff_channels_files.sql
import { supabase } from './supabase.js'
import { isAndroid } from './platform.js'

// 0.9.30 까지의 앱이 쓰는 예전 채널도 같이 쓸지. 모두 업데이트하면 서버 설정(app_settings) old_channels 를 off 로 바꾼다
let old = null
export const oldChannels = () => (old ||= Promise.resolve(supabase.from('app_settings').select('value').eq('key', 'old_channels').maybeSingle())
  .then((r) => r.data?.value !== 'off', () => true))

// 채널에 들어가 있고, 끊기면(절전·네트워크·로그인 갱신) 다시 들어간다. staff: 직원 전용 채널
// setup(c): 들을 것을 단다, onJoin(c): 들어갔을 때. 돌려주는 것: { now(): 들어가 있는 채널 | null, stop() }
export function keepChannel(name, staff, config, setup, onJoin) {
  let ch, dead = false, retry
  const join = async () => {
    if (dead) return
    const before = ch
    const c = ch = {}
    if (before?.ch) await supabase.removeChannel(before.ch).catch(() => {})
    // 로그인 정보를 먼저 실어야 서버가 직원인지 안다
    if (staff) await supabase.realtime.setAuth().catch(() => {})
    if (dead || c !== ch) return
    c.ch = supabase.channel(name, { config: staff ? { ...config, private: true } : config })
    setup(c.ch)
    c.ch.subscribe((s) => {
      if (c !== ch) return // 예전 연결의 알림은 무시
      if (s === 'SUBSCRIBED') onJoin?.(c.ch)
      if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT' || s === 'CLOSED') { clearTimeout(retry); retry = setTimeout(join, 5000) }
    })
  }
  join()
  const wake = () => { if (ch?.ch && !['joined', 'joining'].includes(ch.ch.state)) { clearTimeout(retry); join() } }
  const vis = () => { if (document.visibilityState === 'visible') wake() }
  window.addEventListener('focus', wake); window.addEventListener('online', wake); document.addEventListener('visibilitychange', vis)
  const i = setInterval(wake, isAndroid ? 20000 : 60000)
  return {
    now: () => (ch?.ch?.state === 'joined' ? ch.ch : null),
    stop: () => {
      dead = true; clearTimeout(retry); clearInterval(i)
      window.removeEventListener('focus', wake); window.removeEventListener('online', wake); document.removeEventListener('visibilitychange', vis)
      if (ch?.ch) supabase.removeChannel(ch.ch)
    }
  }
}

// 접속 중 표시. onList(접속 중인 사람들)
export const keepPresence = (name, staff, mine, onList) => keepChannel(name, staff, { presence: { key: mine.user_id } },
  (c) => c.on('presence', { event: 'sync' }, () => onList(Object.values(c.presenceState()).flat())),
  (c) => c.track({ ...mine, at: new Date().toISOString() }))
