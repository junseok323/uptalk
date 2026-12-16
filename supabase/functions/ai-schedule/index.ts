// AI 일정 등록: "내일 오후 3시 계측1팀 현장 회의" 같은 말을 일정 칸으로 바꿔 준다.
// Supabase Edge Function. Claude API 키는 함수 비밀값 ANTHROPIC_API_KEY 에만 있고 앱에는 없다.
// 로그인한 직원만 부를 수 있다 (Supabase 기본 JWT 검사).
import Anthropic from 'npm:@anthropic-ai/sdk@1.21.0'

const client = new Anthropic() // ANTHROPIC_API_KEY

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const str = { type: ['string', 'null'] }
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['ok', 'title', 'date', 'end_date', 'all_day', 'time', 'end_time', 'category', 'location', 'memo', 'attendees', 'share_room', 'question'],
  properties: {
    ok: { type: 'boolean', description: '일정으로 이해했으면 true' },
    title: { type: 'string', description: '짧은 일정 제목 (예: 계측1팀 현장 회의)' },
    date: { type: 'string', description: '시작 날짜 YYYY-MM-DD' },
    end_date: { ...str, description: '여러 날 일정일 때만 마지막 날 YYYY-MM-DD' },
    all_day: { type: 'boolean' },
    time: { ...str, description: '시작 시각 HH:MM (24시간)' },
    end_time: { ...str, description: '끝 시각 HH:MM' },
    category: { ...str, description: '업무 분류 목록 중 정확한 이름 하나, 맞는 게 없으면 null' },
    location: str,
    memo: { ...str, description: '제목에 안 들어간 준비물·연락처 등' },
    attendees: { type: 'array', items: { type: 'string' }, description: '직원 목록에 있는 정확한 이름들' },
    share_room: { ...str, description: '공유하라고 한 채팅방 목록 중 정확한 이름' },
    question: { ...str, description: '애매해서 확인이 필요한 점을 한 문장으로, 없으면 null' }
  }
}

const list = (a: unknown, n: number) => (Array.isArray(a) ? a.slice(0, n).map((x) => String(x).slice(0, 60)) : [])

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  let body: Record<string, unknown>
  try { body = await req.json() } catch { return json({ error: '잘못된 요청' }, 400) }
  const text = String(body.text || '').trim().slice(0, 500)
  if (!text) return json({ error: '내용이 비어 있어요' }, 400)

  // 한국 시간 기준 오늘
  const now = new Date(Date.now() + 9 * 3600 * 1000)
  const today = now.toISOString().slice(0, 10)
  const wd = '일월화수목금토'[now.getUTCDay()]
  const hhmm = now.toISOString().slice(11, 16)

  const system = `너는 회사 메신저 '큐엠톡'의 캘린더 도우미다. 직원이 말한 한 문장을 일정 하나로 바꾼다.
규칙:
- 날짜는 한국 시간 기준으로 계산한다. "내일", "다음 주 화요일", "모레" 등. "다음 주 X요일"은 다음 주(월~일)의 X요일.
- 시각이 없으면 all_day=true, time/end_time=null. "오전/오후" 없이 1~6시면 오후로 본다.
- 시작 시각만 있으면 end_time 은 1시간 뒤.
- category 는 주어진 업무 분류 이름 중 가장 맞는 것 하나 (회의, 현장, 점검 등 뜻으로 고른다). 없으면 null.
- attendees 는 주어진 직원 이름만 쓴다. 부서 전체를 말하면("계측1팀 다 같이", "계측1팀 전원") 그 부서 사람을 모두 넣는다. 부서 이름이 그냥 회의 주제로만 나오면 넣지 않는다.
- share_room 은 "~방에 공유/올려" 처럼 직접 말한 경우에만, 주어진 방 이름 중에서 고른다.
- "잡아줘", "등록해줘" 같은 말은 제목에 넣지 않는다.
- 일정이 아닌 말이면 ok=false 로 하고 question 에 이유를 짧게 쓴다.`

  const ctx = `오늘: ${today} (${wd}요일) ${hhmm}
업무 분류: ${list(body.categories, 50).join(', ') || '(없음)'}
직원(이름/부서): ${list(body.people, 300).join(', ') || '(없음)'}
채팅방: ${list(body.rooms, 100).join(', ') || '(없음)'}

직원이 한 말: ${text}`

  try {
    const res = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      system,
      messages: [{ role: 'user', content: ctx }]
    } as Anthropic.Beta.MessageCreateParamsNonStreaming)
    if (res.stop_reason === 'refusal') return json({ error: 'AI가 이 내용은 처리하지 않았어요' }, 422)
    const block = res.content.find((b) => b.type === 'text')
    if (!block || block.type !== 'text') return json({ error: 'AI 응답이 비어 있어요' }, 502)
    return json({ event: JSON.parse(block.text) })
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return json({ error: 'AI 키가 설정되지 않았거나 잘못됐어요' }, 500)
    if (e instanceof Anthropic.RateLimitError) return json({ error: '잠시 후 다시 해 주세요' }, 429)
    if (e instanceof Anthropic.APIError) return json({ error: `AI 오류 (${e.status})` }, 502)
    return json({ error: 'AI 처리 중 오류' }, 500)
  }
})
