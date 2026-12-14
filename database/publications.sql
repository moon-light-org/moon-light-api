begin;

create table if not exists public.publications (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('articles','newsfeed')),
  author_id bigint references public.users(id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 140),
  body text not null check (length(trim(body)) between 1 and 20000),
  source_url text check (length(source_url) <= 2048 and source_url like 'https://%'),
  status text not null default 'pending' check (status in ('pending','published','rejected')),
  created_at timestamptz not null default now(),
  published_at timestamptz,
  check ((kind = 'articles' and author_id is not null and source_url is null)
      or (kind = 'newsfeed' and author_id is null and status = 'published')),
  check ((status = 'published') = (published_at is not null))
);

alter table public.publications enable row level security;
revoke all on public.publications from public, anon, authenticated;
grant select, insert, update, delete on public.publications to service_role;
create index if not exists publications_feed on public.publications(kind,status,published_at desc,id);
create index if not exists publications_author on public.publications(author_id,created_at desc);
commit;
