// 업데이트 안내. 새 버전을 낼 때마다 맨 위에 추가한다 (직원이 읽기 쉬운 말로).
// 맨 위 항목의 version 이 이 화면의 버전이다.
export const CHANGELOG = [
  {
    version: '0.6.7',
    items: [
      '부르기: 접속 중인 사람 이름 옆 [부르기]를 누르고 장소(사장실, 회의실 등)를 고르면, 상대 화면에 "○○님이 사장실로 부릅니다"가 깜빡이며 떠요. 상대가 답하면 바로 알려드려요.',
      '긴급 업무: 업무 지시에 [긴급]이 생겼어요 (1시간·2시간·4시간 안, 오늘 6시까지).',
      '마감이 다가오면 남은 시간이 표시되고, 가까울수록 색이 진해지며 깜빡여요. 마감 전과 지난 뒤에 알림이 와요.',
      '메시지 옆 안 읽은 숫자를 누르면 누가 읽었고 누가 안 읽었는지 보이고, 안 읽은 사람에게 다시 알릴 수 있어요.',
      '공지나 1:1 메시지를 10분 넘게 안 읽으면 한 번 더 알려드려요.',
      '글씨체를 요즘 많이 쓰는 부드러운 Pretendard 로 바꿨어요.'
    ]
  },
  {
    version: '0.6.6',
    items: [
      '화면을 더 깔끔하게 다듬었어요. 맨 위 막대의 로고를 빼고, 노란색은 꼭 필요한 곳에만 살짝 쓰도록 줄였어요.',
      '왼쪽 위 QM 로고가 찌그러지지 않고 원래 비율로 보여요.'
    ]
  },
  {
    version: '0.6.5',
    items: [
      '이제 업데이트는 버튼 없이 알아서 적용돼요. 바뀐 점은 이 창으로 알려드려요.',
      '새 메시지 알림이 Windows 기본 알림으로 떠요. 창을 닫아 둬도 오른쪽 아래에 보이고, 누르면 그 방이 열려요.',
      '눈이 편한 회색 화면이 기본이에요. 맨 위 오른쪽 버튼으로 회색·밝게·어둡게를 바꿀 수 있어요.',
      '채팅에서 파일·사진 보내기(클립 버튼, 끌어다 놓기, 붙여넣기), 답장, @이름 언급, 이모지 반응, 수정, 복사가 돼요.',
      '캘린더 왼쪽 업무 분류를 더블클릭하면 이름과 색을 바꿀 수 있어요.',
      '접속 중인 사람을 누르면 업무 지시(기본 1일, 긴 업무 3일)나 1:1 대화를 바로 할 수 있어요.'
    ]
  }
]
export const UI_VERSION = CHANGELOG[0].version
const newer = (a, b) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0)
  return false
}
// 마지막으로 본 버전 이후의 안내만 (최대 3개)
export function unseenNotes() {
  let seen = ''
  try { seen = localStorage.getItem('qm-seen-version') || '' } catch {}
  if (seen === UI_VERSION) return []
  return (seen ? CHANGELOG.filter((c) => newer(c.version, seen)) : CHANGELOG.slice(0, 1)).slice(0, 3)
}
export function markSeen() { try { localStorage.setItem('qm-seen-version', UI_VERSION) } catch {} }
