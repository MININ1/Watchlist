create table public.entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null,
  kind text not null default 'Film' check (kind in ('Film', 'Serie')),
  status text not null default 'todo' check (status in ('todo', 'done')),
  platform text,
  genres text[] not null default '{}',
  season int,
  episode int,
  rating int check (rating between 1 and 5),
  note text,
  tmdb_id int,
  poster_path text,
  year int,
  overview text,
  added_at timestamptz not null default now(),
  changed_at timestamptz not null default now()
);

create index on public.entries (user_id);

alter table public.entries enable row level security;

create policy "Eigene Einträge" on public.entries
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
