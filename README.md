# Jukboxx Channel

Music recommendations by humans. A live, synced YouTube "channel" with comment bubbles, likes, a chart and a Recommend form.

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
| `worker/` | Cloudflare Worker + D1 backend for shared likes and recommendations. See `worker/README.md`. |
| `tools/build.py` | Rebuilds `js/songs.js` from a Webflow CMS CSV export plus `tools/new-songs.json` |

## Going live

1. Deploy the API by following `worker/README.md` (free Cloudflare account, about 10 minutes).
2. Put its address in `js/jukboxx-config.js` → `apiUrl`.
3. Host this repo as a static site: GitHub Pages (Settings → Pages → deploy from `main`, root), Netlify, Vercel or Cloudflare Pages.

Without step 1 the channel still plays, but likes are only remembered in each visitor's browser and the Recommend form is off.
