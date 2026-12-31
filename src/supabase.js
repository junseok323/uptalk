import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY

// 관리자가 비밀번호를 초기화하면 서버가 이 기기의 로그인을 지우고 요청에 401 로 답한다 (034).
// 그때 로그인이 정말 없어졌는지 물어보고(getUser), 없어졌으면 supabase-js 가 로그아웃시켜 로그인 화면이 뜬다
let asking = null
let kicked = false // 로그인 화면에 이유를 한 번 보여준다
export const wasKicked = () => kicked
export const clearKicked = () => { kicked = false }
async function watchedFetch(input, init) {
  const res = await fetch(input, init)
  if (res.status === 401 && String(input?.url || input).startsWith(`${url}/rest/`)) {
    res.clone().json().then(({ code }) => {
      if (code !== 'PT401' || asking) return
      kicked = true
      asking = supabase.auth.getUser().then(({ data }) => { if (data?.user) kicked = false }).finally(() => { asking = null })
    }).catch(() => {})
  }
  return res
}

export const configured = Boolean(url && key)
export const supabase = configured
  ? createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true }, global: { fetch: watchedFetch } })
  : null
