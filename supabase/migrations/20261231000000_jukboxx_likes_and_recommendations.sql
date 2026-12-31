-- Jukboxx: likes and recommendations.
-- Only the jukboxx-api function (service role) can reach these tables: RLS is on with no policies.

create table public.jb_likes (
  item_id    text        not null,
  voter      text        not null,
  created_at timestamptz not null default now(),
  primary key (item_id, voter)
);

create table public.jb_recommendations (
  id                text        primary key,
  youtube_id        text        not null,
  name              text        not null,
  nickname          text        not null,
  comments          jsonb       not null default '[]',
  end_s             integer     not null default 240,
  -- The channel: a recommendation stays "pending" until Haranga approves it.
  status            text        not null default 'pending' check (status in ('pending', 'live', 'hidden')),
  -- Instagram: "none" = no consent, "new" = waiting for the routine, "drafting" = being made,
  -- "drafted" = draft in Buffer waiting for approval, "published", "skipped".
  instagram_consent boolean     not null default false,
  instagram_status  text        not null default 'none' check (instagram_status in ('none', 'new', 'drafting', 'drafted', 'published', 'skipped')),
  instagram_note    text,
  buffer_post_id    text,
  buffer_story_id   text,
  handled_at        timestamptz,
  ip_hash           text,
  created_at        timestamptz not null default now(),
  -- No Instagram work without consent
  constraint jb_instagram_needs_consent check (instagram_consent or instagram_status = 'none')
);

-- Two people can't recommend the same video at the same moment (the function also refuses hidden ones)
create unique index jb_recommendations_video on public.jb_recommendations (youtube_id) where status <> 'hidden';
create index jb_recommendations_ip on public.jb_recommendations (ip_hash, created_at);
create index jb_recommendations_queue on public.jb_recommendations (instagram_status, created_at);

alter table public.jb_likes enable row level security;
alter table public.jb_recommendations enable row level security;
revoke all on public.jb_likes, public.jb_recommendations from anon, authenticated;
grant all on public.jb_likes, public.jb_recommendations to service_role;

create function public.jb_like_counts() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_object_agg(item_id, n), '{}'::jsonb)
  from (select item_id, count(*) as n from public.jb_likes group by item_id) t
$$;
revoke all on function public.jb_like_counts() from public, anon, authenticated;
grant execute on function public.jb_like_counts() to service_role;
