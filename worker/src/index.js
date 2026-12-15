// Jukboxx API — Cloudflare Worker + D1
//
//   GET  /api/state                 → { songs: [...recommended songs], likes: { itemId: count } }
//   POST /api/like                  { itemId, voter, action: "like" | "unlike" } → { itemId, likes, liked }
//   POST /api/recommend             { url, nickname, comments: [..], duration } → { ok, song, status }
//   GET  /api/admin/songs?key=...   → every recommended song, including pending/hidden
//   POST /api/admin/song            { key, id, status: "live" | "pending" | "hidden" } → { ok }
//
// Likes: one per visitor (random id kept in the visitor's browser) per song.

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const MAX_COMMENTS = 5;
const MAX_COMMENT_LEN = 400;
const MAX_NICK_LEN = 40;
const DEFAULT_DURATION = 240;

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    try {
      if (request.method === 'GET' && path === '/api/state') return json(await getState(env), 200, cors, 15);
      if (request.method === 'POST' && path === '/api/like') return json(await like(request, env), 200, cors);
      if (request.method === 'POST' && path === '/api/recommend') return json(await recommend(request, env), 200, cors);
      if (request.method === 'GET' && path === '/api/admin/songs') return json(await adminList(url, env), 200, cors);
      if (request.method === 'POST' && path === '/api/admin/song') return json(await adminSet(request, env), 200, cors);
      if (path === '/' || path === '/api') return json({ ok: true, service: 'jukboxx-api' }, 200, cors);
      return json({ error: 'not_found' }, 404, cors);
    } catch (err) {
      const status = err.status || 500;
      return json({ error: err.code || 'server_error', message: err.publicMessage || 'Something went wrong' }, status, cors);
    }
  },
};

// ---------- handlers ----------

async function getState(env) {
  const [songs, likes] = await Promise.all([
    env.DB.prepare(
      "SELECT id, youtube_id, name, nickname, comments, start_s, end_s, created_at FROM songs WHERE status = 'live' ORDER BY created_at ASC"
    ).all(),
    env.DB.prepare('SELECT item_id, COUNT(*) AS n FROM likes GROUP BY item_id').all(),
  ]);
  const likeMap = {};
  for (const row of likes.results || []) likeMap[row.item_id] = row.n;
  return {
    songs: (songs.results || []).map(rowToSong),
    likes: likeMap,
  };
}

async function like(request, env) {
  const body = await readJson(request);
  const itemId = clean(body.itemId, 64);
  const voter = clean(body.voter, 64);
  const action = body.action === 'unlike' ? 'unlike' : 'like';
  if (!itemId || !/^[\w-]+$/.test(itemId)) throw fail(400, 'bad_item', 'Missing song id');
  if (!voter || !/^[\w-]{8,64}$/.test(voter)) throw fail(400, 'bad_voter', 'Missing visitor id');

  if (action === 'like') {
    await env.DB.prepare('INSERT OR IGNORE INTO likes (item_id, voter, created_at) VALUES (?, ?, ?)')
      .bind(itemId, voter, Date.now()).run();
  } else {
    await env.DB.prepare('DELETE FROM likes WHERE item_id = ? AND voter = ?').bind(itemId, voter).run();
  }
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM likes WHERE item_id = ?').bind(itemId).first();
  return { itemId, likes: row ? row.n : 0, liked: action === 'like' };
}

