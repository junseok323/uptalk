-- 003: 답장, 수정, 파일·사진, 이모지 반응
-- 예전 앱도 그대로 동작한다. 여러 번 실행해도 안전하다.

alter table public.messages add column if not exists reply_to bigint references public.messages(id) on delete set null;
alter table public.messages add column if not exists edited_at timestamptz;
alter table public.messages add column if not exists file_url text;
alter table public.messages add column if not exists file_name text;
alter table public.messages add column if not exists file_size bigint;
alter table public.messages add column if not exists file_type text;

-- 내 메시지 수정
drop policy if exists "edit own messages" on public.messages;
create policy "edit own messages" on public.messages for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- 이모지 반응
create table if not exists public.message_reactions (
  message_id bigint not null references public.messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  emoji text not null check (char_length(emoji) <= 16),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);
alter table public.message_reactions enable row level security;
drop policy if exists "read reactions" on public.message_reactions;
drop policy if exists "add reactions" on public.message_reactions;
drop policy if exists "remove reactions" on public.message_reactions;
create policy "read reactions" on public.message_reactions for select to authenticated
  using (exists (select 1 from public.messages m where m.id = message_id and public.can_see_room(m.room_id)));
create policy "add reactions" on public.message_reactions for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.messages m where m.id = message_id and public.can_see_room(m.room_id)));
create policy "remove reactions" on public.message_reactions for delete to authenticated using (user_id = auth.uid());
grant select, insert, delete on public.message_reactions to authenticated;

-- 반응을 지울 때도 어떤 메시지였는지 실시간으로 알 수 있게
alter table public.message_reactions replica identity full;
alter table public.messages replica identity full;

do $$ begin
  alter publication supabase_realtime add table public.message_reactions;
exception when duplicate_object then null; end $$;

-- 파일·사진 보관함 (경로: '<내 user id>/<시각>-<파일이름>', 최대 50MB)
insert into storage.buckets (id, name, public, file_size_limit) values ('files', 'files', true, 52428800)
on conflict (id) do update set public = true, file_size_limit = 52428800;
drop policy if exists "files read" on storage.objects;
drop policy if exists "files upload" on storage.objects;
drop policy if exists "files delete" on storage.objects;
create policy "files read" on storage.objects for select using (bucket_id = 'files');
create policy "files upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'files' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "files delete" on storage.objects for delete to authenticated
  using (bucket_id = 'files' and (storage.foldername(name))[1] = auth.uid()::text);
