// 새 메시지 → 받을 사람들 휴대폰에 FCM 푸시 (앱을 꺼 두어도 알림)
// DB 트리거(005_push.sql)가 { id } 만 보내고, 여기서 메시지를 다시 읽어 확인한다 (가짜 호출 방지: 2분 넘은 메시지는 무시)
// 안드로이드는 FCM, 아이폰은 애플 푸시(APNs)로 바로 보낸다 (push_tokens.platform, 027_ios_push.sql)
// 비밀값: APNS_KEY (애플 푸시 키 .p8 파일 내용 전체), APNS_KEY_ID (그 키의 ID 10자리). 없으면 아이폰에는 안 보낸다
// 비밀값: FCM_SERVICE_ACCOUNT (Firebase 서비스 계정 JSON 전체). SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY 는 Supabase 가 자동으로 넣어 준다
// 배포: supabase functions deploy push --no-verify-jwt (DB 트리거가 로그인 없이 부르므로 JWT 확인을 끈다)
// Firebase 프로젝트: qmtalk-5f219 (안드로이드 앱 설정 파일은 android/app/google-services.json)
import { createClient } from 'npm:@supabase/supabase-js@2'

const SA = JSON.parse(Deno.env.get('FCM_SERVICE_ACCOUNT') ?? '{}')
// 새 Supabase 키(sb_secret_)만 있는 프로젝트도 되게: SUPABASE_SECRET_KEYS({ default: 'sb_secret_...' }) 를 먼저 본다
const secretKeys = (() => { try { return JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') } catch { return {} } })()
// 서비스 키(service_role)를 먼저 쓰고, 없을 때만 새 sb_secret 키를 쓴다
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || secretKeys.default)

const b64url = (b: ArrayBuffer | Uint8Array | string) => {
  const bytes = typeof b === 'string' ? new TextEncoder().encode(b) : new Uint8Array(b)
  let s = ''; for (const x of bytes) s += String.fromCharCode(x)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
let cached: { token: string; exp: number } | null = null
async function accessToken() {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token
  const now = Math.floor(Date.now() / 1000)
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claim = b64url(JSON.stringify({ iss: SA.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }))
  const pem = SA.private_key.replace(/-----[^-]+-----|\s/g, '')
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0))
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${head}.${claim}`))
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${head}.${claim}.${b64url(sig)}`
  })
  const j = await r.json()
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000 }
  return cached.token
}

// ── 아이폰 (APNs) ──
const IOS_TOPIC = 'com.qm.uptalk'
const APPLE_TEAM = Deno.env.get('APPLE_TEAM_ID') || '5X2T3GC6Q6'
const APNS_KEY_ID = (Deno.env.get('APNS_KEY_ID') ?? '').trim()
const APNS_KEY = Deno.env.get('APNS_KEY') ?? ''
let apnsJwt: { token: string; at: number } | null = null
// 애플은 같은 키로 20분보다 자주 새 토큰을 만들면 거절하고, 1시간이 지난 토큰도 거절한다 → 45분마다 새로
async function apnsToken() {
  if (apnsJwt && Date.now() - apnsJwt.at < 45 * 60_000) return apnsJwt.token
  const der = Uint8Array.from(atob(APNS_KEY.replace(/-----[^-]+-----|\\n|\s/g, '')), (c) => c.charCodeAt(0))
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const body = `${b64url(JSON.stringify({ alg: 'ES256', kid: APNS_KEY_ID }))}.${b64url(JSON.stringify({ iss: APPLE_TEAM, iat: Math.floor(Date.now() / 1000) }))}`
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(body))
  apnsJwt = { token: `${body}.${b64url(sig)}`, at: Date.now() }
  return apnsJwt.token
}
type Tok = { token: string; user_id: string; muted?: string[] }
// 아이폰들에 보낸다. 안드로이드와 달리 앱을 안 깨우고 아이폰이 바로 띄우므로 제목·소리·아이콘 숫자를 다 넣어 보낸다
async function sendIos(toks: Tok[], n: { title: string; body: string; msgId: string; roomId?: string }) {
  const log: string[] = [], dead: string[] = []
  if (!toks.length) return { log, dead }
  if (!APNS_KEY || !APNS_KEY_ID) return { log: [`ios ${toks.length}: no apns key`], dead }
  try {
    const { data: b } = await db.rpc('push_badges', { p_users: [...new Set(toks.map((t) => t.user_id))] })
    const badges = new Map((b ?? []).map((x: { user_id: string; n: number }) => [x.user_id, Number(x.n)]))
    const jwt = await apnsToken()
    await Promise.all(toks.map(async (t) => {
      try {
        const r = await fetch(`https://api.push.apple.com/3/device/${t.token}`, {
          method: 'POST',
          headers: {
            authorization: `bearer ${jwt}`, 'apns-topic': IOS_TOPIC, 'apns-push-type': 'alert', 'apns-priority': '10',
            'apns-expiration': String(Math.floor(Date.now() / 1000) + 86400), 'apns-collapse-id': n.msgId.slice(0, 64)
          },
          body: JSON.stringify({
            aps: { alert: { title: n.title, body: n.body }, sound: 'qm_baby.wav', ...(b ? { badge: badges.get(t.user_id) ?? 0 } : {}), ...(n.roomId ? { 'thread-id': n.roomId } : {}) },
            msgId: n.msgId, ...(n.roomId ? { roomId: n.roomId } : {})
          })
        })
        const e = r.ok ? (await r.body?.cancel(), '') : await r.text()
        log.push(`ios ${t.user_id.slice(0, 8)}:${r.status}${e ? ':' + e.slice(0, 120) : ''}`)
        if (r.status === 410 || /BadDeviceToken|Unregistered/.test(e)) dead.push(t.token)
      } catch (e) { log.push(`ios ${t.user_id.slice(0, 8)}:${String(e).slice(0, 120)}`) }
    }))
  } catch (e) { log.push('ios error ' + String(e).slice(0, 160)) } // 아이폰 쪽이 잘못돼도 안드로이드 알림은 나가게
  return { log, dead }
}
// 애플 푸시 키가 맞는지 확인: 없는 주소로 보내 본다. 키가 맞으면 애플이 BadDeviceToken, 틀리면 InvalidProviderToken 이라고 답한다.
// 아무에게도 알림이 가지 않는다. 부르는 법: { "check": "ios" }
async function checkApns() {
  if (!APNS_KEY || !APNS_KEY_ID) return 'no apns key'
  const r = await fetch(`https://api.push.apple.com/3/device/${'0'.repeat(64)}`, {
    method: 'POST', headers: { authorization: `bearer ${await apnsToken()}`, 'apns-topic': IOS_TOPIC, 'apns-push-type': 'alert' },
    body: JSON.stringify({ aps: { alert: 'check' } })
  })
  return `${r.status} ${await r.text()}`
}
// 받을 사람들의 휴대폰을 안드로이드와 아이폰으로 나눈다. 027 을 실행하기 전이면 모두 안드로이드로 본다
async function phones(users: string[]) {
  const { data, error } = await db.from('push_tokens').select('*').in('user_id', users)
  if (error) console.error('push_tokens', error.message)
  const all = data ?? []
  return { android: all.filter((t) => t.platform !== 'ios') as Tok[], ios: all.filter((t) => t.platform === 'ios') as Tok[] }
}

