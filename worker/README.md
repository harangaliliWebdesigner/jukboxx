> **Not used.** The site's backend is now in [`supabase/`](../supabase/README.md). This Cloudflare version was never deployed.

# Jukboxx API: likes and recommendations

A small Cloudflare Worker with a D1 database (both free tier). It does three things:

- **Likes**: one like per visitor per song. Everyone sees the same totals.
- **Recommend form**: checks the YouTube link (it must exist and allow playing on other sites), takes the video title from YouTube, and puts the song on the channel. Each visitor can recommend 5 songs a day.
- **Channel list**: sends the site the recommended songs and the like counts.

Your site works without it. Until it's set up, likes are only remembered in each visitor's own browser, and the Recommend form says recommendations aren't switched on yet.

## Set it up (about 10 minutes, one time)

You need Node.js and a free Cloudflare account. In Terminal, go into this `worker` folder:

```bash
cd ~/Sites/Jukboxx/worker

# 1. Log in to Cloudflare (opens the browser)
npx wrangler login

# 2. Create the database, then copy the "database_id" it prints into wrangler.toml
npx wrangler d1 create jukboxx

# 3. Create the tables
npx wrangler d1 execute jukboxx --remote --file=schema.sql

# 4. Pick an admin password (used only for hiding songs, see below)
npx wrangler secret put ADMIN_KEY

# 5. Deploy
npx wrangler deploy
```

Step 5 prints an address like `https://jukboxx-api.<your-name>.workers.dev`.
Put it in `site/js/jukboxx-config.js`:

```js
apiUrl: 'https://jukboxx-api.<your-name>.workers.dev',
```

Upload the site again and you're done. You can check it's running at
`https://jukboxx-api.<your-name>.workers.dev/api/state`.

Once your site has its own domain, also set `ALLOWED_ORIGINS` in `wrangler.toml`
to that domain (e.g. `"https://jukboxx.co,https://www.jukboxx.co"`) and run `npx wrangler deploy` again.
This stops other websites from using your API.

## Managing recommended songs

See everything that was recommended (open in a browser):

```
https://jukboxx-api.<your-name>.workers.dev/api/admin/songs?key=YOUR_ADMIN_KEY
```

Hide a song (or put it back with `"status":"live"`):

```bash
curl -X POST https://jukboxx-api.<your-name>.workers.dev/api/admin/song \
  -H "Content-Type: application/json" \
  -d '{"key":"YOUR_ADMIN_KEY","id":"r-xxxxxxxxxxx-xxxxxx","status":"hidden"}'
```

To check songs before they go on air instead, set `AUTO_PUBLISH = "false"` in `wrangler.toml`
and deploy again. New songs then wait as `pending` until you set them to `live`.

## Notes

- Your old worker (`hidden-salad-5cf0…`) isn't used anymore. It read and wrote likes through Webflow's CMS, which a static site doesn't have.
- Starting likes from the Webflow CSV are kept in `site/js/songs.js`, and new likes are added on top.
- Visitor IPs are never stored, only a one-way hash used for the daily limit.
