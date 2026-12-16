-- 002: 채팅방 종류, 멤버, 읽음 기록, 공지 고정
-- 기존 데이터와 기존 앱(0.2.0)은 그대로 동작한다. 여러 번 실행해도 안전하다.

-- 방 종류
--   notice  : 공지방. 모두 읽고, 경영지원부(또는 방을 만든 사람)만 쓴다
--   open    : 전체방. 모두 읽고 쓴다 (예전에 만든 방은 전부 이 종류)
--   project : 프로젝트·현장방. 초대된 멤버만
--   dm      : 1:1 개별 채팅. 두 사람만
alter table public.rooms add column if not exists type text not null default 'open';
alter table public.rooms drop constraint if exists rooms_type_check;
alter table public.rooms add constraint rooms_type_check check (type in ('notice','open','project','dm'));
alter table public.rooms add column if not exists description text;
alter table public.rooms add column if not exists pinned_message_id bigint references public.messages(id) on delete set null;
alter table public.rooms drop constraint if exists rooms_name_check;
alter table public.rooms add constraint rooms_name_check check (char_length(name) <= 40);
update public.rooms set type = 'notice' where name = '전체 공지' and type = 'open';

-- 방 멤버와 마지막으로 읽은 시각
create table if not exists public.room_members (
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','member')),
  last_read_at timestamptz not null default now(),
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id)
);
create index if not exists room_members_user_idx on public.room_members (user_id);

-- 권한 판단용 함수 (security definer: 정책 안에서 서로 부를 때 무한 반복을 막는다)
create or replace function public.is_manager() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and color = '#141414') -- 경영지원부
$$;

create or replace function public.is_room_member(r uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from room_members where room_id = r and user_id = auth.uid())
$$;

create or replace function public.is_room_owner(r uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from rooms where id = r and created_by = auth.uid())
      or exists (select 1 from room_members where room_id = r and user_id = auth.uid() and role = 'owner')
$$;

create or replace function public.can_see_room(r uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from rooms where id = r
    and (type in ('notice','open') or created_by = auth.uid() or public.is_room_member(r)))
$$;

create or replace function public.can_post(r uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from rooms where id = r and (
       type = 'open'
    or (type = 'notice' and (public.is_manager() or created_by = auth.uid()))
    or (type in ('project','dm') and (public.is_room_member(r) or created_by = auth.uid()))
  ))
$$;

-- 내 방별 안 읽은 메시지 수
create or replace function public.unread_counts() returns table (room_id uuid, n bigint)
language sql stable set search_path = public as $$
  select m.room_id, count(*)
  from messages m
  join room_members rm on rm.room_id = m.room_id and rm.user_id = auth.uid()
  where m.created_at > rm.last_read_at and m.user_id <> auth.uid()
  group by m.room_id
$$;

-- 정책 다시 만들기
alter table public.room_members enable row level security;

drop policy if exists "read rooms" on public.rooms;
drop policy if exists "create rooms" on public.rooms;
drop policy if exists "delete own rooms" on public.rooms;
drop policy if exists "update rooms" on public.rooms;
-- 방 자체의 열로 바로 판단한다 (함수로 rooms 를 다시 읽으면 방금 만든 방이 안 보여서 만들기가 실패함)
create policy "read rooms" on public.rooms for select to authenticated
  using (type in ('notice','open') or created_by = auth.uid() or public.is_room_member(id));
create policy "create rooms" on public.rooms for insert to authenticated
  with check (created_by = auth.uid() and (type <> 'notice' or public.is_manager()));
create policy "update rooms" on public.rooms for update to authenticated
  using (public.is_room_owner(id) or (type in ('notice','open') and public.is_manager()));
create policy "delete own rooms" on public.rooms for delete to authenticated
  using (public.is_room_owner(id) or (type in ('notice','open') and public.is_manager()));

drop policy if exists "read messages" on public.messages;
drop policy if exists "send messages" on public.messages;
create policy "read messages" on public.messages for select to authenticated using (public.can_see_room(room_id));
create policy "send messages" on public.messages for insert to authenticated
  with check (user_id = auth.uid() and public.can_post(room_id));