// 비밀번호 찾기 요청 (025_password_requests.sql 이 { pwreq } 를 보낸다) → 관리자들 휴대폰에
async function pwRequest(id: string) {
  const { data: q, error } = await db.from('password_requests').select('id,user_id,created_at,done_at').eq('id', id).maybeSingle()
  if (!q || q.done_at || Date.now() - new Date(q.created_at).getTime() > 120_000) { console.log(JSON.stringify({ pwreq: id, result: 'skip', err: error?.message })); return new Response('skip') }
  const { data: who } = await db.from('profiles').select('name').eq('id', q.user_id).single()
  return await toAdmins({ pwreq: id }, {
    msgId: `pw-${q.id}`, title: '비밀번호 찾기 요청', initial: '!',
    body: `${who?.name ?? '직원'}님이 비밀번호를 잊었어요. [가입자 관리]에서 초기화해 주세요.`
  })
}

// 가입 승인 요청 (030_signup_approval.sql 이 { signup } 을 보낸다) → 관리자들 휴대폰에
async function signupRequest(id: string) {
  const { data: q, error } = await db.from('approvals').select('user_id,created_at,approved_at').eq('user_id', id).maybeSingle()
  if (!q || q.approved_at || Date.now() - new Date(q.created_at).getTime() > 120_000) { console.log(JSON.stringify({ signup: id, result: 'skip', err: error?.message })); return new Response('skip') }
  const { data: who } = await db.from('profiles').select('name').eq('id', id).single()
  return await toAdmins({ signup: id }, {
    msgId: `join-${id}`, title: '가입 승인 요청', initial: '!',
    body: `${(who?.name ?? '새 직원').slice(0, 20)}님이 가입했어요. [가입자 관리]에서 승인해 주세요.`
  })
}

