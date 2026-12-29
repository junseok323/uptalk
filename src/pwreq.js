// 비밀번호 찾기 요청 (025_password_requests.sql): 로그인 화면에서 보내고, 관리자만 본다
import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase.js'
import { SOLO } from './util.js'
import { notify } from './platform.js'

// 로그인 화면: 요청 보내기. 서버는 가입된 이름인지 알려 주지 않는다. 오류면 보여 줄 글을 돌려준다
export async function requestReset(name) {
  const { error } = await supabase.rpc('request_password_reset', { p_name: name })
  if (!error) return ''
  return /request_password_reset|schema cache/i.test(error.message)
    ? '아직 요청을 보낼 수 없어요. 관리자에게 직접 말해 주세요.'
    : '요청을 보내지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.'
}

// 관리자가 불러 주기 쉬운 임시 비밀번호 (헷갈리는 0·o·1·l·i 는 뺀다)
export function tempPassword() {
  const set = 'abcdefghjkmnpqrstuvwxyz23456789'
  let s = ''
  while (s.length < 8) {
    const [x] = crypto.getRandomValues(new Uint8Array(1))
    if (x < set.length * 8) s += set[x % set.length]
  }
  return s
}

// 관리자 화면: 처리 안 된 요청 [{ id, user_id, created_at }] 과 다시 불러오기
export function usePwRequests(isAdmin, profiles) {
  const [list, setList] = useState([])
  const live = useRef(profiles)
  live.current = profiles
  const load = useCallback(async () => {
    const { data } = await supabase.from('password_requests').select('id,user_id,created_at').is('done_at', null).order('created_at')
    if (data) setList(data) // 서버에 025 가 없으면 빈 목록 그대로
  }, [])
  useEffect(() => {
    if (!isAdmin || SOLO) { setList([]); return }
    load()
    const ch = supabase.channel('pw-requests')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'password_requests' }, ({ new: r }) => {
        load()
        notify({ title: '비밀번호 찾기 요청', body: `${live.current[r.user_id]?.name ?? '직원'}님이 비밀번호를 잊었어요. [가입자 관리]에서 초기화해 주세요.`, msgId: `pw-${r.id}`, initial: '!' })
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'password_requests' }, load)
      .subscribe((s) => { if (s === 'SUBSCRIBED') load() })
    // 폰이 잠들어 실시간을 놓쳤을 때: 앱으로 돌아오면 다시 본다
    const back = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', back)
    return () => { document.removeEventListener('visibilitychange', back); supabase.removeChannel(ch) }
  }, [isAdmin, load])
  return [list, load]
}
