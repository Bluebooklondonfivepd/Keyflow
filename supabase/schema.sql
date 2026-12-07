create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (length(title) between 1 and 150),
  score jsonb not null check (jsonb_typeof(score) = 'object' and jsonb_typeof(score->'notes') = 'array'),
  settings jsonb not null default '{}'::jsonb,
  favorite boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists projects_owner_created on public.projects (user_id, created_at desc);
alter table public.projects enable row level security;
drop policy if exists "owners manage their projects" on public.projects;
create policy "owners manage their projects" on public.projects for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
revoke all on public.projects from anon;
grant select, insert, update, delete on public.projects to authenticated;
