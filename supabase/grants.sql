-- 로그인한 직원이 테이블을 읽고 쓸 수 있게 권한 부여 (누가 무엇을 고칠 수 있는지는 schema.sql 의 RLS 정책이 정한다)
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.profiles, public.rooms, public.events, public.messages, public.tasks to authenticated;
grant usage, select on all sequences in schema public to authenticated;
