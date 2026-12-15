-- Community library review marks, an editors list, and display names that
-- never fall back to an email address.

-- Editors can mark library entries reviewed and remove any entry or shared setup.
create table public.editors (
  user_id  uuid primary key references public.profiles (id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table public.editors enable row level security;
create policy editors_read on public.editors for select to authenticated using (true);
grant select on public.editors to authenticated;
grant all on public.editors to service_role;

create function private.is_editor() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.editors e where e.user_id = auth.uid())
$$;
grant execute on function private.is_editor() to anon, authenticated, service_role;

alter table public.library_entries add column reviewed boolean not null default false;

-- Owners may edit their own entry's name, body and sharing, but not its review mark.
revoke update on public.library_entries from authenticated;
grant update (name, body, visibility) on public.library_entries to authenticated;

-- Editors may remove any library entry or any shared/public setup.
create policy library_editor_delete on public.library_entries for delete to authenticated
  using ((select private.is_editor()));
create policy setups_editor_delete on public.setups for delete to authenticated
  using ((select private.is_editor()) and visibility <> 'private');

-- Marking reviewed goes through this function, which checks the caller is an editor.
create function public.set_reviewed(p_entry uuid, p_reviewed boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_editor() then
    raise exception 'only editors can review library entries';
  end if;
  update public.library_entries set reviewed = p_reviewed where id = p_entry;
end $$;
revoke execute on function public.set_reviewed(uuid, boolean) from public, anon;
grant execute on function public.set_reviewed(uuid, boolean) to authenticated;

-- Display names: the GitHub name or login, never the email address.
create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''),
                           nullif(new.raw_user_meta_data ->> 'name', ''),
                           nullif(new.raw_user_meta_data ->> 'user_name', ''),
                           'STREAM user'));
  return new;
end $$;
update public.profiles set display_name = 'STREAM user' where display_name like '%@%';
