import { useEffect, useState } from 'react'
import { supabase } from './supabase.js'
import { thumbUrl, hasThumb } from './files.js'
import { useFile } from './fileurl.js'

// 링크 미리보기 카드 (카톡처럼): 메시지에 링크가 있으면 아래에 제목·설명·대표 사진을 보여준다
// 사이트 정보는 Supabase Edge Function 'og' 가 대신 읽어 온다. 한 번 읽은 건 이 기기에 저장해 둔다
const KEY = 'qm-og-v1'
const mem = new Map(Object.entries((() => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') } catch { return {} } })()))
const waiting = new Map()
let off = false // 함수가 아직 없으면(배포 전) 이번 실행 동안은 다시 묻지 않는다

const save = () => {
  try {
    const all = [...mem.entries()].slice(-300) // 최근 300개만
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(all)))
  } catch { /* 저장 공간이 차면 그냥 넘어간다 */ }
}

async function fetchPreview(url) {
  if (mem.has(url)) return mem.get(url)
  if (off || !supabase) return null
  if (!waiting.has(url)) {
    waiting.set(url, (async () => {
      // 공개 키로 부른다 (직원 로그인 토큰 형식과 상관없이 항상 통과)
      const { data, error } = await supabase.functions.invoke('og', { body: { url }, headers: { Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}` } })
      if (error) {
        if (error.context?.status === 404) off = true
        // 사이트가 막았거나 없는 주소: 미리보기 없이 (다시 묻지 않게 빈 값으로 저장)
        if (error.context?.status === 400 || error.context?.status === 502) { mem.set(url, {}); save() }
        return null
      }
      const v = data && (data.title || data.image) ? { title: data.title, desc: data.desc, image: data.image, site: data.site } : {}
      mem.set(url, v); save()
      return v
    })().catch(() => null).finally(() => waiting.delete(url)))
  }
  return waiting.get(url)
}

// 본문에서 미리보기할 첫 링크 (위치 공유 카드·투표는 따로 그리니 부르는 쪽에서 뺀다)
export function firstUrl(text) {
  const m = text?.match(/https?:\/\/[^\s<>"']+|www\.[^\s<>"']+/)
  if (!m) return null
  const u = m[0].replace(/[).,!?'"\]]+$/, '')
  return u.startsWith('www.') ? 'https://' + u : u
}

export function LinkCard({ url, onOpen, className = 'lcard' }) {
  const [p, setP] = useState(() => mem.get(url) ?? null)
  const [imgOk, setImgOk] = useState(true)
  useEffect(() => {
    let live = true
    setP(mem.get(url) ?? null); setImgOk(true)
    if (!mem.has(url)) fetchPreview(url).then((v) => live && setP(v))
    return () => { live = false }
  }, [url])
  if (!p || !(p.title || p.image)) return null
  const host = (() => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return '' } })()
  const inner = (
    <>
      {p.image && imgOk && <img src={p.image} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setImgOk(false)} />}
      <span className="lt">
        {p.title && <b>{p.title}</b>}
        {p.desc && <small>{p.desc}</small>}
        <i>{host || p.site}</i>
      </span>
    </>
  )
  return onOpen
    ? <button type="button" className={className} onClick={() => onOpen(url)}>{inner}</button>
    : <a className={className} href={url} target="_blank" rel="noreferrer">{inner}</a>
}

// 동영상 메시지: 첫 화면(미리보기 사진)을 보여주고 누르면 재생
// 새로 보낸 동영상은 올릴 때 만든 첫 화면 사진(t/...jpg)을, 예전 동영상은 영상 앞부분을 바로 보여준다
export function VideoMsg({ url: orig, name, className = 'vid' }) {
  const [url, again] = useFile(orig)
  const [t] = useFile(hasThumb(orig) ? thumbUrl(orig) : null)
  const [poster, setPoster] = useState(undefined)
  useEffect(() => {
    // 첫 화면 사진이 없으면(올릴 때 못 만든 경우) 영상 앞부분으로 대신한다
    setPoster(t || undefined)
    if (!t) return
    const im = new Image(); im.onerror = () => setPoster(undefined); im.src = t
    return () => { im.onerror = null }
  }, [t])
  return (
    <div className={className}>
      <video controls playsInline preload={poster ? 'none' : 'metadata'} poster={poster} src={url ? (poster ? url : url + '#t=0.1') : undefined} onError={again} title={name} />
    </div>
  )
}

// 음성 메시지
export function AudioMsg({ url, ...rest }) {
  const [src, again] = useFile(url)
  return <audio controls src={src || undefined} onError={again} {...rest} />
}
