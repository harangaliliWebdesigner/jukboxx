# Jukboxx API: likes and recommendations

One Supabase Edge Function (`functions/jukboxx-api`) and two tables (`migrations/`), in the Supabase project **Jukboxx Backend**.

- **Likes** (`jb_likes`): one per visitor per song.
- **Recommendations** (`jb_recommendations`): checked with YouTube, one per video, 5 a day per visitor. Visitor addresses are never stored, only a keyed hash.

## Approving

A new recommendation is saved with `status = pending` and is not shown anywhere.

- **With Instagram consent:** the Instagram routine makes two Buffer drafts, a post and a story, and stores their ids (`buffer_post_id`, `buffer_story_id`). Haranga approves by publishing or scheduling the drafts in Buffer. A daily check then reads the post: published → `live` (on the channel), deleted → `hidden` (and never made again), still a draft or scheduled → no change, error or unclear → stays `pending` and Haranga is told.
- **Without consent:** `instagram_status` is `none`, and the database refuses anything else. Haranga is asked whether to put it on the site only.

`instagram_status` goes `new` → `drafting` → `drafted` → `published` or `skipped`, so nothing is made twice. `instagram_note` and `handled_at` record what happened and when.

## Security

- The tables have row level security on and no policies, so the public key in `js/jukboxx-config.js` can't read or write them. Only the function can.
- There is no public admin address. Changing a status needs a Supabase login.
- The `service_role` key stays inside Supabase. It never goes in this repo, which is public.

## Pop-up comments

`comments` holds the bubbles shown on the channel, and `original_comments` keeps the person's own text when it was split into several bubbles. A bubble that starts with `@jukboxx: ` is a fact Jukboxx added, and the channel signs it with @jukboxx instead of the person's name.

## Instagram direct messages

`functions/instagram-dms` runs every hour (`pg_cron`) and looks for new direct messages that hold a YouTube link. Each one becomes a `pending` recommendation with `source = dm` and no consent, so Haranga is asked before anything is made from it. Messages without a YouTube link are never stored or logged. The first check only marks the starting point: older messages are not read.

It needs one secret in Supabase, `INSTAGRAM_TOKEN`, made in the Meta app dashboard. The function keeps its own refreshed copy in `jb_instagram`, which only the function can read, and `last_error` there says what went wrong. To stop it, delete the secret and the token copy, or run `select cron.unschedule('instagram-dms')`.
