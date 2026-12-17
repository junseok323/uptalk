-- 구글 캘린더 연결 (계속 가져오기)
-- 구글 캘린더의 "iCal 형식의 비공개 주소"를 등록해 두면, 서버가 그 주소에서 일정을 받아 앱에 보여 준다.
-- 구글 주소는 브라우저·앱에서 바로 받을 수 없어서(CORS) DB 가 대신 받는다 (http 확장).
-- 비공개 주소는 다른 직원이 볼 수 없게 따로 둔 표(calendar_feed_sources)에만 저장한다.

create extension if not exists http with schema extensions;

-- 1) 연결한 캘린더 목록 (이름·색·공개 여부만. 누구나 읽기)
create table if not exists public.calendar_feeds (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40),
  color text not null default '#2f6fed',
  shared boolean not null default false,   -- true: 회사 모두에게 보임, false: 나만
  created_by uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.calendar_feeds enable row level security;
drop policy if exists "read feeds" on public.calendar_feeds;
create policy "read feeds" on public.calendar_feeds for select to authenticated
  using (shared or created_by = auth.uid());
drop policy if exists "edit own feeds" on public.calendar_feeds;
create policy "edit own feeds" on public.calendar_feeds for update to authenticated
  using (created_by = auth.uid()) with check (created_by = auth.uid());
drop policy if exists "delete own feeds" on public.calendar_feeds;
create policy "delete own feeds" on public.calendar_feeds for delete to authenticated
  using (created_by = auth.uid());
grant select, update, delete on public.calendar_feeds to authenticated;

-- 2) 비공개 주소와 받아 둔 내용 (직원은 직접 읽을 수 없음. 아래 함수로만)
create table if not exists public.calendar_feed_sources (
  feed_id uuid primary key references public.calendar_feeds(id) on delete cascade,
  url text not null,
  ics text,
  fetched_at timestamptz
);
alter table public.calendar_feed_sources enable row level security;
revoke all on public.calendar_feed_sources from anon, authenticated;

-- 주소에서 iCal 내용을 받는다. 구글 캘린더 주소만 허용 (다른 서버로 요청을 보내는 데 쓰이지 않게)
create or replace function public._gcal_fetch(p_url text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare r extensions.http_response;
begin
  if p_url !~ '^https://calendar\.google\.com/calendar/ical/[^/?#]+/[^/?#]+/basic\.ics$' then
    raise exception '구글 캘린더의 iCal 주소가 아니에요';
  end if;
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT', '20');
  r := extensions.http_get(p_url);
  if r.status <> 200 or left(ltrim(r.content), 15) <> 'BEGIN:VCALENDAR' then
    return null;
  end if;
  return r.content;
end $$;
revoke all on function public._gcal_fetch(text) from public, anon, authenticated;

-- 캘린더 연결: 주소를 한 번 받아 보고, 되면 저장한다
create or replace function public.add_calendar_feed(p_name text, p_color text, p_url text, p_shared boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_url text := regexp_replace(trim(p_url), '^webcal://', 'https://');
declare v_ics text; v_id uuid;
begin
  if auth.uid() is null then raise exception '로그인이 필요해요'; end if;
  v_ics := public._gcal_fetch(v_url);
  if v_ics is null then raise exception '이 주소에서 일정을 받지 못했어요. 주소를 다시 확인해 주세요'; end if;
  insert into public.calendar_feeds (name, color, shared, created_by)
    values (left(coalesce(nullif(trim(p_name), ''), '구글 캘린더'), 40), coalesce(p_color, '#2f6fed'), coalesce(p_shared, false), auth.uid())
    returning id into v_id;
  insert into public.calendar_feed_sources (feed_id, url, ics, fetched_at) values (v_id, v_url, v_ics, now());
  return v_id;
end $$;
revoke all on function public.add_calendar_feed(text, text, text, boolean) from public, anon;
grant execute on function public.add_calendar_feed(text, text, text, boolean) to authenticated;

-- 캘린더 내용 읽기: 5분 안에 받은 게 있으면 그걸 주고, 아니면 구글에서 새로 받는다
create or replace function public.calendar_feed_ics(p_feed uuid) returns text
language plpgsql security definer set search_path = public as $$
declare s public.calendar_feed_sources; v_ics text;
begin
  if not exists (select 1 from public.calendar_feeds f where f.id = p_feed and (f.shared or f.created_by = auth.uid())) then
    return null;
  end if;
  select * into s from public.calendar_feed_sources where feed_id = p_feed;
  if s.feed_id is null then return null; end if;
  if s.ics is not null and s.fetched_at > now() - interval '5 minutes' then return s.ics; end if;
  begin
    v_ics := public._gcal_fetch(s.url);
  exception when others then v_ics := null;
  end;
  if v_ics is null then
    update public.calendar_feed_sources set fetched_at = now() where feed_id = p_feed; -- 실패해도 5분은 다시 시도하지 않는다
    return s.ics;
  end if;
  update public.calendar_feed_sources set ics = v_ics, fetched_at = now() where feed_id = p_feed;
  return v_ics;
end $$;
revoke all on function public.calendar_feed_ics(uuid) from public, anon;
grant execute on function public.calendar_feed_ics(uuid) to authenticated;
