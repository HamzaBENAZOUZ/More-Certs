-- MoreCertifs: new tables only (prefix mc_). Existing tables are not touched.

create table if not exists public.mc_certifications (
  id            text primary key,
  code          text,
  title         text not null,
  provider      text not null,
  kind          text not null check (kind in ('certification', 'course', 'hands-on')),
  hours         numeric(5,1),
  folder        text not null,
  summary       text,
  youtube_urls  text[] not null default '{}',
  folder_url    text,
  module_count  integer not null default 0,
  slide_count   integer,
  sort_order    integer not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table if not exists public.mc_resources (
  id                text primary key,
  certification_id  text not null references public.mc_certifications(id) on delete cascade,
  position          integer not null,
  number            text,
  title             text not null,
  section           text,
  file_path         text not null,
  file_type         text not null,
  slides            integer,
  size_bytes        bigint,
  is_complete_deck  boolean not null default false
);
create index if not exists mc_resources_cert_idx on public.mc_resources (certification_id, position);

-- Per-user data
create table if not exists public.mc_progress (
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  resource_id  text not null references public.mc_resources(id) on delete cascade,
  completed_at timestamptz not null default now(),
  primary key (user_id, resource_id)
);
create index if not exists mc_progress_resource_idx on public.mc_progress (resource_id);

create table if not exists public.mc_favorites (
  user_id          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  certification_id text not null references public.mc_certifications(id) on delete cascade,
  created_at       timestamptz not null default now(),
  primary key (user_id, certification_id)
);
create index if not exists mc_favorites_cert_idx on public.mc_favorites (certification_id);

create table if not exists public.mc_notes (
  user_id          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  certification_id text not null references public.mc_certifications(id) on delete cascade,
  content          text not null default '',
  exam_date        date,
  updated_at       timestamptz not null default now(),
  primary key (user_id, certification_id)
);
create index if not exists mc_notes_cert_idx on public.mc_notes (certification_id);

-- Row level security
alter table public.mc_certifications enable row level security;
alter table public.mc_resources      enable row level security;
alter table public.mc_progress       enable row level security;
alter table public.mc_favorites      enable row level security;
alter table public.mc_notes          enable row level security;

create policy "mc_certifications readable by everyone" on public.mc_certifications
  for select to anon, authenticated using (true);
create policy "mc_resources readable by everyone" on public.mc_resources
  for select to anon, authenticated using (true);

create policy "mc_progress own rows" on public.mc_progress
  for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "mc_favorites own rows" on public.mc_favorites
  for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "mc_notes own rows" on public.mc_notes
  for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

grant select on public.mc_certifications, public.mc_resources to anon, authenticated;
grant select, insert, update, delete on public.mc_progress, public.mc_favorites, public.mc_notes to authenticated;
