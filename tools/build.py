#!/usr/bin/env python3
"""
Jukboxx build: CSV (Webflow export) + new-songs.json  ->  site/js/songs.js
and wires index.html / jukboxx-chart.html to the new scripts.

Usage:
  python3 build.py <csv> <new-songs.json> <site-dir>

Re-running is safe: it only regenerates songs.js unless the pages still
contain the old Webflow scripts.
"""
import csv, html, json, re, sys
from pathlib import Path

csv_path, new_path, site = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])

# ---------- songs.js ----------
def num(v, d=0):
    try:
        return int(float((v or '').strip() or d))
    except ValueError:
        return d

songs, seen = [], set()
for r in csv.DictReader(open(csv_path, encoding='utf-8-sig')):
    if r.get('Archived') == 'true' or r.get('Draft') == 'true' or r.get('Remove From Chart') == 'true':
        continue
    yid = (r.get('Video ID') or '').strip()
    if not yid or yid in seen:
        continue
    seen.add(yid)
    songs.append({
        'id': r['Item ID'],
        'youtubeId': yid,
        'name': r['Name'].strip(),
        'by': r['Nick Name'].strip(),
        'start': num(r.get('Start Time')),
        'end': num(r.get('End Time')),
        'likes': num(r.get('Likes')),
        'videoUrl': (r.get('VIdeo Link') or '').strip(),
        'spotify': (r.get('Spotify Link') or '').strip(),
        'comments': [c.strip() for c in (r.get('Comment %d' % i, '') for i in range(1, 6)) if c and c.strip()],
    })

for s in json.load(open(new_path, encoding='utf-8')):
    if s['youtubeId'] in seen:
        continue
    seen.add(s['youtubeId'])
    s.setdefault('videoUrl', 'https://www.youtube.com/watch?v=' + s['youtubeId'])
    songs.append(s)

# Starting likes were set by hand in songs.js (15-35 per song), so a rebuild keeps them.
old_js = site / 'js' / 'songs.js'
if old_js.exists():
    old = old_js.read_text(encoding='utf-8').split('window.JB_SONGS = ', 1)[1].rstrip().rstrip(';')
    kept = {x['id']: x['likes'] for x in json.loads(old)}
    for s in songs:
        s['likes'] = kept.get(s['id'], s.get('likes', 0))

js = ('// Jukboxx song catalogue.\n'
      '// Edit freely: add a song by copying a block. "end" = second the song stops (0 = play to the end).\n'
      '// Songs sent through the Recommend form are added automatically by the API, not here.\n'
      'window.JB_SONGS = ' + json.dumps(songs, ensure_ascii=False, indent=2) + ';\n')
(site / 'js').mkdir(exist_ok=True)
(site / 'js' / 'songs.js').write_text(js, encoding='utf-8')
print('songs.js:', len(songs), 'songs')

# ---------- helpers ----------
def remove_block(s, start_idx):
    """Remove the <div ...> element starting at start_idx (balanced)."""
    depth, i = 0, start_idx
    for m in re.finditer(r'<div\b|</div>', s[start_idx:]):
        depth += 1 if m.group(0) == '<div' else -1
        if depth == 0:
            end = start_idx + m.end()
            return s[:start_idx] + s[end:]
    raise ValueError('unbalanced div')

def drop_inline_scripts(s, markers):
    out = []
    pos = 0
    for m in re.finditer(r'<script>(.*?)</script>', s, flags=re.S):
        if any(k in m.group(1) for k in markers):
            out.append(s[pos:m.start()])
            pos = m.end()
    out.append(s[pos:])
    return ''.join(out)

HEAD_TAGS = '  <script src="js/jukboxx-config.js" type="text/javascript"></script>\n'
DATA_TAGS = ('  <script src="js/songs.js" type="text/javascript"></script>\n'
             '  <script src="js/jukboxx-data.js" type="text/javascript"></script>\n')

