import { supabase } from './supabase.js'

// 고른 사진을 가운데 정사각형으로 잘라 256px JPEG 로 줄인다
async function toSquareJpeg(file) {
  const img = await createImageBitmap(file)
  const s = Math.min(img.width, img.height)
  const c = document.createElement('canvas')
  c.width = c.height = 256
  c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 256, 256)
  return new Promise((res) => c.toBlob(res, 'image/jpeg', 0.88))
}

// 프로필 사진 올리기 (PC·휴대폰 공용). 성공하면 새 공개 주소를 돌려준다.
export async function uploadAvatar(file, userId) {
  if (!file?.type?.startsWith('image/')) throw new Error('사진 파일을 골라 주세요.')
  const blob = await toSquareJpeg(file)
  const path = `${userId}/${Date.now()}.jpg`
  const up = await supabase.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg', upsert: true })
  if (up.error) throw up.error
  const url = supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl
  const r = await supabase.from('profiles').update({ avatar_url: url }).eq('id', userId)
  if (r.error) throw r.error
  return url
}

export async function removeAvatar(userId) {
  const r = await supabase.from('profiles').update({ avatar_url: null }).eq('id', userId)
  if (r.error) throw r.error
}
