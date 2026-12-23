// TestFlight 에 올라간 아이폰 빌드를 '직원' 외부 그룹에 넣고 베타 심사에 제출한다 (.github/workflows/ios.yml 이 부른다)
// 필요한 환경 변수: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8 (App Store Connect API 키), BUILD_NUMBER, VERSION
// 같은 버전의 두 번째 빌드부터는 보통 심사 없이 바로 직원에게 열린다.
import { createPrivateKey, sign } from 'node:crypto'

const APP_ID = '6848586979' // App Store Connect 의 큐엠톡
const GROUP = '직원' // 공개 링크가 걸린 외부 테스트 그룹
const { ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8, BUILD_NUMBER, VERSION } = process.env

let pem = ASC_KEY_P8.trim()
if (!pem.includes('BEGIN PRIVATE KEY')) pem = `-----BEGIN PRIVATE KEY-----\n${pem.replace(/\s+/g, '').match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----`
const key = createPrivateKey(pem)
const b64 = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url')
function token() {
  const now = Math.floor(Date.now() / 1000)
  const body = `${b64({ alg: 'ES256', kid: ASC_KEY_ID, typ: 'JWT' })}.${b64({ iss: ASC_ISSUER_ID, iat: now, exp: now + 1100, aud: 'appstoreconnect-v1' })}`
  return `${body}.${sign('sha256', Buffer.from(body), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`
}
async function api(path, init = {}) {
  const r = await fetch(`https://api.appstoreconnect.apple.com${path}`, {
    ...init, headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json', ...(init.headers || {}) }
  })
  const text = await r.text()
  if (!r.ok) throw Object.assign(new Error(`${init.method || 'GET'} ${path} -> ${r.status} ${text}`), { status: r.status, text })
  return text ? JSON.parse(text) : null
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// 1) 업로드한 빌드가 처리될 때까지 기다린다 (보통 5~20분)
let build
for (let i = 0; i < 60; i++) {
  const q = new URLSearchParams({ 'filter[app]': APP_ID, 'filter[version]': BUILD_NUMBER, 'filter[preReleaseVersion.version]': VERSION, limit: '1' })
  build = (await api(`/v1/builds?${q}`)).data[0]
  const state = build?.attributes?.processingState
  console.log(`빌드 ${VERSION} (${BUILD_NUMBER}): ${state || '아직 안 보임'}`)
  if (state === 'VALID') break
  if (state === 'FAILED' || state === 'INVALID') throw new Error(`빌드 처리 실패: ${state}`)
  await sleep(60_000)
}
if (build?.attributes?.processingState !== 'VALID') throw new Error('60분이 지나도 빌드 처리가 끝나지 않았어요')

// 2) '직원' 그룹에 넣는다
const groups = (await api(`/v1/apps/${APP_ID}/betaGroups?limit=50`)).data
const group = groups.find((g) => g.attributes.name === GROUP)
if (!group) throw new Error(`'${GROUP}' 테스트 그룹이 없어요`)
await api(`/v1/betaGroups/${group.id}/relationships/builds`, { method: 'POST', body: JSON.stringify({ data: [{ type: 'builds', id: build.id }] }) })
console.log(`'${GROUP}' 그룹에 넣었어요`)

// 3) 베타 심사에 제출 (이미 제출됐거나 심사가 필요 없으면 넘어간다)
try {
  await api('/v1/betaAppReviewSubmissions', { method: 'POST', body: JSON.stringify({ data: { type: 'betaAppReviewSubmissions', relationships: { build: { data: { type: 'builds', id: build.id } } } } }) })
  console.log('베타 심사에 제출했어요. 통과하면 공개 링크로 직원에게 열려요.')
} catch (e) {
  if (e.status === 409 || e.status === 422) console.log(`심사 제출은 넘어가요: ${e.text}`)
  else throw e
}
