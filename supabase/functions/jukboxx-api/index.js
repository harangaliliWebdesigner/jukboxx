// Jukboxx API: Supabase Edge Function + Postgres
//
//   GET  /api/state      → { songs: [...approved recommendations], likes: { itemId: count },
//                          edits: [...dashboard changes to the songs in js/songs.js] }
//   POST /api/like       { itemId, voter, action: "like" | "unlike" } → { itemId, likes, liked }
//   POST /api/recommend  { url, nickname, comments: [..], duration, instagramConsent } → { ok, status }
//
// Every recommendation is saved as "pending". Approving happens in the database, not here:
// there is deliberately no public address that can approve, list or edit recommendations.
// Everything visitors send is stored as plain text and never acted on.

import { createClient } from 'npm:@supabase/supabase-js@2';

const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const db = createClient(Deno.env.get('SUPABASE_URL') || '', SERVICE_KEY, { auth: { persistSession: false } });

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const MAX_COMMENTS = 5;
const MAX_COMMENT_LEN = 400;
const MAX_NICK_LEN = 40;
const DEFAULT_DURATION = 240;
const DAILY_RECOMMEND_LIMIT = 5;

// The live site, its own domain, Vercel previews of this project, and local work
const ORIGINS = [
  /^https:\/\/jukboxx\.vercel\.app$/,
  /^https:\/\/(www\.)?jukboxx\.(co|net)$/,
  /^https:\/\/jukboxx-[a-z0-9-]+\.vercel\.app$/,
  /^http:\/\/localhost:8000$/,
];

Deno.serve(async (request) => {
  const cors = corsHeaders(request);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

  const path = new URL(request.url).pathname.replace(/^(\/functions\/v1)?\/jukboxx-api/, '').replace(/\/+$/, '') || '/';
  try {
    if (request.method === 'GET' && path === '/api/state') return json(await getState(), 200, cors);
    if (request.method === 'POST' && path === '/api/like') return json(await like(request), 200, cors);
    if (request.method === 'POST' && path === '/api/recommend') return json(await recommend(request), 200, cors);
    return json({ error: 'not_found' }, 404, cors);
  } catch (err) {
    if (!err.status) console.error(err);
    return json({ error: err.status ? err.code : 'server_error', message: err.publicMessage || 'Something went wrong' }, err.status || 500, cors);
  }
});

// ---------- handlers ----------

async function getState() {
  const [songs, likes, edits] = await Promise.all([
    db.from('jb_recommendations').select('id, youtube_id, name, nickname, comments, start_s, end_s, created_at')
      .eq('status', 'live').order('created_at'),
    db.rpc('jb_like_counts'),
    db.from('jb_song_edits').select('song_id, edit, hidden'),
  ]);
  return {
    songs: ok(songs).data.map(rowToSong),
    likes: ok(likes).data,
    edits: (edits.data || []).map((e) => ({ id: e.song_id, hidden: e.hidden, ...e.edit })),
  };
}

async function like(request) {
  const body = await readJson(request);
  const itemId = clean(body.itemId, 64);
  const voter = clean(body.voter, 64);
  const action = body.action === 'unlike' ? 'unlike' : 'like';
  if (!/^[\w-]+$/.test(itemId)) throw fail(400, 'bad_item', 'Missing song id');
  if (!/^[\w-]{8,64}$/.test(voter)) throw fail(400, 'bad_voter', 'Missing visitor id');

  if (action === 'like') {
    ok(await db.from('jb_likes').upsert({ item_id: itemId, voter }, { onConflict: 'item_id,voter', ignoreDuplicates: true }));
  } else {
    ok(await db.from('jb_likes').delete().eq('item_id', itemId).eq('voter', voter));
  }
  const { count } = ok(await db.from('jb_likes').select('*', { count: 'exact', head: true }).eq('item_id', itemId));
  return { itemId, likes: count || 0, liked: action === 'like' };
}

async function recommend(request) {
  const body = await readJson(request);

  const youtubeId = parseYouTubeId(String(body.url || ''));
  if (!youtubeId) throw fail(400, 'bad_url', 'Please paste a valid YouTube link');

  const nickname = normaliseNick(body.nickname);
  if (!nickname) throw fail(400, 'bad_nickname', 'Please add a name');

  const comments = (Array.isArray(body.comments) ? body.comments : [])
    .map((c) => clean(c, MAX_COMMENT_LEN))
    .filter(Boolean)
    .slice(0, MAX_COMMENTS);

  // Daily limit per visitor. The address itself is never stored, only a keyed hash.
  const ipHash = await hashIp(visitorIp(request));
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const recent = ok(await db.from('jb_recommendations').select('*', { count: 'exact', head: true })
    .eq('ip_hash', ipHash).gt('created_at', since));
  if ((recent.count || 0) >= DAILY_RECOMMEND_LIMIT) throw fail(429, 'rate_limited', 'You reached today\'s recommendation limit');

  // Hidden ones count too: a song Haranga rejected must not come back
  const dupe = ok(await db.from('jb_recommendations').select('id').eq('youtube_id', youtubeId).limit(1));
  if (dupe.data.length) throw alreadyHere();

  // Check the video exists and is embeddable, and get its title
  const meta = await youtubeMeta(youtubeId);
  if (!meta) throw fail(400, 'video_unavailable', 'That video can\'t be played on other sites');

  let duration = parseInt(body.duration, 10);
  if (!Number.isFinite(duration) || duration < 20) duration = DEFAULT_DURATION;
  duration = Math.min(duration, 900); // max 15 minutes on air

  const consent = body.instagramConsent === true;
  const saved = await db.from('jb_recommendations').insert({
    id: 'r-' + youtubeId + '-' + Date.now().toString(36),
    youtube_id: youtubeId,
    name: meta.name,
    nickname,
    comments,
    end_s: duration,
    instagram_consent: consent,
    instagram_status: consent ? 'new' : 'none',
    ip_hash: ipHash,
  });
  if (saved.error && saved.error.code === '23505') throw alreadyHere(); // two people at the same moment
  ok(saved);
  return { ok: true, status: 'pending' };
}

// ---------- helpers ----------

function ok(res) {
  if (res.error) throw new Error(res.error.message);
  return res;
}

function alreadyHere() {
  return fail(409, 'duplicate', 'This song was already recommended');
}

function rowToSong(r) {
  return {
    id: r.id,
    youtubeId: r.youtube_id,
    name: r.name,
    by: r.nickname,
    comments: r.comments || [],
    start: r.start_s || 0,
    end: r.end_s || 0,
    likes: 0,
    source: 'recommend',
    createdAt: Date.parse(r.created_at),
  };
}

function visitorIp(request) {
  return request.headers.get('cf-connecting-ip') ||
    (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
}

async function hashIp(ip) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(SERVICE_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(ip));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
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
  return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max)
    .replace(/[\ud800-\udbff]$/, ''); // never half an emoji
}

async function readJson(request) {
  let body = null;
  try { body = await request.json(); } catch (e) { /* handled below */ }
  if (!body || typeof body !== 'object') throw fail(400, 'bad_json', 'Invalid request');
  return body;
}

function fail(status, code, publicMessage) {
  const e = new Error(code);
  e.status = status; e.code = code; e.publicMessage = publicMessage;
  return e;
}

function corsHeaders(request) {
  const origin = request.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': ORIGINS.some((o) => o.test(origin)) ? origin : 'https://jukboxx.vercel.app',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(data, status, cors) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
