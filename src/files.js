import { supabase } from './supabase.js'

// 채팅 파일·사진 올리기 (PC·휴대폰 공용). messages 에 넣을 file_* 값을 돌려준다
export async function uploadFile(file, userId) {
  const safe = file.name.replace(/[\\/:*?"<>|#%]/g, '_').slice(-120)
  const path = `${userId}/${Date.now()}-${safe}`
  const up = await supabase.storage.from('files').upload(path, file, { contentType: file.type || 'application/octet-stream' })
  if (up.error) throw up.error
  const url = supabase.storage.from('files').getPublicUrl(path).data.publicUrl
  return { file_url: url, file_name: file.name, file_size: file.size, file_type: file.type || 'application/octet-stream' }
}

export const sizeText = (n) => {
  if (!n && n !== 0) return ''
  if (n < 1024) return `${n}B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)}KB`
  return `${(n / 1024 / 1024).toFixed(1)}MB`
}