// 관리자들 휴대폰에 보낸다. tag 는 기록(Logs)에 남길 이름표
async function toAdmins(tag: Record<string, string>, data: { msgId: string; title: string; initial: string; body: string }) {
  const admins = (await db.from('admins').select('user_id')).data?.map((x) => x.user_id) ?? []
  const { android: toks, ios } = await phones(admins)
  if (!toks.length && !ios.length) { console.log(JSON.stringify({ ...tag, result: 'no tokens', admins: admins.length })); return new Response('no tokens') }
  const apple = await sendIos(ios, { title: data.title, body: data.body, msgId: data.msgId })
  if (apple.dead.length) await db.from('push_tokens').delete().in('token', apple.dead)
  const at = toks.length ? await accessToken() : ''
  const sent = await Promise.all(toks.map(async (t) => {
    const r = await fetch(`https://fcm.googleapis.com/v1/projects/${SA.project_id}/messages:send`, {
      method: 'POST', headers: { Authorization: `Bearer ${at}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: { token: t.token, data, android: { priority: 'high', ttl: '86400s' } } })
    })
    return r.status
  }))
  console.log(JSON.stringify({ ...tag, admins: admins.length, sent, ios: apple.log }))
  return new Response(`sent ${sent.filter((x) => x === 200).length}`)
}

const DEPT_INK: Record<string, string> = { '#141414': '#FFC000' }

Deno.serve(async (req) => {
  try {
    const { id, pwreq, signup, check } = await req.json()
    if (check === 'ios') return new Response(await checkApns())
    if (pwreq) return await pwRequest(String(pwreq))
    if (signup) return await signupRequest(String(signup))
    const { data: m, error: me } = await db.from('messages').select('*').eq('id', id).maybeSingle()
    if (!m) { console.log(JSON.stringify({ id, result: 'skip: no message', err: me?.message })); return new Response('skip: no message ' + (me?.message ?? '')) }
    if (Date.now() - new Date(m.created_at).getTime() > 120_000) { console.log(JSON.stringify({ id, result: 'skip: old', at: m.created_at })); return new Response('skip: old ' + m.created_at) }
    const { data: room } = await db.from('rooms').select('id,name,type').eq('id', m.room_id).single()
    const { data: sender } = await db.from('profiles').select('name,color').eq('id', m.user_id).single()
    // 받을 사람: 전체 대화방·공지방은 모두, 나머지는 방 멤버
    let users: string[]
    if (room && ['open', 'notice'].includes(room.type)) {
      users = (await db.from('profiles').select('id')).data?.map((x) => x.id) ?? []
    } else {
      users = (await db.from('room_members').select('user_id').eq('room_id', m.room_id)).data?.map((x) => x.user_id) ?? []
    }
    users = users.filter((u) => u !== m.user_id)
    if (!users.length) { console.log(JSON.stringify({ id, result: 'nobody', room: room?.type })); return new Response('nobody') }
    const { android: toks, ios: allIos } = await phones(users)
    if (!toks.length && !allIos.length) { console.log(JSON.stringify({ id, result: 'no tokens', room: room?.type, users: users.length })); return new Response('no tokens') }

    const name = sender?.name ?? ''
    const what = m.body?.startsWith('📍 위치 공유') ? '위치를 공유했어요'
      : m.body || (m.file_type?.startsWith('audio/') ? '음성 메시지' : m.file_type?.startsWith('image/') ? '사진을 보냈어요' : m.file_name ? `파일: ${m.file_name}` : m.event_id ? '일정을 공유했어요' : '')
    const title = room?.type === 'dm' ? `${name} (1:1)` : room?.type === 'notice' ? `[공지] ${room.name}` : room?.name ?? '큐엠톡'
    const data = {
      msgId: String(m.id), roomId: String(m.room_id), title, sender: name, text: what.slice(0, 300),
      body: `${name}: ${what}`.slice(0, 300), initial: (name || 'Q').slice(0, 1),
      color: sender?.color ?? '', ink: DEPT_INK[sender?.color ?? ''] ?? ''
    }
    // 아이폰: 알림 끈 방은 안 보낸다. 나를 @부른 메시지는 그래도 보낸다 (앱의 notify() 와 같은 규칙)
    let ios = allIos.filter((t) => !t.muted?.includes(String(m.room_id)))
    if (ios.length < allIos.length && m.body?.includes('@')) {
      const quiet = allIos.filter((t) => !ios.includes(t))
      const { data: names } = await db.from('profiles').select('id,name').in('id', quiet.map((t) => t.user_id))
      const called = new Set((names ?? []).filter((p) => p.name && m.body.includes('@' + p.name)).map((p) => p.id))
      ios = [...ios, ...quiet.filter((t) => called.has(t.user_id))]
    }
    const apple = sendIos(ios, { title, body: data.body, msgId: data.msgId, roomId: data.roomId })
    const dead: string[] = []
    const log: string[] = []
    const at = toks.length ? await accessToken() : ''
    await Promise.all(toks.map(async (t) => {
      const r = await fetch(`https://fcm.googleapis.com/v1/projects/${SA.project_id}/messages:send`, {
        method: 'POST', headers: { Authorization: `Bearer ${at}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: { token: t.token, data, android: { priority: 'high', ttl: '86400s' } } })
      })
      const e = r.ok ? '' : await r.text()
      log.push(`${t.user_id.slice(0, 8)}:${r.status}${e ? ':' + e.slice(0, 120) : ''}`)
      if ((r.status === 404 || r.status === 400) && /UNREGISTERED|INVALID_ARGUMENT/.test(e)) dead.push(t.token)
    }))
    const a = await apple
    dead.push(...a.dead); log.push(...a.log)
    if (dead.length) await db.from('push_tokens').delete().in('token', dead)
    // 발송 기록 (Supabase > Edge Functions > push > Logs). 누구에게 몇 대로 갔는지, 실패 이유
    console.log(JSON.stringify({ id, room: room?.type, users: users.length, devices: toks.length + ios.length, sent: log }))
    return new Response(`sent ${toks.length + ios.length - dead.length}`)
  } catch (e) {
    console.error('push error', String(e))
    return new Response(String(e), { status: 500 })
  }
})
