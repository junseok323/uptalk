import { supabase } from './supabase.js'

// 사진 미리보기(저용량): 채팅·사진 모음에는 이걸 보여주고, 눌러서 크게 볼 때만 원본을 받는다.
// 미리보기가 있는 사진은 원본을 '<내 id>/p/...' 에, 미리보기를 '<내 id>/t/....jpg' 에 올린다.
// 그래서 file_url 만 보고 미리보기 주소를 알 수 있다 (DB 를 바꾸지 않아도 된다).
// 예전 사진·작은 사진·GIF 는 미리보기가 없어서 원본을 그대로 보여준다.
const THUMB_SIDE = 480 // 긴 변 px (말풍선 240px × 화면 배율 2)
const THUMB_MIN = 120 * 1024 // 이보다 작은 사진은 원본이 곧 미리보기

async function makeThumb(file) {
  if (!file.type?.startsWith('image/') || file.type === 'image/gif' || file.type === 'image/svg+xml' || file.size < THUMB_MIN) return null
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const k = Math.min(1, THUMB_SIDE / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k))
    const g = c.getContext('2d')
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height) // 투명 PNG 가 검게 나오지 않게
    g.drawImage(bmp, 0, 0, c.width, c.height)
    bmp.close?.()
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.7))
    return blob && blob.size < file.size ? blob : null
  } catch { return null }
}

// 채팅 파일·사진 올리기 (PC·휴대폰 공용). messages 에 넣을 file_* 값을 돌려준다
export async function uploadFile(file, userId) {
  const safe = file.name.replace(/[\\/:*?"<>|#%]/g, '_').slice(-120)
  const name = `${Date.now()}-${safe}`
  const bucket = supabase.storage.from('files')
  const thumb = await makeThumb(file)
  const path = thumb ? `${userId}/p/${name}` : `${userId}/${name}`
  const [up] = await Promise.all([
    bucket.upload(path, file, { contentType: file.type || 'application/octet-stream' }),
    thumb ? bucket.upload(`${userId}/t/${name}.jpg`, thumb, { contentType: 'image/jpeg' }) : null
  ])
  if (up.error) throw up.error
  // 미리보기만 실패하면 그대로 보낸다: 받는 쪽은 미리보기를 못 찾으면 원본을 보여준다
  return meta(file, bucket.getPublicUrl(path).data.publicUrl)
}
const meta = (file, url) => ({ file_url: url, file_name: file.name, file_size: file.size, file_type: file.type || 'application/octet-stream' })

// 사진 메시지의 미리보기 주소 (없으면 원본 주소)
const P_RE = /(\/storage\/v1\/object\/public\/files\/[^/?#]+)\/p\/([^?#]+)/
export const thumbUrl = (url) => (url && P_RE.test(url) ? url.replace(P_RE, '$1/t/$2.jpg') : url)
export const hasThumb = (url) => !!url && P_RE.test(url)

export const sizeText = (n) => {
  if (!n && n !== 0) return ''
  if (n < 1024) return `${n}B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)}KB`
  return `${(n / 1024 / 1024).toFixed(1)}MB`
}
