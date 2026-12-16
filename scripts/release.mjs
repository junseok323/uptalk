// 새 버전 배포: 버전 숫자 올리기 → main 에 push → GitHub Actions 가 Windows 설치 파일을 만들어 Releases 에 올린다
// 사용법: npm run release            (0.1.0 -> 0.1.1)
//         npm run release -- minor   (0.1.0 -> 0.2.0)
import { execSync } from 'node:child_process'
const level = process.argv[2] || 'patch'
const run = (c) => execSync(c, { stdio: 'inherit' })
run(`npm version ${level} --no-git-tag-version`)
const v = JSON.parse((await import('node:fs')).readFileSync('package.json', 'utf8')).version
run('git add package.json package-lock.json')
run(`git commit -m "release v${v}"`)
run('git push')
console.log(`\nv${v} 빌드가 시작됐어요. 10분쯤 뒤 직원 PC에 업데이트 안내가 뜹니다.`)
