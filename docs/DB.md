# 업무톡 DB 구조 (PC 앱과 안드로이드 앱 공통)

Supabase 프로젝트 하나를 같이 쓴다. 스키마를 바꿀 때는 `supabase/migrations/NNN_*.sql` 로 추가하고, 예전 앱이 깨지지 않게 열만 추가한다.

| 순서 | 파일 | 내용 |
|---|---|---|
| 1 | `supabase/schema.sql` | profiles, rooms, events, messages, tasks, 권한, 이메일 자동 확인 |
| 2 | `supabase/migrations/002_rooms.sql` | 방 종류, room_members, 읽음 기록, 공지 고정, 프로필 사진, 일정 분류 |
| 3 | `supabase/migrations/003_messages.sql` | 답장, 수정, 파일·사진, 이모지 반응 |
| 6 | `supabase/migrations/006_gcal.sql` | 구글 캘린더 연결 (iCal 비공개 주소를 DB 가 받아 옴, http 확장) |
| 9 | `supabase/migrations/009_duty.sql` | 당번 (커피·재활용 등 순번 명단과 알림 시각) |
| 23 | `supabase/migrations/023_points.sql` | 활용 포인트 (고마워요, 당번 완료, 월별 순위, 포상 설정). 앱에서는 안 씀 |
| 25 | `supabase/migrations/025_password_requests.sql` | 비밀번호 찾기 요청 (로그인 화면 → 관리자) |
| 26 | `supabase/migrations/026_change_password.sql` | 임시 비밀번호 표시, 직원이 비밀번호 직접 바꾸기 |
| 27 | `supabase/migrations/027_ios_push.sql` | 아이폰 푸시: push_tokens 에 platform·muted, 앱 아이콘 숫자 `push_badges` |
| 28 | `supabase/migrations/028_commute.sql` | 출퇴근 기록, 회사·현장, 주소 찾기 |
| 29 | `supabase/migrations/029_commute_kind.sql` | 출퇴근 장소를 회사·현장으로 구분 |
| 30 | `supabase/migrations/030_signup_approval.sql` | 가입 승인: `approvals`, 모든 표의 "approved only" 정책, 요청 검사 `check_request` |
| 31 | `supabase/migrations/031_history.sql` | 승인 뒤 대화만 보기(`approvals.history_from`), 대화 찾기 `search_messages` |
| 33 | `supabase/migrations/033_room_rules.sql` | 방 권한 규칙: 방장, 초대, 글·방 지우기. 고칠 수 있는 열 제한 |
| 34 | `supabase/migrations/034_reset_logout.sql` | 비밀번호를 초기화하면 그 사람의 모든 기기 로그아웃: `session_alive()` |
| 35 | `supabase/migrations/035_staff_channels_files.sql` | 직원 전용 실시간 채널, 채팅 파일 여는 권한 |
| 7 | `supabase/migrations/007_admin.sql` | 관리자(`admins`), 가입자 관리 함수 `admin_*` |

## 로그인
이메일 대신 이름. `src/config.js` 의 `nameToEmail(name)` 으로 `u<이름 UTF-8 hex>@qm.local` 을 만들어 Supabase 이메일 로그인에 쓴다.
부서는 `profiles.color` 에 부서 색으로 저장되고 `DEPTS` 표로 이름을 찾는다. 부서 색이 없는 프로필(테스트 계정)은 목록에서 숨긴다.

## 가입 승인 (030)
- `approvals(user_id, approved_at, approved_by)`: `approved_at` 이 있어야 직원이다. 030 을 실행할 때 있던 사람은 모두 승인됐고, 그 뒤 가입한 사람은 관리자를 기다린다.
- 승인 전에는 서버가 막는다: 모든 표의 restrictive 정책 "approved only"(실시간도 따른다), `storage.objects` 같은 이름의 정책(파일 목록), 모든 API 요청 전에 도는 `check_request()`(`pgrst.db_pre_request`). 승인 전에 부를 수 있는 것은 `check_request` 안에 적은 것뿐이다.
- **새 표를 만들면** 030 의 3)번 do 블록을 다시 실행해 "approved only" 를 붙인다.
- 앱: `my_approval()` → ok | wait | none (`src/approval.jsx`). 관리자: `pending_signups()`, `admin_approve_signup(uid, new_color)`, `admin_reject_signup(uid)`(가입을 지움, 승인된 사람은 거부).
- 가입하면 트리거가 푸시 함수에 `{ signup }` 을 보내 관리자 휴대폰에 알린다.

