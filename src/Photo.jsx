import { useEffect, useState } from 'react'
import { thumbUrl } from './files.js'

// 채팅·사진 모음에 보이는 작은 사진: 저용량 미리보기를 먼저, 미리보기가 없으면 원본
export function Thumb({ url, alt, ...rest }) {
  const t = thumbUrl(url)
  const [src, setSrc] = useState(t)
  useEffect(() => setSrc(thumbUrl(url)), [url])
  return <img src={src} alt={alt} loading="lazy" decoding="async" onError={() => { if (src !== url) setSrc(url) }} {...rest} />
}

// 크게 보기: 미리보기를 바로 띄우고, 원본을 다 받으면 바꿔 끼운다
export function FullPhoto({ url, alt, ...rest }) {
  const t = thumbUrl(url)
  const [ready, setReady] = useState(t === url)
  const [thumbOk, setThumbOk] = useState(true)
  useEffect(() => {
    if (t === url) { setReady(true); return }
    setReady(false); setThumbOk(true)
    let live = true
    const im = new Image()
    im.onload = () => live && setReady(true)
    im.onerror = () => live && setReady(true)
    im.src = url
    return () => { live = false; im.onload = im.onerror = null }
  }, [url, t])
  const showThumb = !ready && thumbOk
  return (
    <>
      <img src={showThumb ? t : url} alt={alt} onError={() => showThumb && setThumbOk(false)} {...rest} />
      {!ready && <span className="hires-wait">원본 불러오는 중…</span>}
    </>
  )
}
