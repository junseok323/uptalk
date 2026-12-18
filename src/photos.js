// 현장 사진 바로 보내기 (표: site_photos, supabase/migrations/013_site_photos.sql)
// 휴대폰: 찍으면 갤러리에 저장 + files 버킷에 올리고 site_photos 에 한 줄. 실패하면 그 자리에서 알린다
// PC('사진 받는 PC'): 아직 안 받은 사진을 내려받아 Synology Drive 폴더의 날짜 폴더에 넣고 saved_at 을 적는다
import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase.js'
import { desktop } from './util.js'

export const PHOTO_KINDS = {
  load: { label: '재하시험 사진', short: '재하시험', album: '재하시험', dir: 'C:\\Users\\jun\\SynologyDrive\\5. 현장\\7.재하시험\\2.사진\\정리전' },
  gear: { label: '계측기기 사진', short: '계측기기', album: '계측기기', dir: 'C:\\Users\\jun\\SynologyDrive\\5. 현장\\9.현장사진\\정리전' }
}
const p2 = (n) => String(n).padStart(2, '0')
export const dayFolder = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`
const stamp = (d) => `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`
export const photoName = (kind, who, d = new Date(), ext = 'jpg') =>
  `${PHOTO_KINDS[kind].short}_${stamp(d)}${who ? '_' + who.replace(/[\\/:*?"<>|\s]/g, '') : ''}.${ext}`

// 올리기: 성공하면 site_photos 한 줄을 돌려주고, 실패하면 throw
export async function sendSitePhoto(kind, file, me, who, at = new Date()) {
  const ext = (file.name?.split('.').pop() || 'jpg').replace(/[^A-Za-z0-9]/g, '').toLowerCase() || 'jpg'
  const key = `${me.id}/site/${Date.now()}-${Math.random().toString(36).slice(2, 6)}.${ext}`
  const bucket = supabase.storage.from('files')
  const up = await bucket.upload(key, file, { contentType: file.type || 'image/jpeg' })
  if (up.error) throw up.error
  const url = bucket.getPublicUrl(key).data.publicUrl
  const r = await supabase.from('site_photos').insert({ kind, url, file_name: photoName(kind, who, at, ext), shot_at: at.toISOString(), taken_by: me.id }).select().single()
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

export function usePhotoReceiver(me, notify) {
  const [conf, setConf] = useState(recvConf)
  const busy = useRef(false)
  useEffect(() => { const h = () => setConf(recvConf()); window.addEventListener('qm-photo-recv', h); return () => window.removeEventListener('qm-photo-recv', h) }, [])
  const run = useCallback(async () => {
    if (!conf?.on || !canReceive() || busy.current) return
    busy.current = true
    try {
      const r = await supabase.from('site_photos').select('*').is('saved_at', null).order('shot_at').limit(50)
      for (const p of r.data || []) {
        const dir = `${conf.dirs?.[p.kind] || PHOTO_KINDS[p.kind].dir}\\${dayFolder(new Date(p.shot_at))}`
        const res = await desktop.saveFile({ dir, name: p.file_name, url: p.url }).catch((e) => ({ ok: false, error: e?.message || String(e) }))
        if (res?.ok) await supabase.from('site_photos').update({ saved_at: new Date().toISOString(), saved_path: res.path || dir + '\\' + p.file_name, error: null }).eq('id', p.id)
        else {
          await supabase.from('site_photos').update({ error: String(res?.error || '저장 실패').slice(0, 200) }).eq('id', p.id)
          notify?.({ title: '현장 사진을 폴더에 못 넣었어요', body: `${p.file_name}: ${res?.error || ''}`.slice(0, 120), initial: '!' })
        }
      }
    } finally { busy.current = false }
  }, [conf])
  useEffect(() => {
    if (!conf?.on || !canReceive()) return
    run()
    const c = supabase.channel('qm-photo-recv').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'site_photos' }, run).subscribe()
    const t = setInterval(run, 5 * 60000)
    return () => { supabase.removeChannel(c); clearInterval(t) }
  }, [conf, run, me.id])
  return conf
}
