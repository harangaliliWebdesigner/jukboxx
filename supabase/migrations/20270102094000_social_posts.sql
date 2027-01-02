-- Social posts asked for in the dashboard: three chosen comments of one song.
-- The hourly run turns a "requested" row into two Buffer drafts (carousel and story).
create table public.jb_social_posts (
  id              text        primary key default 'p-' || replace(gen_random_uuid()::text, '-', ''),
  song_id         text        not null,
  youtube_id      text        not null,
  name            text        not null,
  posted_by       text        not null,
  comments        jsonb       not null check (jsonb_array_length(comments) = 3),
  status          text        not null default 'requested' check (status in ('requested', 'drafting', 'drafted', 'published', 'failed', 'cancelled')),
  note            text,
  buffer_post_id  text,
  buffer_story_id text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
-- One open request per song
create unique index jb_social_posts_open on public.jb_social_posts (song_id) where status in ('requested', 'drafting');
alter table public.jb_social_posts enable row level security;
revoke all on public.jb_social_posts from anon, authenticated;
grant all on public.jb_social_posts to service_role;