## 지난 대화와 찾기 (031)
- `approvals.history_from`: 이 시각 뒤의 대화만 보인다. 비어 있으면 모두(030 을 실행할 때 있던 직원). 승인되면 트리거가 승인 시각을 넣고, 승인 전에는 infinity 다.
- 서버가 막는다: `messages` 의 restrictive 정책 "since approval" (실시간, 반응, 안 읽은 수도 따른다). 공지방(`type = 'notice'`) 글은 승인 전 것도 보인다.
- `messages` 를 security definer 함수로 읽을 때는 이 정책이 걸리지 않는다. 직원에게 글을 돌려주는 함수라면 `my_history_from()` 을 직접 지킬 것.
- `search_messages(p_q, p_room, p_before, p_limit)`: 한 방에서 글·파일 이름·보낸 사람 찾기. 모든 방을 한 번에 찾는 기능은 준석의 요청으로 넣지 않았다.
- 앱: `src/history.js`. 방을 열면 300개, 위로 올리면 100개씩. 한 번에 그리는 글은 600개까지.

## 방 권한 (033)
- 일반 직원은 현장방·팀방의 방장(만든 사람)만 될 수 있다. 공지방·전체방은 관리자(`is_manager()`)가 관리한다.
- 남의 글 지우기는 `is_manager()` 만. 방 지우기는 현장방·팀방의 방장과 `is_manager()`, 공지방·전체방은 `is_manager()` 만. 1:1 방은 아무도 못 지운다.
- 앱이 고칠 수 있는 열: `rooms(name, description, pinned_message_id)`, `room_members(last_read_at)`, `messages(body, edited_at)`. 새로 고칠 열이 생기면 `grant update (열)` 을 더할 것. 안 하면 403 이 난다.
- `room_members.role` 은 트리거 `room_member_guard` 가 정한다. 이미 쓰는 1:1 방에는 아무도 더 못 넣는다.

## 파일 열기와 직원 전용 채널 (035, 0.9.31)
- DB 의 파일 주소(`file_url`, `tasks.files`, `task_logs.meta.files`, `site_photos.url`)는 전처럼 원래 주소를 저장한다. 화면에 보이거나 받을 때는 `src/fileurl.js` 의 `openable(url)`·`useFile(url)`(사진 `Thumb`, 링크 `FileLink`)로 6시간짜리 임시 주소를 받아서 연다. 원래 주소를 `img`·`a`·`fetch` 에 바로 넣지 말 것.
- 임시 주소는 `storage.objects` 의 select 정책을 통과해야 나온다. 새 직원은 승인 뒤에 올라온 파일과, 지금 볼 수 있는 글·업무에 붙은 파일(`file_shown_to_me`)을 연다. 파일 주소를 저장하는 곳을 새로 만들면 이 함수에도 넣는다.
- 부르기는 `staff-calls`, 접속 중 표시는 `staff-online` 채널(private, 승인된 직원만. `src/staffch.js`). 예전 앱과 이어지게 예전 채널 `qm-calls`·`online` 도 같이 쓰되 내용은 싣지 않는다. `app_settings` 의 `old_channels` 가 `off` 면 예전 채널을 쓰지 않는다.

