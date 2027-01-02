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
- `jukboxx-api` is public and can't approve, edit or list anything hidden. Those actions are only in `jukboxx-admin`, which needs a sign-in.
- The `service_role` key stays inside Supabase. It never goes in this repo, which is public.

## Pop-up comments

`comments` holds the bubbles shown on the channel, and `original_comments` keeps the person's own text when it was split into several bubbles. A bubble that starts with `@jukboxx: ` is a fact Jukboxx added, and the channel signs it with @jukboxx instead of the person's name.

## Admin dashboard

`/admin` talks to a second function, `functions/jukboxx-admin`. The password is the function secret `ADMIN_PASSWORD` (at least 10 characters). To change it, edit the secret; to sign out every device, empty `jb_admin_sessions`.

- **Songs in `js/songs.js`** are never rewritten. Edits and deletions are kept in `jb_song_edits`, and `js/jukboxx-data.js` applies them on the channel and the chart.
- **Recommendations** are edited in place. Deleting sets `status = hidden`, so it can be undone.
- **Next videos** (`jb_queue`): the search automation takes the first `queued` song and tops the list up. The first three show in the dashboard, the rest are swapped in by "Find a different one". "Push live now" copies the song to `jb_recommendations` as @jukboxx. It does not publish on Instagram; that still happens in Buffer.
- **Social posts** (`jb_social_posts`): three chosen comments of a song. The dashboard only saves the request; the hourly run makes a carousel and a story as Buffer drafts.
