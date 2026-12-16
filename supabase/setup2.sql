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