## 채팅방
- `rooms.type`: `notice` 공지(모두 읽기, 관리자·경영지원부만 쓰기) / `open` 전체방 / `project` 프로젝트·현장(멤버만) / `dm` 1:1(두 명)
- `rooms.description`, `rooms.pinned_message_id` (상단 고정 메시지)
- `room_members(room_id, user_id, role 'owner'|'member', last_read_at)`
  - 방을 볼 때 내 `last_read_at` 을 now() 로 갱신
  - 공지·전체방은 로그인 시 자동으로 멤버 행을 만든다 (안 읽은 수 계산용)
  - 1:1 방은 두 사람 모두 role 'owner', 이름은 상대방 이름으로 표시
- `rpc('unread_counts')` → `[{room_id, n}]` 내 방별 안 읽은 수
- 읽음 숫자: 메시지 created_at 보다 last_read_at 이 이른 멤버 수
- 실시간: messages, rooms, room_members, events, tasks, profiles 가 supabase_realtime 에 들어 있다

## 프로필 사진과 접속 중 표시
- `profiles.avatar_url` (공개 주소). 파일은 Storage 버킷 `avatars` 의 `<user id>/<시각>.jpg` 에 올린다 (256px 정사각형 JPEG 로 줄여서).
- 접속 중 목록은 DB 가 아니라 Supabase Realtime Presence: 채널 `staff-online`(0.9.30 까지는 `online`), `track({ user_id, at })`. 같은 채널을 쓰면 PC와 휴대폰이 서로 보인다.

## 캘린더
- `event_categories(id, name, color, created_by)`: 직원 누구나 분류를 추가. 만든 사람·경영지원부가 수정/삭제.
- `events` 추가 열: `category_id`, `end_date`(여러 날 일정), `end_time`, `location`, `attendees uuid[]`(참석자), `room_id`(공유한 방)
- 일정 색은 분류 색을 쓰고, 분류가 없으면 예전처럼 `events.color`. 새 일정도 `color` 에 분류 색을 같이 저장해서 예전 앱에서도 색이 보이게 한다.

## 구글 캘린더 연결 (006)
- `calendar_feeds(id, name, color, shared, created_by)`: 연결한 구글 캘린더. `shared` 면 모두에게, 아니면 만든 사람만 보인다.
- 비공개 iCal 주소와 받아 둔 내용은 `calendar_feed_sources` 에만 있고 직원은 직접 읽을 수 없다.
- `rpc('add_calendar_feed', { p_name, p_color, p_url, p_shared })`: 주소를 한 번 받아 보고 저장. 구글 캘린더 iCal 주소만 받는다.
- `rpc('calendar_feed_ics', { p_feed })`: iCal 글. 5분 안에 받은 게 있으면 그걸 준다. 앱은 10분마다 다시 부른다.
- 앱(`src/gcal.js`)이 iCal 을 일정 모양으로 펼쳐(반복 일정 포함, 지난 6개월 ~ 앞으로 13개월) 캘린더에 겹쳐 보인다. DB events 에는 넣지 않고, 큐엠톡에서 수정할 수 없다. 일정 `category_id` 는 `gcal:<feed id>`.

