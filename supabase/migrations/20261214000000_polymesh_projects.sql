create or replace function public.polymesh_project_document_is_valid(document jsonb)
returns boolean
language plpgsql
immutable
set search_path = pg_catalog, public
as $$
begin
  if document is null
    or jsonb_typeof(document) is distinct from 'object'
    or jsonb_typeof(document -> 'objects') is distinct from 'object'
    or jsonb_typeof(document -> 'materials') is distinct from 'object'
    or jsonb_typeof(document -> 'id') is distinct from 'string'
    or jsonb_typeof(document -> 'name') is distinct from 'string'
    or jsonb_typeof(document -> 'description') is distinct from 'string'
    or jsonb_typeof(document -> 'revision') is distinct from 'number'
    or jsonb_typeof(document -> 'createdAt') is distinct from 'string'
    or jsonb_typeof(document -> 'updatedAt') is distinct from 'string'
    or octet_length(document::text) > 1000000 then
    return false;
  end if;

  if (select count(*) from jsonb_object_keys(document -> 'objects')) > 500
    or (select count(*) from jsonb_object_keys(document -> 'materials')) > 100 then
    return false;
  end if;

  return true;
end
$$;

create table if not exists public.polymesh_projects (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  description text not null default '' check (char_length(description) <= 2000),
  document jsonb not null check (public.polymesh_project_document_is_valid(document)),
  version bigint not null default 0 check (version >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint polymesh_project_document_matches_row check (
    document ->> 'id' is not distinct from id::text
    and (document ->> 'revision')::bigint is not distinct from version
    and document ->> 'name' is not distinct from name
    and document ->> 'description' is not distinct from description
  )
);

create index if not exists polymesh_projects_owner_updated_idx
  on public.polymesh_projects (owner_id, updated_at desc);

alter table public.polymesh_projects enable row level security;
alter table public.polymesh_projects force row level security;

drop policy if exists "Owners can read their PolyMesh projects" on public.polymesh_projects;
create policy "Owners can read their PolyMesh projects"
  on public.polymesh_projects for select
  to authenticated
  using ((select auth.uid()) = owner_id);

drop policy if exists "Owners can create their PolyMesh projects" on public.polymesh_projects;
create policy "Owners can create their PolyMesh projects"
  on public.polymesh_projects for insert
  to authenticated
  with check ((select auth.uid()) = owner_id);

drop policy if exists "Owners can update their PolyMesh projects" on public.polymesh_projects;
create policy "Owners can update their PolyMesh projects"
  on public.polymesh_projects for update
  to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

drop policy if exists "Owners can delete their PolyMesh projects" on public.polymesh_projects;
create policy "Owners can delete their PolyMesh projects"
  on public.polymesh_projects for delete
  to authenticated
  using ((select auth.uid()) = owner_id);

grant select, insert, update, delete on public.polymesh_projects to authenticated;

do $$
begin
  alter publication supabase_realtime add table public.polymesh_projects;
exception
  when duplicate_object then null;
  when undefined_object then
    raise notice 'supabase_realtime publication is unavailable; enable realtime for public.polymesh_projects after applying this migration.';
end $$;
