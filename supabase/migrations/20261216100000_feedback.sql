-- Feedback from the website form. Anyone may send it (signed in or not); only editors can read it.
create table public.feedback (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  user_id     uuid references auth.users (id) on delete set null default auth.uid(),
  name        text check (char_length(name) <= 200),
  institution text check (char_length(institution) <= 200),
  role        text check (char_length(role) <= 200),
  email       text check (char_length(email) <= 320),
  message     text not null check (char_length(message) between 3 and 5000),
  page        text check (char_length(page) <= 100),
  handled     boolean not null default false
);
alter table public.feedback enable row level security;
create policy feedback_insert on public.feedback for insert to anon, authenticated
  with check (handled = false and (user_id is null or user_id = auth.uid()));
create policy feedback_read on public.feedback for select to authenticated using ((select private.is_editor()));
create policy feedback_handle on public.feedback for update to authenticated using ((select private.is_editor())) with check ((select private.is_editor()));
revoke all on public.feedback from anon, authenticated;
grant insert (name, institution, role, email, message, page) on public.feedback to anon, authenticated;
grant select, update (handled) on public.feedback to authenticated;
