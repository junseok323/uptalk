-- 휴대폰 푸시 알림 (앱을 꺼 두어도 새 메시지 알림)
-- 1) 기기별 알림 주소(FCM 토큰)
create table if not exists public.push_tokens (
  token text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  updated_at timestamptz not null default now()
);
create index if not exists push_tokens_user_idx on public.push_tokens (user_id);
alter table public.push_tokens enable row level security;
drop policy if exists "own tokens" on public.push_tokens;
create policy "own tokens" on public.push_tokens for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.push_tokens to authenticated;

-- 2) 새 메시지가 들어오면 Edge Function 'push' 를 부른다
create extension if not exists pg_net;
create or replace function public.push_on_message() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform net.http_post(
    url := 'https://tscojyhbyrzmnyvbpmyi.supabase.co/functions/v1/push',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := jsonb_build_object('id', new.id)
  );
  return new;
end $$;
drop trigger if exists push_on_message on public.messages;
create trigger push_on_message after insert on public.messages
  for each row execute function public.push_on_message();
