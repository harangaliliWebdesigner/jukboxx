-- Recommendations that arrive as Instagram direct messages (functions/instagram-dms)
alter table public.jb_recommendations add column source text not null default 'form' check (source in ('form', 'dm'));

-- One row: the access token and when the inbox was last checked. Only the function (service role) can reach it.
create table public.jb_instagram (
  id                 integer     primary key default 1 check (id = 1),
  token              text,       -- refreshed by the function every week
  token_source       text,       -- the INSTAGRAM_TOKEN secret it came from, to notice a new one
  token_refreshed_at timestamptz,
  account            text,
  last_try_at        timestamptz,
  last_ok_at         timestamptz,
  last_error         text
);
insert into public.jb_instagram default values;
alter table public.jb_instagram enable row level security;
revoke all on public.jb_instagram from anon, authenticated;
grant all on public.jb_instagram to service_role;

-- Check the inbox every hour, a few minutes before the hourly routine. The key is the site's public one.
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('instagram-dms', '35 * * * *', $$
  select net.http_post(
    url := 'https://hbaydrceipumhgravxbo.supabase.co/functions/v1/instagram-dms',
    headers := '{"Content-Type": "application/json", "Authorization": "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhiYXlkcmNlaXB1bWhncmF2eGJvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU4OTMzMzYsImV4cCI6MjA5MTQ2OTMzNn0.yriEbCXmm29VPNuKuCnI2Dem_vFOibHGvCNgL2sWhYQ"}'::jsonb,
    body := '{}'::jsonb
  )
$$);
