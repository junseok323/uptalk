// 링크 미리보기: 채팅에 보낸 링크(네이버지도·카카오내비·유튜브·뉴스 등)의 제목·설명·대표 사진을 읽어 준다
// 브라우저·앱은 다른 사이트 페이지를 직접 읽을 수 없어서(CORS) 여기서 대신 읽는다
// 앱의 공개 키(publishable)로 부른다 (JWT 확인 켬). 사내 주소·내부망 주소는 읽지 않는다
// 배포: supabase functions deploy og   (또는 대시보드 Edge Functions 에서 이름 og 로 만들고 이 코드를 붙여 넣기)
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
}
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=86400' } })

// 내부망·로컬 주소 막기 (주소에 이름 대신 IP 를 쓴 경우)
const privateHost = (h: string) =>
  /^(localhost|.*\.local|.*\.internal)$/i.test(h) ||
  /^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) ||
  /^\[?(::1|fc|fd|fe80)/i.test(h)

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" }
const unent = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e.toLowerCase()] ?? m)
const clean = (s?: string | null, n = 200) => (s ? unent(s).replace(/\s+/g, ' ').trim().slice(0, n) : '')

function metas(html: string) {
  const out: Record<string, string> = {}
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const attr = (name: string) => tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'))
    const k = attr('property') ?? attr('name') ?? attr('itemprop')
    const v = attr('content')
    if (!k || !v) continue
    const key = (k[2] ?? k[3] ?? k[4]).toLowerCase()
    if (!(key in out)) out[key] = v[2] ?? v[3] ?? v[4]
  }
  return out
}

async function readHtml(res: Response, limit = 400_000) {
  const reader = res.body?.getReader()
  if (!reader) return ''
  const chunks: Uint8Array[] = []
  let size = 0
  while (size < limit) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value); size += value.length
    // 머리말(<head>)만 있으면 된다
    if (new TextDecoder().decode(value).includes('</head>')) break
  }
  reader.cancel().catch(() => {})
  const buf = new Uint8Array(size); let o = 0
  for (const c of chunks) { buf.set(c, o); o += c.length }
  // 글자 인코딩: 헤더 → <meta charset> → utf-8 (옛 한국 사이트는 euc-kr)
  const ascii = new TextDecoder('latin1').decode(buf.slice(0, 4000))
  let cs = (res.headers.get('content-type')?.match(/charset=([\w-]+)/i)?.[1] ?? ascii.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] ?? 'utf-8').toLowerCase()
  if (cs === 'ks_c_5601-1987' || cs === 'cp949') cs = 'euc-kr'
  try { return new TextDecoder(cs).decode(buf) } catch { return new TextDecoder().decode(buf) }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  let url: URL
  try {
    const body = await req.json()
    url = new URL(String(body?.url ?? ''))
  } catch { return json({ error: 'bad url' }, 400) }
  if (!/^https?:$/.test(url.protocol) || privateHost(url.hostname)) return json({ error: 'bad url' }, 400)

  try {
    // 유튜브는 서버에서 읽으면 로봇 확인 화면이 나와서 공식 oEmbed 로 제목·첫 화면을 받는다
    if (/(^|\.)(youtube\.com|youtu\.be)$/i.test(url.hostname)) {
      const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url.href)}`, { signal: AbortSignal.timeout(7000) })
      if (r.ok) {
        const o = await r.json()
        return json({ url: url.href, title: clean(o.title, 120), desc: clean(o.author_name, 80), image: /^https:/.test(o.thumbnail_url ?? '') ? o.thumbnail_url : '', site: 'YouTube' })
      }
    }
    // 짧은 주소(naver.me 등)는 따라간다. 사이트 대부분이 미리보기 봇에게 제목·사진을 준다
    const res = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(7000),
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; facebookexternalhit/1.1; QMTalk link preview)',
        'Accept': 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
        'Accept-Language': 'ko-KR,ko;q=0.9,en;q=0.5'
      }
    })
    const final = new URL(res.url || url.href)
    if (privateHost(final.hostname)) return json({ error: 'bad url' }, 400)
    const type = res.headers.get('content-type') ?? ''
    if (type.startsWith('image/')) { res.body?.cancel(); return json({ url: final.href, site: final.hostname, image: final.href }) }
    if (!type.includes('html')) { res.body?.cancel(); return json({ url: final.href, site: final.hostname }) }
    const html = await readHtml(res)
    const m = metas(html)
    const abs = (u?: string) => { try { return u ? new URL(unent(u), final).href : '' } catch { return '' } }
    // 로봇 확인 화면 같은 엉뚱한 페이지로 넘어갔으면 미리보기 없이
    if (/\/sorry\/|captcha|challenge/i.test(final.pathname)) return json({ url: final.href })
    const title = clean(m['og:title'] ?? m['twitter:title'] ?? html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1], 120)
    const desc = clean(m['og:description'] ?? m['twitter:description'] ?? m['description'], 200)
    const image = abs(m['og:image'] ?? m['og:image:url'] ?? m['twitter:image'] ?? m['twitter:image:src'] ?? m['image'])
    const site = clean(m['og:site_name'], 60) || final.hostname.replace(/^www\./, '')
    return json({ url: final.href, title, desc, image: /^https:/.test(image) ? image : '', site })
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 502)
  }
})
