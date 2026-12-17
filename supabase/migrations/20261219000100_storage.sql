-- M2: receipt photos in Supabase Storage.
-- Path layout: receipts/<folder>/<expense_id>.jpg where <folder> is
--   'personal-<auth uid>' for personal expenses, or the expense's group id.
-- Access mirrors the rows: personal folders are owner-only, group folders are open
-- to the group's members (public.is_group_member).
-- Skipped (with a notice) where the storage schema doesn't exist, e.g. plain Postgres.
do $migration$
begin
  if to_regclass('storage.objects') is null or to_regclass('storage.buckets') is null then
    raise notice 'storage schema not present: receipts bucket and policies skipped';
    return;
  end if;

  insert into storage.buckets (id, name, public) values ('receipts', 'receipts', false)
  on conflict (id) do nothing;

  create or replace function public.can_access_receipt_path(object_name text) returns boolean
  language plpgsql stable security invoker set search_path = public, pg_temp as $fn$
  declare
    folder text := (storage.foldername(object_name))[1];
  begin
    if folder is null or auth.uid() is null then
      return false;
    elsif folder = 'personal-' || auth.uid()::text then
      return true;
    elsif folder ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      return public.is_group_member(folder::uuid);
    end if;
    return false;
  end $fn$;

  drop policy if exists receipts_select on storage.objects;
  drop policy if exists receipts_insert on storage.objects;
  drop policy if exists receipts_update on storage.objects;
  drop policy if exists receipts_delete on storage.objects;

  create policy receipts_select on storage.objects for select to authenticated
    using (bucket_id = 'receipts' and public.can_access_receipt_path(name));
  create policy receipts_insert on storage.objects for insert to authenticated
    with check (bucket_id = 'receipts' and public.can_access_receipt_path(name));
  create policy receipts_update on storage.objects for update to authenticated
    using (bucket_id = 'receipts' and public.can_access_receipt_path(name))
    with check (bucket_id = 'receipts' and public.can_access_receipt_path(name));
  create policy receipts_delete on storage.objects for delete to authenticated
    using (bucket_id = 'receipts' and public.can_access_receipt_path(name));
end
$migration$;
