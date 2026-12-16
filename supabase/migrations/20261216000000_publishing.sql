-- Private first, public by choice: everything a user adds starts private in their account; publishing is a
-- separate step that records when it was made public and under which license.

alter table public.library_entries add column published_at timestamptz, add column license text;
alter table public.setups          add column published_at timestamptz, add column license text;

-- Rows that were already public before this change: record them as published under CC BY 4.0, as the
-- website said when they were added.
update public.library_entries set published_at = created_at, license = 'CC-BY-4.0' where visibility = 'public';
update public.setups          set published_at = created_at, license = 'CC-BY-4.0' where visibility = 'public';

-- Publishing and withdrawing: stamps, the license, and the review mark. A public entry whose content
-- changes goes back to unreviewed, so an editor sees it again.
create function private.publish_stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.visibility = 'public' and (tg_op = 'INSERT' or old.visibility <> 'public') then
    new.published_at := now();
    new.license := 'CC-BY-4.0';
    if tg_table_name = 'library_entries' then new.reviewed := false; end if;
  elsif new.visibility <> 'public' then
    new.published_at := null;
    new.license := null;
  end if;
  if tg_op = 'UPDATE' and tg_table_name = 'library_entries' and new.visibility = 'public'
     and old.visibility = 'public' and new.body is distinct from old.body then
    new.reviewed := false;
  end if;
  return new;
end $$;

create trigger library_publish before insert or update on public.library_entries
  for each row execute function private.publish_stamp();
create trigger setups_publish before insert or update on public.setups
  for each row execute function private.publish_stamp();

-- The stamps are set only by the trigger.
revoke update on public.setups from authenticated;
grant update (name, config, visibility) on public.setups to authenticated;
