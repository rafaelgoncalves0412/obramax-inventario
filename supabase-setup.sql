-- Execute este SQL uma vez no SQL Editor do seu projeto Supabase:

create table if not exists public.inventory_records (
  pallet_id text primary key,
  operator text not null,
  revision_count integer not null default 0,
  updated_at timestamptz not null default now(),
  data jsonb not null
);

alter table public.inventory_records enable row level security;

drop policy if exists "Allow anon read inventory_records" on public.inventory_records;
create policy "Allow anon read inventory_records"
  on public.inventory_records for select
  to anon, authenticated
  using (true);

drop policy if exists "Allow anon insert inventory_records" on public.inventory_records;
create policy "Allow anon insert inventory_records"
  on public.inventory_records for insert
  to anon, authenticated
  with check (true);

drop policy if exists "Allow anon update inventory_records" on public.inventory_records;
create policy "Allow anon update inventory_records"
  on public.inventory_records for update
  to anon, authenticated
  using (true)
  with check (true);

insert into storage.buckets (id, name, public)
values ('pallet-photos', 'pallet-photos', true)
on conflict (id) do nothing;

drop policy if exists "Allow anon read pallet-photos" on storage.objects;
create policy "Allow anon read pallet-photos"
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'pallet-photos');

drop policy if exists "Allow anon insert pallet-photos" on storage.objects;
create policy "Allow anon insert pallet-photos"
  on storage.objects for insert
  to anon, authenticated
  with check (bucket_id = 'pallet-photos');

drop policy if exists "Allow anon update pallet-photos" on storage.objects;
create policy "Allow anon update pallet-photos"
  on storage.objects for update
  to anon, authenticated
  using (bucket_id = 'pallet-photos')
  with check (bucket_id = 'pallet-photos');

create table if not exists public.app_catalog (
  id text primary key,
  updated_at timestamptz not null default now(),
  updated_by text not null,
  items jsonb not null
);

alter table public.app_catalog enable row level security;

drop policy if exists "Allow anon read app_catalog" on public.app_catalog;
create policy "Allow anon read app_catalog"
  on public.app_catalog for select
  to anon, authenticated
  using (true);

drop policy if exists "Allow anon insert app_catalog" on public.app_catalog;
create policy "Allow anon insert app_catalog"
  on public.app_catalog for insert
  to anon, authenticated
  with check (true);

drop policy if exists "Allow anon update app_catalog" on public.app_catalog;
create policy "Allow anon update app_catalog"
  on public.app_catalog for update
  to anon, authenticated
  using (true)
  with check (true);
