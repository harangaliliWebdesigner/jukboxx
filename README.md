# Jukboxx

Music recommendations by humans, in three connected sections that share one top bar (channel · chart · wall):

- **Channel** (`index.html`): a live, synced YouTube broadcast with comment bubbles, likes and a Recommend form.
- **Chart** (`jukboxx-chart.html`): every song on the channel, ranked by likes.
- **Wall** (`wall/`): the original Jukboxx. Articles, playlists and videos written by the community, with genre and writer filters, search, Mix and light/dark mode.

Originally built in Webflow and exported as static HTML. The Webflow CMS has been replaced by `js/songs.js` and a small Cloudflare Worker.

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
| `js/jukboxx-drip.js` | The pink on the opening screen: the smear runs down and stops, round drops keep falling |
| `worker/` | Cloudflare Worker + D1 backend for shared likes and recommendations. See `worker/README.md`. |
| `wall/js/wall-data.js` | The Wall's posts, writers and genres. Edit it to add or remove posts. |
| `tools/build-wall.py` | Rebuilds `wall/js/wall-data.js` from the old site's CMS CSVs (Blog Posts, Authors, Genres) |
| `tools/localize-wall-images.py` | Copies the Wall's images off Webflow's CDN into `wall/images/` (run once) |
| `tools/build.py` | Rebuilds `js/songs.js` from a Webflow CMS CSV export plus `tools/new-songs.json` |

## Going live

1. Deploy the API by following `worker/README.md` (free Cloudflare account, about 10 minutes).
2. Put its address in `js/jukboxx-config.js` → `apiUrl`.
3. Host this repo as a static site: GitHub Pages (Settings → Pages → deploy from `main`, root), Netlify, Vercel or Cloudflare Pages.

Likes on Wall posts use the same API as the Channel.

Without step 1 the channel still plays, but likes are only remembered in each visitor's browser and the Recommend form is off.
