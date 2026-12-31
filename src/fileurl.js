// 채팅 파일 여는 주소. DB 에는 파일의 원래 주소(file_url)를 그대로 두고, 화면에 보이거나 받을 때마다
// 로그인한 직원에게만 서버가 내주는 임시 주소(6시간)로 바꿔서 연다. 새 화면을 만들 때 file_url 을 바로 img·a·fetch 에 넣지 말 것
import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase.js'

const LIFE = 6 * 3600 // 초
const SPARE = 30 * 60e3 // 끝나기 30분 전부터는 새로 받는다
const RE = /^https:\/\/[^/]+\/storage\/v1\/object\/public\/files\/([^?#]+)/
const ours = import.meta.env.VITE_SUPABASE_URL
export const pathOf = (url) => {
  const m = typeof url === 'string' && url.startsWith(ours) && RE.exec(url)
  if (!m) return null
  try { return decodeURIComponent(m[1]) } catch { return m[1] }
}

const cache = new Map() // 파일 경로 → { url, at, till }
let wait = new Map() // 다음에 한꺼번에 물어볼 것: 경로 → { p, ok }
supabase?.auth.onAuthStateChange((e) => { if (e === 'SIGNED_OUT') cache.clear() })

async function flush() {
  const all = [...wait]
  wait = new Map()
  for (let i = 0; i < all.length; i += 100) {
    const part = all.slice(i, i + 100)
    supabase.storage.from('files').createSignedUrls(part.map(([p]) => p), LIFE)
      .then((r) => r.data || [], () => []).then((rows) => {
        const got = new Map(rows.filter((x) => x.signedUrl && !x.error).map((x) => [x.path, x.signedUrl]))
        const at = Date.now()
        for (const [p, w] of part) {
          const url = got.get(p) || null
          if (url) cache.set(p, { url, at, till: at + LIFE * 1000 - SPARE })
          w.ok(url)
        }
      })
  }
}

// 이미 받아 둔 임시 주소 (없으면 null). 채팅 파일이 아닌 주소는 그대로
export const peekFile = (url) => {
  const p = pathOf(url)
  if (!p) return url || null
  const c = cache.get(p)
  return c && c.till > Date.now() ? c.url : null
}
// 임시 주소를 받는다. 못 받으면 원래 주소를 돌려준다 (그 주소도 안 열리면 부르는 쪽이 오류를 보인다)
export function openable(url) {
  const have = peekFile(url)
  if (have) return Promise.resolve(have)
  const p = pathOf(url)
  if (!p) return Promise.resolve(url)
  if (!wait.size) setTimeout(flush, 15) // 한 화면의 사진을 한 번에 묻는다
  let w = wait.get(p)
  if (!w) { w = {}; w.p = new Promise((ok) => { w.ok = ok }); wait.set(p, w) }
  return w.p.then((u) => u || url)
}
export const openableAll = (urls) => Promise.all(urls.map(openable))
export const withDownload = (url, name) => url + (url.includes('?') ? '&' : '?') + 'download=' + encodeURIComponent(name)

// 화면용: [주소 | null(받는 중), 안 열릴 때 부를 함수]. 함수는 오래된 주소면 새로 받고 true, 새로 받아도 소용없으면 false
export function useFile(url) {
  const [got, setGot] = useState(null) // { of, src }
  useEffect(() => {
    if (!url || peekFile(url)) return
    let live = true
    openable(url).then((src) => live && setGot({ of: url, src }))
    return () => { live = false }
  }, [url])
  const again = useCallback(() => {
    const p = pathOf(url), c = p && cache.get(p)
    if (!c || Date.now() - c.at < 60e3) return false
    cache.delete(p)
    openable(url).then((src) => setGot({ of: url, src }))
    return true
  }, [url])
  // 한 번 정한 주소는 화면에 있는 동안 바꾸지 않는다 (바꾸면 사진을 다시 받는다)
  const [first, setFirst] = useState(null)
  const src = got?.of === url ? got.src : first?.of === url ? first.src : peekFile(url)
  useEffect(() => { if (src && first?.of !== url) setFirst({ of: url, src }) }, [src, url, first])
  return [url ? src : null, again]
}
