// 회사 부서 목록. 이름만 바꾸면 된다. (color 는 부서 표시 색이며, 한 번 정하면 바꾸지 말 것: 직원 프로필에 저장됨)
export const DEPTS = [
  { name: '경영지원부', color: '#141414', ink: '#ffc000' },
  { name: '계측1팀', color: '#ffc000', ink: '#141414' },
  { name: '진단1팀', color: '#5c5c5c', ink: '#ffffff' },
  { name: '품질관리팀', color: '#b5b5b5', ink: '#141414' }
]
export const deptOf = (p) => DEPTS.find((d) => d.color === p?.color)
// 사람 직원만 (테스트·시스템 계정처럼 이름에 한글이 없는 계정은 목록에서 뺀다)
export const isPerson = (p) => !!p?.name && /[가-힣\u4e00-\u9fff]/.test(p.name) // 한글 또는 한자(중국 직원) 이름

// 이메일 대신 이름으로 로그인: 이름을 내부용 주소로 바꿔서 Supabase 에 넘긴다 (메일은 보내지 않음)
export const nameToEmail = (name) => {
  const hex = Array.from(new TextEncoder().encode(name.trim().normalize('NFC')))
    .map((b) => b.toString(16).padStart(2, '0')).join('')
  return `u${hex}@qm.local`
}
