-- Saving or publishing a setup failed with: record "new" has no field "body".
-- publish_stamp runs on both library_entries and setups, and only library_entries has a body column. A test
-- of the table name in the same condition doesn't help, because the whole condition is read at once.
-- The library-only part now sits in its own block.
create or replace function private.publish_stamp() returns trigger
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
  if tg_table_name = 'library_entries' and tg_op = 'UPDATE' then
    if new.visibility = 'public' and old.visibility = 'public' and new.body is distinct from old.body then
      new.reviewed := false;
    end if;
  end if;
  return new;
end $$;