# ---------- index.html ----------
p = site / 'index.html'
s = p.read_text(encoding='utf-8') if p.exists() else ''
if s and 'js/jukboxx-channel.js' not in s:
    i = s.find('<div id="cv-data"')
    if i != -1:
        s = remove_block(s, i)
    s = drop_inline_scripts(s, [
        'window.JB_CONFIG = {',                 # old config (now js/jukboxx-config.js)
        'var RAW_VIDEOS',                       # old player (needed the CMS list)
        'var WORKER_URL = CONFIG.workerUrl',    # old likes engine
        'INPUT_ID = CONFIG.youtubePreview',     # old preview (now gets video length too)
        'function fillLikeForm',                # old Webflow like form
        "querySelector('#likes-source')",       # old CMS likes copy
    ])
    s = s.replace('</head>', HEAD_TAGS + '</head>', 1)
    s = s.replace('</body>', DATA_TAGS + '  <script src="js/jukboxx-channel.js" type="text/javascript"></script>\n</body>', 1)
    p.write_text(s, encoding='utf-8')
    print('index.html wired')

# ---------- jukboxx-chart.html ----------
p = site / 'jukboxx-chart.html'
if not p.exists():
    sys.exit(0)
s = p.read_text(encoding='utf-8')
# static rows (shown if scripts can't run); the chart script re-renders with live likes
a = s.find('<div role="listitem"')
lst_start = s.rfind('<div', 0, a)           # the w-dyn-items wrapper
# find end of the list wrapper
depth, end = 0, None
for m in re.finditer(r'<div\b|</div>', s[lst_start:]):
    depth += 1 if m.group(0) == '<div' else -1
    if depth == 0:
        end = lst_start + m.end(); break
wrapper_open = s[lst_start:a]
inner = s[a:end - len('</div>')]
first_end = a
depth = 0
for m in re.finditer(r'<div\b|</div>', s[a:]):
    depth += 1 if m.group(0) == '<div' else -1
    if depth == 0:
        first_end = a + m.end(); break
tpl = s[a:first_end]

def row(i, x):
    t = re.sub(r'(rank-number="true" class="c-title-1">)\d+', r'\g<1>%d' % i, tpl, count=1)
    t = re.sub(r'(<div id="cv-title" class="c-title-1">).*?(</div>)', lambda m: m.group(1) + html.escape(x['name'], quote=False) + m.group(2), t, count=1, flags=re.S)
    t = re.sub(r'(<div id="cv-by" class="c-title-2 cc-grey">).*?(</div>)', lambda m: m.group(1) + html.escape(x['by'], quote=False) + m.group(2), t, count=1, flags=re.S)
    t = re.sub(r'(<div id="cv-like-count" class="likes-target">).*?(</div>)', lambda m: m.group(1) + str(x['likes']) + m.group(2), t, count=1, flags=re.S)
    links = [x.get('videoUrl') or '', x.get('spotify') or '']
    def link(m):
        u = links.pop(0) if links else ''
        hide = '' if u else ' style="display:none"'
        return '<a href="%s" target="_blank"%s' % (html.escape(u or '#', quote=True), hide) + m.group(1)
    t = re.sub(r'<a href="[^"]*"(?: target="_blank")?( class="c-social-link-block cc-black)', link, t)
    return t

ranked = sorted(songs, key=lambda x: (-x['likes'], x['name'].lower()))
rows = '\n'.join(row(i, x) for i, x in enumerate(ranked, 1))
s = s[:lst_start] + wrapper_open + rows + '\n        </div>' + s[end:]
if 'js/jukboxx-chart.js' not in s:
    s = s.replace('</head>', HEAD_TAGS + '</head>', 1)
    s = s.replace('</body>', DATA_TAGS + '  <script src="js/jukboxx-chart.js" type="text/javascript"></script>\n</body>', 1)
p.write_text(s, encoding='utf-8')
print('jukboxx-chart.html:', len(ranked), 'rows')
