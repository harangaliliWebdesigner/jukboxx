-- The admin dashboard (/admin). Only the edge functions (service role) can reach these tables.

-- Changes made in the dashboard to songs that live in js/songs.js. "edit" holds only the changed fields.
create table public.jb_song_edits (
  song_id    text        primary key,
  edit       jsonb       not null default '{}',
  hidden     boolean     not null default false,
  updated_at timestamptz not null default now()
);

-- Songs the search automation found for @jukboxx. Lowest position = next. The first three
-- "queued" ones are the next three videos, the rest are reserves for "Find a different one".
create table public.jb_queue (
  id              text        primary key default 'q-' || replace(gen_random_uuid()::text, '-', ''),
  position        integer     not null,
  youtube_id      text        not null unique,
  artist          text        not null,
  title           text        not null,
  comments        jsonb       not null default '[]',
  end_s           integer     not null default 240,
  source_name     text,
  source_url      text,
  status          text        not null default 'queued' check (status in ('queued', 'drafting', 'drafted', 'published', 'passed')),
  live_id         text,
  buffer_post_id  text,
  buffer_story_id text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index jb_queue_next on public.jb_queue (status, position);

create table public.jb_admin_sessions (
  token_hash text        primary key,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create table public.jb_admin_attempts (
  id      bigint generated always as identity primary key,
  ip_hash text        not null,
  at      timestamptz not null default now()
);
create index jb_admin_attempts_at on public.jb_admin_attempts (at);

alter table public.jb_recommendations add column start_s integer not null default 0;
alter table public.jb_recommendations drop constraint jb_recommendations_source_check;
alter table public.jb_recommendations add constraint jb_recommendations_source_check
  check (source in ('form', 'dm', 'auto', 'admin'));

alter table public.jb_song_edits enable row level security;
alter table public.jb_queue enable row level security;
alter table public.jb_admin_sessions enable row level security;
alter table public.jb_admin_attempts enable row level security;
revoke all on public.jb_song_edits, public.jb_queue, public.jb_admin_sessions, public.jb_admin_attempts from anon, authenticated;
grant all on public.jb_song_edits, public.jb_queue, public.jb_admin_sessions, public.jb_admin_attempts to service_role;
