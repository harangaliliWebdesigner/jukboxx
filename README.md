# Jukboxx

Music recommendations by humans, in three connected sections that share one top bar (channel · chart · wall):

- **Channel** (`index.html`): a live, synced YouTube broadcast with comment bubbles, likes and a Recommend form.
- **Chart** (`jukboxx-chart.html`): every song on the channel, ranked by likes.
- **Wall** (`wall/`): the original Jukboxx. Articles, playlists and videos written by the community, with genre and writer filters, search, Mix and light/dark mode.

Originally built in Webflow and exported as static HTML. The Webflow CMS has been replaced by `js/songs.js` and a small Supabase backend.

## Run it locally

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000. Opening `index.html` directly as a file usually stops YouTube videos from playing.

## Structure

| Path | What it is |
|---|---|
| `index.html` | The live channel |
| `jukboxx-chart.html` | The chart, ranked by likes |
| `js/jukboxx-config.js` | Settings. Put the API address here. |
| `js/songs.js` | The song catalogue. Edit it to add or remove songs. |
| `js/jukboxx-data.js`, `js/jukboxx-channel.js`, `js/jukboxx-chart.js` | Channel, likes, recommendations and chart logic |
| `js/jukboxx-recommend.js`, `css/jb-recommend.css` | The Recommend panel: layout, voice dictation, and the bubble texture of the blue messages |
| `css/jb-mobile.css`, `js/jukboxx-mobile.js` | The channel on phones: one-row top bar, one-line song name with Surprise me beside it, and the like + social buttons that fade out over the video |
| `js/jukboxx-drip.js` | The pink on the opening screen: the smear runs down and stops, round drops keep falling |
| `admin/` | The private dashboard: edit and delete songs, approve recommendations, manage the next videos |
| `js/jukboxx-new.js`, `css/jb-new.css` | "New on jukboxx": the break after every 2-3 songs, with the three newest songs in big bubbles, one at a time. Open `index.html#new` to see it right after the tap. |
| `supabase/` | The backend: shared likes and recommendations. See `supabase/README.md`. |
| `worker/` | The earlier Cloudflare version of the backend. Never deployed, not used. |
| `wall/js/wall-data.js` | The Wall's posts, writers and genres. Edit it to add or remove posts. |
| `tools/build-wall.py` | Rebuilds `wall/js/wall-data.js` from the old site's CMS CSVs (Blog Posts, Authors, Genres) |
| `tools/localize-wall-images.py` | Copies the Wall's images off Webflow's CDN into `wall/images/` (run once) |
| `tools/build.py` | Rebuilds `js/songs.js` from a Webflow CMS CSV export plus `tools/new-songs.json` |

## Going live

1. The API runs on Supabase, see `supabase/README.md`.
2. Its address and public key are in `js/jukboxx-config.js`.
3. Host this repo as a static site: GitHub Pages (Settings → Pages → deploy from `main`, root), Netlify, Vercel or Cloudflare Pages.

Likes on Wall posts use the same API as the Channel.

Without step 1 the channel still plays, but likes are only remembered in each visitor's browser and the Recommend form is off.