## 메시지 (003)
- `messages.reply_to`(답장 대상 id), `edited_at`(수정 시각), `file_url/file_name/file_size/file_type`
- 파일은 Storage 버킷 `files` 의 `<user id>/<시각>-<파일이름>` (공개 주소, 50MB 까지). 사진(file_type image/*)은 미리보기. 휴대폰도 0.9.22 부터 사진을 줄이지 않고 원본으로 올린다 (HEIC 만 JPEG 로)
- `message_reactions(message_id, user_id, emoji)` 이모지 반응. 실시간 DELETE 도 old 행 전체가 온다 (replica identity full)
- 멘션은 본문에 `@이름` 그대로. 받는 쪽이 자기 이름이 있는지 보고 알림

## 업데이트 방식 (PC)
- 화면만 바뀐 경우: 릴리스의 `ui.html`(화면 한 파일)·`ui.json` 을 앱이 3분마다 확인해서, 안 쓰는 순간 화면만 다시 불러온다. 재설치·재시작 없음.
- `electron/` 을 바꾼 경우: `electron/main.cjs` 의 `SHELL_API` 를 1 올린다. 그러면 예전 껍데기는 새 화면을 받지 않고, 프로그램 자동 업데이트(조용히 설치 후 다시 실행)로 넘어간다.

## 업데이트 안내 창
- 새 버전을 낼 때 `src/changelog.js` 맨 위에 `{ version, items }` 를 추가한다 (package.json version 과 같게, 직원이 읽기 쉬운 말로).
- 앱은 마지막으로 본 버전(localStorage `qm-seen-version`) 이후의 안내를 한 번 보여준다.

## 관리자 (007)
- `admins(user_id)`: 관리자 명단. 직원은 읽기만, 바꾸기는 `admin_set_admin(uid, make)` 으로만 (마지막 관리자는 해제 불가).
- `is_manager()` 는 관리자도 참: 관리자는 경영지원부 권한을 같이 가진다. 앱의 `isManager` 도 같다.
- 관리자 전용 함수: `admin_users()` 목록(가입일·마지막 로그인·정지), `admin_set_profile(uid, new_name, new_color)` 표시 이름·부서, `admin_reset_password(uid, new_password)`, `admin_set_banned(uid, ban)` 사용 정지(`auth.users.banned_until`), `admin_delete_user(uid)` 계정 삭제(메시지도 지워짐).
- 화면: `src/AdminDialog.jsx` (PC 왼쪽 아래 '가입자 관리', 휴대폰 더보기 > 가입자 관리).
- 비밀번호 찾기(025): 로그인 화면이 `request_password_reset(p_name)` 을 로그인 없이 부른다. 가입된 이름인지 알려 주지 않고, 한 사람에 열린 요청 하나·회사 전체 1시간 20개까지. `password_requests` 는 관리자만 읽는다. `admin_reset_password` 가 요청을 처리됨으로 바꾸고, `admin_dismiss_password_request(rid)` 는 지우기만 한다.
- 비밀번호 바꾸기(026): `change_my_password(p_current, p_new)` 가 지금 비밀번호를 확인하고 바꾼다 (결과 글자: ok, wrong, many, short, long, same. 10분에 5번 틀리면 many). `admin_reset_password` 는 `password_state.temp_set_at` 을 남기고, 그 뒤에 새로 로그인한 기기에서 `my_password_is_temp()` 가 참이면 앱이 새 비밀번호 화면(`src/NewPassword.jsx`)을 띄운다.
- 초기화하면 로그아웃(034): `admin_reset_password` 가 `auth.sessions` 와 `push_tokens` 를 지운다(관리자가 자기 것을 바꾸면 지금 기기는 남긴다). 로그인 기록이 없는 요청은 `check_request` 가 401 `PT401` 로 막고 `is_approved()` 도 거짓이 된다. 앱은 `src/supabase.js` 가 PT401 을 보고 로그인 화면으로 간다. `is_approved`·`check_request` 를 고칠 때 `session_alive()` 를 빼지 말 것.
- 전화번호(008, `profiles.phone`)가 있으면 가입자 관리에서 `admin_set_phone(uid, new_phone)` 으로 바꾼다. 008 이 없으면 번호 칸을 숨긴다.

## 당번 (009)
- `duty_types(id, name, emoji, members uuid[] 순번, times text[] 알림 시각(기본 09:00·13:00·17:00), cycle 'day'|'week', start_date, start_index, sort)`
- 오늘 당번은 앱이 계산한다 (`src/duty.js` `dutyOn`): `start_date` 의 당번이 `members[start_index]`, 평일(주말·공휴일 제외)마다 또는 주마다 다음 사람. 주말·공휴일은 당번 없음.
- 명단·순서를 바꾸거나 "오늘 당번"을 누르면 시작점을 오늘로 다시 잡는다.
- 직원은 읽기만, 쓰기는 `is_manager()` (경영지원부, 007 이후 관리자 포함).
- 알림: 당번인 사람 기기에서만. 휴대폰은 2주치를 예약 알림으로, PC 는 켜져 있는 동안.

## 업무 상황 기록 첨부
- 상황 기록의 첨부는 `task_logs.meta.files` = `[{url, name, type, size}]` (`tasks.files` 와 같은 모양, 파일은 `files` 버킷). 표는 바꾸지 않았다.

## 결재 요청
- 새 표 없이 `tasks` 를 쓴다. `title` 마지막 상태 줄에 `p=1` 이 있으면 결재 요청이고, `assignee` 가 결재자다.
- 승인 = `done` + `a`·`c`, 반려 = `r` (이유는 `task_logs` 의 kind `ap_no`), 다시 요청 = `r` 지우기.
- 결재 중에는 `z=0` 을 붙여 둔다. 자동 실패(017·024)가 `z` 있는 업무를 건너뛰므로 결재자에게 실패가 붙지 않는다.

## 쉬는 날 (024)
- 업무 기간은 토·일·공휴일을 빼고 센다: 기본 마감(1일·3일), 남은·지난 시간, 마감 알림, 자동 실패(기한 뒤 근무일 24시간). 긴급 업무와 마감일을 쉬는 날로 고른 업무는 마감 전까지 실제 시간으로 센다.
- 앱은 `src/holidays.js` (`isWorkday`, `plusWorkdays`, `workMs`), 서버는 `holidays(day, name)` 표와 `_work_between(from, to)`. 새해 공휴일은 두 곳에 같이 추가한다.

## 활용 포인트 (023) — 0.8.99 에서 앱 화면을 뺐다
서버의 표·함수·예약(points-close)과 기록은 남아 있지만 앱에서는 쓰지 않는다.
- `rpc('points_rank', { p_month })`: 그달 전체 순위와 항목별 점수. 직원 모두 본다. 점수 규칙은 `_points_calc`.
- `kudos(from_user, to_user, reason)`: 고마워요. 한 주(월~일) 3번까지는 서버 트리거가 막는다.
- `duty_done(duty_id, day, user_id)`: 당번 완료. 당번마다 하루 한 명, 오늘 날짜만.
- `points_months`: 매달 1일 오전 9시 15분에 지난달 점수를 굳혀 둔 표. 굳은 달은 `points_rank` 가 이 표에서 읽는다.
- `app_settings` 의 `points_season` = `{"start":"2027-01-01","months":3,"prizes":[50000,30000],"exclude":["<순위에서 빼는 사람 id>"]}`. 기간·상금을 바꾸려면 이 값만 고친다.
- 실패 포인트(018)와 섞지 않는다.

## 출퇴근 (028, 029)
- `work_places(kind, name, address, lat, lng, radius)`: 회사(`office`)·현장(`site`). 모두 읽고, 추가·삭제는 `is_manager()`. 반경은 200m.
- `commutes(user_id, work_date, in_at, in_place, out_at, out_place)`: 한 사람 하루 한 줄. 본인과 `is_manager()` 만 읽는다. 쓰기는 `commute_punch(p_kind, p_lat, p_lng, p_acc)` 로만 하고, 반경 안인지 서버가 계산한다. 좌표는 저장하지 않는다.
- 밤샘 근무: 20시간 안에 출근한 줄에 퇴근을 붙인다. `work_date` 는 출근한 날(한국 시간).
- `find_address(p_query)`: 카카오 주소 검색을 서버가 대신 부른다. 032 부터 승인받은 직원 모두 쓴다 (대화 속 주소 [안내하기]). 키는 `server_keys` 에 있고 앱에서는 읽을 수 없다. 관리자가 `set_kakao_key` 로 넣는다.
- CSV 는 `src/commutecsv.js`: 날짜, 이름, 부서, 출근 시각, 출근 장소, 퇴근 시각, 퇴근 장소. 누른 기록이 있는 줄만. 엑셀은 한 해를 한 파일로, 같은 칸을 달마다 시트로 나눈다.
