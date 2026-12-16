-- 업무톡 데이터베이스
-- Supabase 대시보드 > SQL Editor 에 전체를 붙여넣고 Run 하면 된다. 한 번만 실행.

create extension if not exists pgcrypto;

-- 직원 프로필 (가입하면 자동으로 만들어짐)
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null,
  color text not null default '#ff4f00',
  created_at timestamptz not null default now()
);

-- 채팅방
create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40),
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

-- 캘린더 일정
create table public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 100),
  date date not null,
  time text,                       -- 'HH:MM', 비어 있으면 종일
  color text not null default '#ff4f00',
  memo text,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

-- 채팅 메시지 (일반 글 또는 일정 공유)
create table public.messages (
  id bigint generated always as identity primary key,
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  body text check (char_length(body) <= 4000),
  event_id uuid references public.events(id) on delete set null,
  created_at timestamptz not null default now()
);
create index messages_room_idx on public.messages (room_id, created_at);

-- 업무 (업무지시: 다른 사람에게 배정 가능)
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 200),
  due date,
  done boolean not null default false,
  assignee uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

-- 가입 시 프로필 자동 생성
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, name, color)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data->>'name', ''), split_part(new.email, '@', 1)),
    (array['#ff4f00','#2f6fed','#0f9d76','#8a5cf6','#d93a7a','#c47f00'])[1 + floor(random()*6)::int]
  );
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 권한: 로그인한 직원은 모두 볼 수 있고, 자기 것만 고치거나 지울 수 있다
alter table public.profiles enable row level security;
alter table public.rooms    enable row level security;
alter table public.events   enable row level security;
alter table public.messages enable row level security;
alter table public.tasks    enable row level security;

create policy "read profiles"  on public.profiles for select to authenticated using (true);
create policy "update own profile" on public.profiles for update to authenticated using (id = auth.uid());

create policy "read rooms"   on public.rooms for select to authenticated using (true);
create policy "create rooms" on public.rooms for insert to authenticated with check (created_by = auth.uid());
create policy "delete own rooms" on public.rooms for delete to authenticated using (created_by = auth.uid());

create policy "read events"   on public.events for select to authenticated using (true);
create policy "create events" on public.events for insert to authenticated with check (created_by = auth.uid());
create policy "edit own events" on public.events for update to authenticated using (created_by = auth.uid());
create policy "delete own events" on public.events for delete to authenticated using (created_by = auth.uid());

create policy "read messages" on public.messages for select to authenticated using (true);
create policy "send messages" on public.messages for insert to authenticated with check (user_id = auth.uid());
create policy "delete own messages" on public.messages for delete to authenticated using (user_id = auth.uid());

create policy "read tasks" on public.tasks for select to authenticated using (true);
create policy "create tasks" on public.tasks for insert to authenticated with check (created_by = auth.uid());
create policy "edit my tasks" on public.tasks for update to authenticated
  using (assignee = auth.uid() or created_by = auth.uid());
create policy "delete my tasks" on public.tasks for delete to authenticated
  using (assignee = auth.uid() or created_by = auth.uid());

-- 로그인한 직원에게 테이블 권한 부여 (세부 권한은 위 정책이 정한다)
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.profiles, public.rooms, public.events, public.messages, public.tasks to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- 실시간 전송 켜기
alter publication supabase_realtime add table public.messages, public.events, public.tasks, public.rooms, public.profiles;

-- 기본 채팅방
insert into public.rooms (name, created_by) values ('전체 공지', null), ('잡담', null);

-- 1) 로그인한 직원에게 테이블 권한
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.profiles, public.rooms, public.events, public.messages, public.tasks to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- 2) 가입하면 이메일 확인 없이 바로 사용 (사내용)
create or replace function public.auto_confirm_email()
returns trigger language plpgsql security definer set search_path = auth, public as $$
begin
  new.email_confirmed_at := coalesce(new.email_confirmed_at, now());
  return new;
end $$;
drop trigger if exists auto_confirm_email on auth.users;
create trigger auto_confirm_email before insert on auth.users
  for each row execute function public.auto_confirm_email();
