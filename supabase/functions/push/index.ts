// 새 메시지 → 받을 사람들 휴대폰에 FCM 푸시 (앱을 꺼 두어도 알림)
// DB 트리거(005_push.sql)가 { id } 만 보내고, 여기서 메시지를 다시 읽어 확인한다 (가짜 호출 방지: 2분 넘은 메시지는 무시)
// 비밀값: FCM_SERVICE_ACCOUNT (Firebase 서비스 계정 JSON 전체). SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY 는 Supabase 가 자동으로 넣어 준다
// 배포: supabase functions deploy push --no-verify-jwt (DB 트리거가 로그인 없이 부르므로 JWT 확인을 끈다)
// Firebase 프로젝트: qmtalk-5f219 (안드로이드 앱 설정 파일은 android/app/google-services.json)
import { createClient } from 'npm:@supabase/supabase-js@2'

const SA = JSON.parse(Deno.env.get('FCM_SERVICE_ACCOUNT') ?? '{}')
// 새 Supabase 키(sb_secret_)만 있는 프로젝트도 되게: SUPABASE_SECRET_KEYS({ default: 'sb_secret_...' }) 를 먼저 본다
const secretKeys = (() => { try { return JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') } catch { return {} } })()
const db = createClient(Deno.env.get('SUPABASE_URL')!, secretKeys.default ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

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

// 받을 사람들의 휴대폰으로 보내고, 없어진 주소는 지운다. 보낸 수를 돌려준다
async function sendAll(toks: { token: string }[], data: Record<string, string>) {
  const at = await accessToken()
  const dead: string[] = []
  await Promise.all(toks.map(async (t) => {
    const r = await fetch(`https://fcm.googleapis.com/v1/projects/${SA.project_id}/messages:send`, {
      method: 'POST', headers: { Authorization: `Bearer ${at}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: { token: t.token, data, android: { priority: 'high', ttl: '86400s' } } })
    })
    if (r.status === 404 || r.status === 400) { const e = await r.text(); if (/UNREGISTERED|INVALID_ARGUMENT/.test(e)) dead.push(t.token) }
  }))
  if (dead.length) await db.from('push_tokens').delete().in('token', dead)
  return toks.length - dead.length
}

// 비밀번호 찾기 요청 (025_password_requests.sql) → 관리자들에게
async function pwRequest(id: string) {
  const { data: q } = await db.from('password_requests').select('id,user_id,created_at,done_at').eq('id', id).single()
  if (!q || q.done_at || Date.now() - new Date(q.created_at).getTime() > 120_000) return new Response('skip')
  const { data: who } = await db.from('profiles').select('name').eq('id', q.user_id).single()
  const admins = (await db.from('admins').select('user_id')).data?.map((x) => x.user_id) ?? []
  const { data: toks } = await db.from('push_tokens').select('token').in('user_id', admins)
  if (!toks?.length) return new Response('no tokens')
  const n = await sendAll(toks, {
    msgId: `pw-${q.id}`, title: '비밀번호 찾기 요청', initial: '!',
    body: `${who?.name ?? '직원'}님이 비밀번호를 잊었어요. [가입자 관리]에서 초기화해 주세요.`
  })
  return new Response(`sent ${n}`)
}

const DEPT_INK: Record<string, string> = { '#141414': '#FFC000' }

Deno.serve(async (req) => {
  try {
    const { id, pwreq } = await req.json()
    if (pwreq) return await pwRequest(String(pwreq))
    const { data: m } = await db.from('messages').select('*').eq('id', id).single()
    if (!m || Date.now() - new Date(m.created_at).getTime() > 120_000) return new Response('skip')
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
    if (!users.length) return new Response('nobody')
    const { data: toks } = await db.from('push_tokens').select('token,user_id').in('user_id', users)
    if (!toks?.length) return new Response('no tokens')

    const name = sender?.name ?? ''
    const what = m.body?.startsWith('📍 위치 공유') ? '위치를 공유했어요'
      : m.body || (m.file_type?.startsWith('audio/') ? '음성 메시지' : m.file_type?.startsWith('image/') ? '사진을 보냈어요' : m.file_name ? `파일: ${m.file_name}` : m.event_id ? '일정을 공유했어요' : '')
    const title = room?.type === 'dm' ? `${name} (1:1)` : room?.type === 'notice' ? `[공지] ${room.name}` : room?.name ?? '큐엠톡'
    const data = {
      msgId: String(m.id), roomId: String(m.room_id), title, sender: name, text: what.slice(0, 300),
      body: `${name}: ${what}`.slice(0, 300), initial: (name || 'Q').slice(0, 1),
      color: sender?.color ?? '', ink: DEPT_INK[sender?.color ?? ''] ?? ''
    }
    return new Response(`sent ${await sendAll(toks, data)}`)
  } catch (e) {
    return new Response(String(e), { status: 500 })
  }
})
