-- 010: 직원 집 위치 (휴대폰 앱 복귀하기 > 집, 동료 내려 줄 때 다른 직원 집도 고를 수 있다)
-- 값은 JSON 글자: {"name":"주소 또는 '저장한 위치'","lat":..,"lng":..}
-- 본인은 profiles 자기 줄을 바꿀 수 있으니(기존 정책) 따로 권한은 필요 없다. 직원끼리 서로 보인다.
alter table public.profiles add column if not exists home text;
