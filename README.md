# 업무톡

사내 업무 메신저입니다. 채팅, 캘린더, 업무 지시를 한 화면에서 합니다.
Windows 프로그램(Electron)으로 설치하고, 새 버전을 올리면 직원 PC가 알아서 업데이트됩니다.

## 구조

| 부분 | 도구 |
|---|---|
| 화면 | React + Vite (`src/`) |
| 데스크톱 프로그램, 트레이, 알림, 자동 업데이트 | Electron + electron-updater (`electron/`) |
| 로그인, DB, 실시간 채팅, 업데이트 파일 보관 | Supabase (`supabase/schema.sql`) |
| 설치 파일(.exe) 자동 빌드 | GitHub Actions (`.github/workflows/release.yml`) |

## 처음 한 번 설정

1. **Supabase**: supabase.com 에서 새 프로젝트를 만들고 SQL Editor 에 `supabase/schema.sql` 전체를 붙여넣어 실행합니다.
   Authentication > Sign In / Providers > Email 에서 "Confirm email" 을 끄면 직원이 메일 확인 없이 바로 가입할 수 있습니다.
2. **GitHub Secrets**: 이 저장소 Settings > Secrets and variables > Actions 에 세 개를 넣습니다.
   - `SUPABASE_URL` : Project URL (예: `https://abcd.supabase.co`)
   - `SUPABASE_ANON_KEY` : Publishable key (`sb_publishable_...`)
   - `SUPABASE_SECRET_KEY` : Secret key (`sb_secret_...`, 업데이트 파일 업로드용, 절대 다른 곳에 붙여넣지 마세요)
3. **첫 배포**: `npm run release` (또는 GitHub Actions 탭에서 "Run workflow").

## 직원 설치 주소

```
https://<프로젝트>.supabase.co/storage/v1/object/public/releases/uptalk-setup.exe
```

이 링크를 사내에 공유하면 됩니다. 코드 서명 인증서가 없으면 Windows가 "알 수 없는 게시자" 경고를 띄웁니다. "추가 정보 > 실행"을 누르면 설치됩니다.

## 업데이트 내보내기

```
npm run release          # 0.1.0 -> 0.1.1
npm run release -- minor # 0.1.0 -> 0.2.0
```

GitHub Actions 가 약 10분 동안 설치 파일을 만들어 올립니다. 직원 앱은 켤 때와 30분마다 새 버전을 확인하고,
받아두었다가 화면 위 "지금 재시작해서 업데이트" 버튼이나 다음 종료 때 설치합니다.

## 내 PC에서 개발

```
npm install
copy .env.example .env   # 값 채우기
npm run dev:app          # 업무톡 창이 뜨고, 코드를 고치면 바로 반영
```