async function recommend(request, env) {
  const body = await readJson(request);

  const youtubeId = parseYouTubeId(String(body.url || ''));
  if (!youtubeId) throw fail(400, 'bad_url', 'Please paste a valid YouTube link');

  const nickname = normaliseNick(body.nickname);
  if (!nickname) throw fail(400, 'bad_nickname', 'Please add a name');

  const comments = (Array.isArray(body.comments) ? body.comments : [])
    .map((c) => clean(c, MAX_COMMENT_LEN))
    .filter(Boolean)
    .slice(0, MAX_COMMENTS);

  // Rate limit per visitor IP (stored only as a hash)
  const ipHash = await sha256((request.headers.get('CF-Connecting-IP') || 'unknown') + '|jukboxx');
  const limit = parseInt(env.DAILY_RECOMMEND_LIMIT || '5', 10);
  const since = Date.now() - 24 * 60 * 60 * 1000;
  const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM songs WHERE ip_hash = ? AND created_at > ?')
    .bind(ipHash, since).first();
  if (recent && recent.n >= limit) throw fail(429, 'rate_limited', 'You reached today\'s recommendation limit');

  // Already on the channel?
  const dupe = await env.DB.prepare("SELECT id FROM songs WHERE youtube_id = ? AND status != 'hidden'").bind(youtubeId).first();
  if (dupe) throw fail(409, 'duplicate', 'This video is already on the channel');

  // Check the video exists and is embeddable, and get its title
  const meta = await youtubeMeta(youtubeId);
  if (!meta) throw fail(400, 'video_unavailable', 'That video can\'t be played on other sites');

  let duration = parseInt(body.duration, 10);
  if (!Number.isFinite(duration) || duration < 20) duration = DEFAULT_DURATION;
  duration = Math.min(duration, 900); // max 15 minutes on air

  const id = 'r-' + youtubeId + '-' + Date.now().toString(36);
  const status = String(env.AUTO_PUBLISH).toLowerCase() === 'false' ? 'pending' : 'live';
  const song = {
    id,
    youtube_id: youtubeId,
    name: meta.name,
    nickname,
    comments: JSON.stringify(comments),
    start_s: 0,
    end_s: duration,
    created_at: Date.now(),
  };
  await env.DB.prepare(
    'INSERT INTO songs (id, youtube_id, name, nickname, comments, start_s, end_s, status, ip_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(song.id, song.youtube_id, song.name, song.nickname, song.comments, song.start_s, song.end_s, status, ipHash, song.created_at).run();

  return { ok: true, status, song: rowToSong(song) };
}

async function adminList(url, env) {
  requireAdmin(url.searchParams.get('key'), env);
  const rows = await env.DB.prepare('SELECT * FROM songs ORDER BY created_at DESC').all();
  return { songs: (rows.results || []).map((r) => ({ ...rowToSong(r), status: r.status })) };
}

async function adminSet(request, env) {
  const body = await readJson(request);
  requireAdmin(body.key, env);
  const status = ['live', 'pending', 'hidden'].includes(body.status) ? body.status : null;
  if (!status || !body.id) throw fail(400, 'bad_request', 'id and status are required');
  await env.DB.prepare('UPDATE songs SET status = ? WHERE id = ?').bind(status, String(body.id)).run();
  return { ok: true };
}

// ---------- helpers ----------

function rowToSong(r) {
  let comments = [];
  try { comments = JSON.parse(r.comments || '[]'); } catch (e) {}
  return {
    id: r.id,
    youtubeId: r.youtube_id,
    name: r.name,
    by: r.nickname,
    comments,
    start: r.start_s || 0,
    end: r.end_s || 0,
    likes: 0,
    source: 'recommend',
    createdAt: r.created_at,
  };
}

function parseYouTubeId(input) {
  const s = input.trim();
  if (YT_ID.test(s)) return s;
  const m = s.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/|music\.youtube\.com\/watch\?(?:.*&)?v=)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}

async function youtubeMeta(id) {
  const res = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id));
  if (!res.ok) return null; // 401/403 = embedding disabled, 404 = missing/private
  const data = await res.json();
  const title = cleanTitle(data.title || '');
  const author = String(data.author_name || '').replace(/VEVO$/i, '').replace(/\s*-\s*Topic$/i, '').trim();
  let name = title;
  if (!/\s[-–—]\s/.test(title) && author && !title.toLowerCase().includes(author.toLowerCase())) {
    name = author + ' - ' + title;
  }
  return { name: name.slice(0, 160) || id };
}

function cleanTitle(t) {
  return t
    .replace(/\s*[\(\[](official\s*(music\s*)?(video|audio|visuali[sz]er|lyric video)|lyric video|lyrics|audio|hd|4k|visuali[sz]er|music video)[\)\]]/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function normaliseNick(v) {
  let n = clean(v, MAX_NICK_LEN).replace(/\s+/g, '');
  if (!n) return '';
  if (!n.startsWith('@')) n = '@' + n;
  return n;
}

function clean(v, max) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

async function readJson(request) {
  try { return await request.json(); } catch (e) { throw fail(400, 'bad_json', 'Invalid request'); }
}

function requireAdmin(key, env) {
  if (!env.ADMIN_KEY || key !== env.ADMIN_KEY) throw fail(401, 'unauthorized', 'Wrong admin key');
}

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

function fail(status, code, publicMessage) {
  const e = new Error(code);
  e.status = status; e.code = code; e.publicMessage = publicMessage;
  return e;
}

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowed = String(env.ALLOWED_ORIGINS || '*').split(',').map((s) => s.trim()).filter(Boolean);
  let allow = '*';
  if (!allowed.includes('*')) allow = allowed.includes(origin) ? origin : allowed[0] || '';
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(data, status, cors, maxAge) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...cors,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': maxAge ? 'public, max-age=' + maxAge : 'no-store',
    },
  });
}
