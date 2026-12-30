// 오늘의 꿀팁(tips/tips.json)을 지난 꿀팁 모음(tips/history.json)에 날짜별로 쌓는다. 같은 날짜는 새 것으로 바꾼다.
// main 의 tips.json 이 바뀔 때마다 .github/workflows/tips-history.yml 이 돌린다
import { readFileSync, writeFileSync } from 'node:fs'

const KEEP = 180 // 최근 180일치만 남긴다 (휴대폰이 받는 파일이라 너무 커지지 않게)
const file = (n) => new URL(`../tips/${n}`, import.meta.url)
const { date, mobile, pc } = JSON.parse(readFileSync(file('tips.json'), 'utf8'))
if (!/^\d{4}-\d\d-\d\d$/.test(date) || !Array.isArray(mobile) || !Array.isArray(pc)) throw new Error('tips.json 형식이 달라요')
let days = []
try { days = JSON.parse(readFileSync(file('history.json'), 'utf8')).days } catch (e) { if (e.code !== 'ENOENT') throw e }
days = [{ date, mobile, pc }, ...days.filter((d) => d.date !== date)].sort((a, b) => b.date.localeCompare(a.date)).slice(0, KEEP)
writeFileSync(file('history.json'), JSON.stringify({ days }, null, 1) + '\n')
console.log(`${date} 저장, 모두 ${days.length}일`)
