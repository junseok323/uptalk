// 현장 사진 바로 보내기 (표: site_photos, supabase/migrations/013_site_photos.sql)
// 휴대폰: 찍으면 갤러리에 저장 + files 버킷에 올리고 site_photos 에 한 줄. 실패하면 그 자리에서 알린다
// PC('사진 받는 PC'): 아직 안 받은 사진을 내려받아 Synology Drive 폴더의 날짜 폴더에 넣고 saved_at 을 적는다
import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase.js'
import { desktop } from './util.js'
import { openable } from './fileurl.js'

export const PHOTO_KINDS = {
  load: { label: '재하시험 사진', short: '재하시험', album: '재하시험', dir: 'C:\\Users\\jun\\SynologyDrive\\5. 현장\\7.재하시험\\2.사진\\정리전' },
  gear: { label: '계측기기 사진', short: '계측기기', album: '계측기기', dir: 'C:\\Users\\jun\\SynologyDrive\\5. 현장\\9.현장사진\\정리전' }
}
const p2 = (n) => String(n).padStart(2, '0')
export const dayFolder = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`
const stamp = (d) => `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`
export const photoName = (kind, who, d = new Date(), ext = 'jpg') =>
  `${PHOTO_KINDS[kind].short}_${stamp(d)}${who ? '_' + who.replace(/[\\/:*?"<>|\s]/g, '') : ''}.${ext}`

// 개별 저장: 직원이 자기 PC에서 켜 두면 그 사람이 찍은 사진은 회사 PC가 아니라 자기 PC로 간다.
// 설정은 로그인 계정(user_metadata.photo_own)에 두고, 올릴 때 saved_path 에 OWN 표시를 붙인다 (표 바꾸기 없음)
export const OWN = '@own'
export async function photoOwn() {
  const r = await supabase.auth.getUser().catch(() => null)
  return !!r?.data?.user?.user_metadata?.photo_own
}
export const setPhotoOwn = (on) => supabase.auth.updateUser({ data: { photo_own: !!on } })

// 올리기: 성공하면 site_photos 한 줄을 돌려주고, 실패하면 throw
export async function sendSitePhoto(kind, file, me, who, at = new Date()) {
  const ext = (file.name?.split('.').pop() || 'jpg').replace(/[^A-Za-z0-9]/g, '').toLowerCase() || 'jpg'
  const key = `${me.id}/site/${Date.now()}-${Math.random().toString(36).slice(2, 6)}.${ext}`
  const bucket = supabase.storage.from('files')
  const up = await bucket.upload(key, file, { contentType: file.type || 'image/jpeg' })
  if (up.error) throw up.error
  const url = bucket.getPublicUrl(key).data.publicUrl
  const own = await photoOwn()
  const r = await supabase.from('site_photos').insert({ kind, url, file_name: photoName(kind, who, at, ext), shot_at: at.toISOString(), taken_by: me.id, ...(own ? { saved_path: OWN } : {}) }).select().single()
  if (r.error) throw r.error
  return r.data
}

// 내 사진들의 PC 저장 상태 (실시간)
export function useMyPhotos(me, on) {
  const [rows, setRows] = useState([])
  const [ready, setReady] = useState(null) // null: 확인 중, false: 표가 없음(SQL 전)
  const load = useCallback(async () => {
    if (!on) return
    const since = new Date(Date.now() - 3 * 864e5).toISOString()
    const r = await supabase.from('site_photos').select('*').eq('taken_by', me.id).gte('shot_at', since).order('shot_at', { ascending: false }).limit(100)
    setReady(!r.error)
    if (!r.error) setRows(r.data || [])
  }, [me.id, on])
  useEffect(() => {
    if (!on) return
    load()
    const c = supabase.channel('qm-myphotos').on('postgres_changes', { event: '*', schema: 'public', table: 'site_photos' }, load).subscribe()
    return () => { supabase.removeChannel(c) }
  }, [on, load])
  return [rows, load, ready]
}

// ---- PC: 사진 받는 PC ----
const RKEY = 'qm-photo-recv'
export const recvConf = () => { try { return JSON.parse(localStorage.getItem(RKEY)) || null } catch { return null } }
export const setRecvConf = (c) => { localStorage.setItem(RKEY, JSON.stringify(c)); window.dispatchEvent(new Event('qm-photo-recv')) }
export const canReceive = () => !!desktop?.saveFile
// 받기 방식: all = 회사 PC(개별 저장 아닌 모든 직원 사진), own = 개별 저장(내가 찍은 사진만), off
export const recvMode = (c) => (c?.on ? 'all' : c?.own ? 'own' : 'off')
// 아직 안 받은 사진 중 이 PC가 맡을 것
export const pendingQuery = (q, mode, uid) => {
  q = q.is('saved_at', null)
  return mode === 'own' ? q.eq('taken_by', uid).eq('saved_path', OWN) : q.or(`saved_path.is.null,saved_path.neq.${OWN}`)
}

export function usePhotoReceiver(me, notify) {
  const [conf, setConf] = useState(recvConf)
  const busy = useRef(false)
  const again = useRef(false) // 받는 중에 새 사진이 오면 끝난 뒤 한 번 더 돈다 (예전엔 5분 뒤까지 기다렸다)
  useEffect(() => { const h = () => setConf(recvConf()); window.addEventListener('qm-photo-recv', h); return () => window.removeEventListener('qm-photo-recv', h) }, [])
  const run = useCallback(async () => {
    const mode = recvMode(conf)
    if (mode === 'off' || !canReceive()) return
    if (busy.current) { again.current = true; return }
    busy.current = true
    try {
      do {
        again.current = false
        const r = await pendingQuery(supabase.from('site_photos').select('*'), mode, me.id).order('shot_at').limit(200)
        for (const p of r.data || []) {
          const base = conf.dirs?.[p.kind] || PHOTO_KINDS[p.kind]?.dir
          if (!base) continue
          const dir = `${base.replace(/[\\/]+$/, '')}\\${dayFolder(new Date(p.shot_at))}`
          const res = await desktop.saveFile({ dir, name: p.file_name, url: await openable(p.url) }).catch((e) => ({ ok: false, error: e?.message || String(e) }))
          if (res?.ok) await supabase.from('site_photos').update({ saved_at: new Date().toISOString(), saved_path: res.path || dir + '\\' + p.file_name, error: null }).eq('id', p.id)
          else {
            const err = String(res?.error || '저장 실패').slice(0, 200)
            await supabase.from('site_photos').update({ error: err }).eq('id', p.id)
            if (p.error !== err) notify?.({ title: '현장 사진을 폴더에 못 넣었어요', body: `${p.file_name}: ${err}`.slice(0, 120), initial: '!' })
          }
        }
      } while (again.current)
    } finally { busy.current = false }
  }, [conf, me.id])
  useEffect(() => {
    if (recvMode(conf) === 'off' || !canReceive()) return
    run()
    const c = supabase.channel('qm-photo-recv').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'site_photos' }, run).subscribe()
    const t = setInterval(run, 60000) // 실시간이 끊겨도 1분 안에는 들어온다
    const vis = () => { if (!document.hidden) run() }
    document.addEventListener('visibilitychange', vis); window.addEventListener('focus', vis)
    return () => { supabase.removeChannel(c); clearInterval(t); document.removeEventListener('visibilitychange', vis); window.removeEventListener('focus', vis) }
  }, [conf, run, me.id])
  return conf
}
