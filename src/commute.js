// 출퇴근 기록 (028_commute.sql). [출근]/[퇴근]을 누를 때만 위치를 한 번 확인하고, 좌표는 저장하지 않는다
import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase.js'
import { getLocation } from './mobile/media.js'
import { addDays, ds } from './util.js'

// 내 최근 기록. 서버에 028 이 없으면 ready 가 false 라서 화면에 아무것도 나오지 않는다
export function useCommute(me) {
  const [s, setS] = useState({ ready: false, rows: [] })
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('commutes').select('*').eq('user_id', me.id)
      .gte('work_date', ds(addDays(new Date(), -62))).order('work_date', { ascending: false })
    if (!error && Array.isArray(data)) setS({ ready: true, rows: data })
  }, [me.id])
  useEffect(() => {
    load()
    const back = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [load])
  return { ...s, load }
}

// 지금 이어지는 근무 한 줄: 오늘 것, 없으면 20시간 안에 출근하고 아직 퇴근 안 한 것 (밤샘)
export function currentOf(rows, now = new Date()) {
  const T = ds(now)
  return rows.find((r) => r.work_date === T) || rows.find((r) => r.in_at && !r.out_at && now - new Date(r.in_at) < 20 * 3600e3) || null
}

const meters = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}km` : `${n}m`)
const NET = '서버에 연결하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.'

// 결과 { ok, text }
export async function punch(kind) {
  let p
  try { p = await getLocation({ maximumAge: 0 }) } catch (e) { return { ok: false, text: e.message } }
  const { data: r, error } = await supabase.rpc('commute_punch', { p_kind: kind, p_lat: p.lat, p_lng: p.lng, p_acc: p.acc })
  if (error || !r) return { ok: false, text: error?.code ? error.message : NET }
  const name = kind === 'in' ? '출근' : '퇴근'
  if (r.ok) return { ok: true, text: `${r.place}에서 ${name}했어요.` }
  return { ok: false, text: {
    noplace: '아직 등록된 회사나 현장이 없어요. 관리자에게 장소 등록을 부탁해 주세요.',
    blurry: `지금 위치가 정확하지 않아서 ${name}하지 못했어요. 휴대폰 설정에서 큐엠톡의 [정확한 위치]를 켜고, 창가나 밖에서 다시 눌러 주세요.`,
    far: `${r.place}에서 ${meters(r.dist)} 떨어져 있어요. ${r.radius}m 안에서만 ${name}할 수 있어요.`,
    already: '오늘은 이미 출근했어요.'
  }[r.reason] || NET }
}

export async function loadPlaces() {
  const { data, error } = await supabase.from('work_places').select('*').order('created_at')
  if (error) throw error
  return data
}

// 한 번에 1000줄까지만 오므로 나눠서 모두 받는다
export async function loadRange(from, to) {
  const all = []
  for (;;) {
    const { data, error } = await supabase.from('commutes').select('*').gte('work_date', from).lte('work_date', to)
      .order('work_date', { ascending: false }).order('id').range(all.length, all.length + 999)
    if (error) throw error
    all.push(...data)
    if (data.length < 1000) return all
  }
}
export async function firstDay() {
  const { data } = await supabase.from('commutes').select('work_date').order('work_date').limit(1)
  return data?.[0]?.work_date || null
}

export async function findAddress(q) {
  const { data, error } = await supabase.rpc('find_address', { p_query: q })
  if (error || !data) return { error: error?.code ? error.message : NET }
  if (data.ok) return { list: data.list }
  return { nokey: data.reason === 'nokey', error: {
    nokey: '주소로 찾으려면 카카오 지도 키가 필요해요. 아래 [카카오 지도 키 넣기]에서 관리자가 한 번만 넣으면 돼요.',
    key: '카카오가 키를 받아 주지 않아요. REST API 키가 맞는지, 카카오맵 사용 설정이 켜져 있는지 확인해 주세요.',
    limit: '오늘 주소를 너무 많이 찾았어요. 내일 다시 하거나 [지금 있는 곳]으로 등록해 주세요.'
  }[data.reason] || '주소를 찾지 못했어요. 잠시 뒤 다시 해 주세요.' }
}
