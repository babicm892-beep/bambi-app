-- Bambi: tabela za sinhronizaciju. Nalepi u Supabase > SQL Editor i klikni Run.
create table if not exists public.kv (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  k text not null,
  v text,
  updated_at timestamptz not null default now(),
  primary key (user_id, k)
);
alter table public.kv enable row level security;
drop policy if exists "svako svoje" on public.kv;
create policy "svako svoje" on public.kv for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
create or replace function public.kv_touch() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists kv_touch on public.kv;
create trigger kv_touch before insert or update on public.kv
  for each row execute function public.kv_touch();
-- Dozvole za prijavljene korisnike (novi Supabase projekti ih ne daju sami)
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.kv to authenticated;
