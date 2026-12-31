# Jukboxx API: likes and recommendations

One Supabase Edge Function (`functions/jukboxx-api`) and two tables (`migrations/`), in the Supabase project **Jukboxx Backend**.

- **Likes** (`jb_likes`): one per visitor per song.
- **Recommendations** (`jb_recommendations`): checked with YouTube, one per video, 5 a day per visitor. Visitor addresses are never stored, only a keyed hash.

## Approving

A new recommendation is saved with `status = pending` and is not shown anywhere. In Supabase: Table Editor → `jb_recommendations` → change `status`:

- `live`: on the channel
- `hidden`: rejected or taken down (the same video can then be recommended again)

## Instagram

`instagram_consent` is what the visitor ticked. Without it, `instagram_status` can only be `none`; the database refuses anything else.

`new` → `drafting` → `drafted` (post and story drafts in Buffer, waiting for approval) → `published`, or `skipped`. The Instagram routine takes the oldest `new` one, so nothing is posted twice. `buffer_post_id`, `buffer_story_id` and `handled_at` record what was made and when.

## Security

- The tables have row level security on and no policies, so the public key in `js/jukboxx-config.js` can't read or write them. Only the function can.
- There is no public admin address. Approving needs a Supabase login.
- The `service_role` key stays inside Supabase. It never goes in this repo, which is public.