drop policy if exists "read members" on public.room_members;
drop policy if exists "add members" on public.room_members;
drop policy if exists "update members" on public.room_members;
drop policy if exists "remove members" on public.room_members;
create policy "read members" on public.room_members for select to authenticated
  using (user_id = auth.uid() or public.can_see_room(room_id));
-- 방장·멤버는 초대할 수 있고, 공지·전체방에는 스스로 들어갈 수 있다
create policy "add members" on public.room_members for insert to authenticated
  with check (
    public.is_room_owner(room_id) or public.is_room_member(room_id)
    or (user_id = auth.uid() and exists (select 1 from public.rooms where id = room_id and type in ('notice','open')))
  );
create policy "update members" on public.room_members for update to authenticated
  using (user_id = auth.uid() or public.is_room_owner(room_id));
-- 나가기(본인) 또는 내보내기(방장)
create policy "remove members" on public.room_members for delete to authenticated
  using (user_id = auth.uid() or public.is_room_owner(room_id));

grant select, insert, update, delete on public.room_members to authenticated;
grant execute on function public.is_manager(), public.is_room_member(uuid), public.is_room_owner(uuid),
  public.can_see_room(uuid), public.can_post(uuid), public.unread_counts() to authenticated;

do $$ begin
  alter publication supabase_realtime add table public.room_members;
exception when duplicate_object then null; end $$;

-- 프로필 사진
alter table public.profiles add column if not exists avatar_url text;
insert into storage.buckets (id, name, public) values ('avatars', 'avatars', true)
on conflict (id) do update set public = true;
-- 사진 파일 경로는 '<내 user id>/파일이름' : 자기 폴더에만 올리고 지울 수 있다
drop policy if exists "avatar read" on storage.objects;
drop policy if exists "avatar upload" on storage.objects;
drop policy if exists "avatar update" on storage.objects;
drop policy if exists "avatar delete" on storage.objects;
create policy "avatar read" on storage.objects for select using (bucket_id = 'avatars');
create policy "avatar upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatar update" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatar delete" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- 일정 분류 (직원이 직접 추가, 분류마다 색)
create table if not exists public.event_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 30),
  color text not null,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.event_categories enable row level security;
drop policy if exists "read categories" on public.event_categories;
drop policy if exists "add categories" on public.event_categories;
drop policy if exists "edit categories" on public.event_categories;
drop policy if exists "delete categories" on public.event_categories;
create policy "read categories" on public.event_categories for select to authenticated using (true);
create policy "add categories" on public.event_categories for insert to authenticated with check (created_by = auth.uid());
create policy "edit categories" on public.event_categories for update to authenticated using (created_by = auth.uid() or public.is_manager());
create policy "delete categories" on public.event_categories for delete to authenticated using (created_by = auth.uid() or public.is_manager());
grant select, insert, update, delete on public.event_categories to authenticated;
insert into public.event_categories (name, color, created_by)
select v.name, v.color, null from (values
  ('회의', '#ffc000'), ('현장 계측', '#2f6fed'), ('정밀 진단', '#0f9d76'),
  ('출장', '#8a5cf6'), ('교육', '#d93a7a'), ('휴가', '#8d8d8d')
) as v(name, color)
where not exists (select 1 from public.event_categories);

-- 일정 세부 항목 (예전 앱은 date/time/color/memo 만 써도 그대로 동작)
alter table public.events add column if not exists category_id uuid references public.event_categories(id) on delete set null;
alter table public.events add column if not exists end_date date;
alter table public.events add column if not exists end_time text;
alter table public.events add column if not exists location text;
alter table public.events add column if not exists attendees uuid[] not null default '{}';
alter table public.events add column if not exists room_id uuid references public.rooms(id) on delete set null;

do $$ begin
  alter publication supabase_realtime add table public.event_categories;
exception when duplicate_object then null; end $$;
