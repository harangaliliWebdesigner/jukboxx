#!/usr/bin/env python3
"""
Copy the Wall's images off Webflow's CDN into wall/images/ and point wall-data.js at the local copies.
Run once from the repo root (needs internet):

  python3 tools/localize-wall-images.py

Safe to re-run. Until you run it, images load from Webflow's CDN. If they ever stop loading,
the cards show genre-colored artwork instead.
"""
import hashlib, os, re, urllib.request
from urllib.parse import unquote, urlparse

DATA = os.path.join('wall', 'js', 'wall-data.js')
OUT = os.path.join('wall', 'images')
os.makedirs(OUT, exist_ok=True)

src = open(DATA, encoding='utf-8').read()
urls = sorted(set(re.findall(r'https://(?:cdn\.prod\.website-files\.com|uploads-ssl\.webflow\.com)/[^"\\\s]+', src)))
print(len(urls), 'images to copy')

done = 0
for url in urls:
    name = unquote(os.path.basename(urlparse(url).path))
    stem, ext = os.path.splitext(name)
    safe = re.sub(r'[^A-Za-z0-9._-]+', '-', stem)[-60:].strip('-') or 'img'
    local = '%s-%s%s' % (safe, hashlib.md5(url.encode()).hexdigest()[:6], ext.lower() or '.jpg')
    path = os.path.join(OUT, local)
    if not os.path.exists(path):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
            with urllib.request.urlopen(req, timeout=30) as r, open(path, 'wb') as f:
                f.write(r.read())
        except Exception as e:
            print('  skipped', url, '-', e)
            continue
    # wall pages live in /wall, so images are referenced relative to it
    src = src.replace(url, 'images/' + local)
    done += 1

open(DATA, 'w', encoding='utf-8').write(src)
print(done, 'images now load from wall/images/')
