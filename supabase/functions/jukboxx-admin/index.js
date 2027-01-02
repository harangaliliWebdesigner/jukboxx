// Jukboxx admin: the server side of /admin. Separate from jukboxx-api, which stays public.
//
//   POST { action, ...fields }   header x-admin-token: <session>   (every action except "login")
//
// The password is the function secret ADMIN_PASSWORD. Logging in returns a random session token;
// only its hash is stored, and it expires after 30 days.

import { createClient } from 'npm:@supabase/supabase-js@2';

const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const PASSWORD = Deno.env.get('ADMIN_PASSWORD') || '';
const db = createClient(Deno.env.get('SUPABASE_URL') || '', SERVICE_KEY, { auth: { persistSession: false } });

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const SESSION_DAYS = 30;
const MIN_PASSWORD = 10;
const TRIES_PER_VISITOR = 8; // wrong passwords per 15 minutes
const TRIES_TOTAL = 60;

const ORIGINS = [
  /^https:\/\/jukboxx\.vercel\.app$/,
  /^https:\/\/(www\.)?jukboxx\.(co|net)$/,
  /^https:\/\/jukboxx-[a-z0-9-]+\.vercel\.app$/,
  /^http:\/\/localhost:8000$/,
];

const ACTIONS = {
  logout, load, saveSong, removeSong, restoreSong, approve, addSong, check,
  queueSave, queueSwap, queueUndo, queueReplace, queueLive,
  createPost, cancelPost,
};

Deno.serve(async (request) => {
  const cors = corsHeaders(request);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  try {
    if (request.method !== 'POST') throw fail(405, 'Only POST');
    const body = await readJson(request);
    if (body.action === 'login') return json(await login(body, request), 200, cors);
    const session = await requireSession(request);
    if (!Object.hasOwn(ACTIONS, body.action)) throw fail(404, 'Unknown action');
    return json(await ACTIONS[body.action](body, session), 200, cors);
  } catch (err) {
    if (!err.status) console.error(err);
    return json({ message: err.status ? err.message : 'Something went wrong on the server' }, err.status || 500, cors);
  }
});

// ---------- sign-in ----------

async function login(body, request) {
  if (!PASSWORD) throw fail(503, 'No password has been set yet. Add the ADMIN_PASSWORD secret in Supabase.');
  if (PASSWORD.length < MIN_PASSWORD) throw fail(503, `The password is too short. Use at least ${MIN_PASSWORD} characters.`);

  const visitor = await hmac(visitorIp(request));
  const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const [mine, all] = await Promise.all([
    db.from('jb_admin_attempts').select('*', { count: 'exact', head: true }).eq('ip_hash', visitor).gt('at', since),
    db.from('jb_admin_attempts').select('*', { count: 'exact', head: true }).gt('at', since),
  ]);
  if (ok(mine).count >= TRIES_PER_VISITOR || ok(all).count >= TRIES_TOTAL) {
    throw fail(429, 'Too many wrong passwords. Try again in 15 minutes.');
  }

  // Compare keyed hashes, so timing says nothing about the password
  const given = String(body.password || '').slice(0, 200);
  if (await hmac('pw:' + given) !== await hmac('pw:' + PASSWORD)) {
    ok(await db.from('jb_admin_attempts').insert({ ip_hash: visitor }));
    throw fail(401, 'Wrong password');
  }

  const token = [...crypto.getRandomValues(new Uint8Array(32))].map(hex).join('');
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  ok(await db.from('jb_admin_sessions').insert({ token_hash: await sha256(token), expires_at: expires }));
  return { token };
}

async function requireSession(request) {
  const token = request.headers.get('x-admin-token') || '';
  if (!/^[0-9a-f]{64}$/.test(token)) throw fail(401, 'Please sign in');
  const hash = await sha256(token);
  const found = ok(await db.from('jb_admin_sessions').select('token_hash').eq('token_hash', hash)
    .gt('expires_at', new Date().toISOString()).maybeSingle());
  if (!found.data) throw fail(401, 'Please sign in again');
  return hash;
}

async function logout(_body, session) {
  ok(await db.from('jb_admin_sessions').delete().eq('token_hash', session));
  return { ok: true };
}

// ---------- everything the dashboard shows ----------

async function load() {
  const [songs, edits, queue, likes, posts] = await Promise.all([
    db.from('jb_recommendations')
      .select('id, youtube_id, name, nickname, comments, start_s, end_s, status, source, instagram_consent, instagram_status, created_at')
      .neq('nickname', '@jukboxx_test').order('created_at', { ascending: false }),
    db.from('jb_song_edits').select('song_id, edit, hidden'),
    db.from('jb_queue').select('id, position, youtube_id, artist, title, comments, end_s, source_name, source_url, status, live_id')
      .neq('status', 'passed').order('position'),
    db.rpc('jb_like_counts'),
    db.from('jb_social_posts').select('id, song_id, status, note, created_at').neq('status', 'cancelled').order('created_at', { ascending: false }),
  ]);
  return { songs: ok(songs).data, edits: ok(edits).data, queue: ok(queue).data, likes: ok(likes).data, posts: ok(posts).data };
}

// ---------- songs on the channel ----------
// kind "built-in" = a song from js/songs.js (stored as an edit on top), otherwise a jb_recommendations row

async function saveSong(body) {
  const id = songId(body.id);
  const f = songFields(body.fields);
  if (body.kind === 'built-in') {
    const edit = { youtubeId: f.youtubeId, name: f.name, by: f.by, comments: f.comments, start: f.start, end: f.end };
    ok(await db.from('jb_song_edits').upsert({ song_id: id, edit, updated_at: now() }));
  } else {
    changed(await db.from('jb_recommendations').update({
      youtube_id: f.youtubeId, name: f.name, nickname: f.by, comments: f.comments, start_s: f.start, end_s: f.end,
    }).eq('id', id).select('id'));
  }
  return load();
}

async function removeSong(body) { return setHidden(body, true); }
async function restoreSong(body) { return setHidden(body, false); }

async function setHidden(body, hidden) {
  const id = songId(body.id);
  if (body.kind === 'built-in') {
    ok(await db.from('jb_song_edits').upsert({ song_id: id, hidden, updated_at: now() }));
  } else {
    changed(await db.from('jb_recommendations').update({ status: hidden ? 'hidden' : 'live' }).eq('id', id).select('id'));
  }
  return load();
}

// A recommendation from the form goes on the channel. Its Instagram status is left alone.
async function approve(body) {
  changed(await db.from('jb_recommendations').update({ status: 'live' }).eq('id', songId(body.id)).eq('status', 'pending').select('id'));
  return load();
}

async function addSong(body) {
  const youtubeId = needYouTubeId(body.url);
  const meta = await youtubeMeta(youtubeId);
  await insertLive({
    id: 'a-' + youtubeId + '-' + Date.now().toString(36), youtube_id: youtubeId, name: meta.name,
    nickname: nick(body.by) || '@jukboxx', comments: messages(body.comments), end_s: seconds(body.end, 240), source: 'admin',
  });
  return load();
}

async function insertLive(row) {
  const saved = await db.from('jb_recommendations').insert({ ...row, status: 'live' });
  if (saved.error && saved.error.code === '23505') throw fail(409, 'This video is already on the channel or waiting for approval');
  ok(saved);
}

// Asks YouTube's own embed page whether each video plays on the site
async function check(body) {
  const ids = (Array.isArray(body.ids) ? body.ids : []).filter((id) => YT_ID.test(id)).slice(0, 20);
  const results = {};
  await Promise.all(ids.map(async (id) => { results[id] = await playable(id); }));
  return { results };
}

async function playable(id) {
  try {
    const res = await fetch('https://www.youtube.com/embed/' + id, {
      headers: { Referer: 'https://jukboxx.vercel.app/', 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'en' },
    });
    const page = await res.text();
    const m = page.match(/previewPlayabilityStatus\\?":\s*\{\\?"status\\?":\s*\\?"([A-Z_]+)/);
    return m ? (m[1] === 'OK' ? 'ok' : 'blocked') : 'unknown';
  } catch (e) { return 'unknown'; }
}

// ---------- the next videos by @jukboxx ----------

async function queueSave(body) {
  const f = body.fields || {};
  const artist = text(f.artist, 100), title = text(f.title, 120);
  if (!artist || !title) throw fail(400, 'Artist and song name are both needed');
  changed(await db.from('jb_queue').update({ artist, title, comments: messages(f.comments), updated_at: now() })
    .eq('id', songId(body.id)).eq('status', 'queued').select('id'));
  return load();
}

// The first reserve takes this song's place
async function queueSwap(body) {
  const list = ok(await db.from('jb_queue').select('id, position').eq('status', 'queued').order('position')).data;
  const at = list.findIndex((q) => q.id === body.id);
  if (at < 0) throw fail(409, 'This song already left the queue. Reload the page.');
  const reserve = list[Math.max(3, at + 1)];
  if (!reserve) throw fail(409, 'No reserve songs left. The next search run adds more, or use your own link.');
  changed(await db.from('jb_queue').update({ position: list[at].position, updated_at: now() }).eq('id', reserve.id).eq('status', 'queued').select('id'));
  changed(await db.from('jb_queue').update({ status: 'passed', updated_at: now() }).eq('id', body.id).eq('status', 'queued').select('id'));
  return { ...await load(), swappedIn: reserve.id, oldPosition: reserve.position };
}

async function queueUndo(body) {
  changed(await db.from('jb_queue').update({ status: 'queued', updated_at: now() }).eq('id', songId(body.id)).eq('status', 'passed').select('id'));
  if (body.swappedIn && Number.isInteger(body.oldPosition)) {
    ok(await db.from('jb_queue').update({ position: body.oldPosition }).eq('id', songId(body.swappedIn)).eq('status', 'queued'));
  }
  return load();
}

// Puts a song of Haranga's own choice in this place
async function queueReplace(body) {
  const youtubeId = needYouTubeId(body.url);
  const old = ok(await db.from('jb_queue').select('id, position').eq('id', songId(body.id)).eq('status', 'queued').maybeSingle()).data;
  if (!old) throw fail(409, 'This song already left the queue. Reload the page.');
  const meta = await youtubeMeta(youtubeId);
  const m = meta.name.match(/^(.+?)\s[-–—]\s(.+)$/);
  const row = {
    position: old.position, youtube_id: youtubeId, artist: m ? m[1] : meta.author || meta.name, title: m ? m[2] : meta.name,
    end_s: 240, source_name: 'Your pick', source_url: null,
  };
  const saved = await db.from('jb_queue').insert(row);
  if (saved.error && saved.error.code === '23505') throw fail(409, 'This video is already in the queue, or was there before');
  ok(saved);
  ok(await db.from('jb_queue').update({ status: 'passed', updated_at: now() }).eq('id', old.id));
  return load();
}

// On the channel right now, posted by @jukboxx. It keeps its place in the Instagram queue.
async function queueLive(body) {
  const q = ok(await db.from('jb_queue').select('*').eq('id', songId(body.id)).neq('status', 'passed').maybeSingle()).data;
  if (!q) throw fail(409, 'This song already left the queue. Reload the page.');
  const id = 'q-' + q.youtube_id + '-' + Date.now().toString(36);
  await insertLive({
    id, youtube_id: q.youtube_id, name: q.artist + ' - ' + q.title, nickname: '@jukboxx',
    comments: q.comments, end_s: q.end_s, source: 'auto',
  });
  ok(await db.from('jb_queue').update({ live_id: id, updated_at: now() }).eq('id', q.id));
  return load();
}

// ---------- social posts ----------

// Saves a request. The hourly run makes the Buffer drafts; nothing is published from here.
async function createPost(body) {
  const id = songId(body.id);
  const f = songFields(body.fields);
  const picked = messages(body.picked);
  if (picked.length !== 3) throw fail(400, 'Choose exactly 3 comments');
  if (body.kind !== 'built-in') {
    const row = ok(await db.from('jb_recommendations').select('source, instagram_consent').eq('id', id).maybeSingle()).data;
    if (!row) throw fail(409, 'This changed in the meantime. Reload the page.');
    if ((row.source === 'form' || row.source === 'dm') && !row.instagram_consent) {
      throw fail(403, 'This person did not agree to an Instagram post');
    }
  }
  const saved = await db.from('jb_social_posts').insert({
    song_id: id, youtube_id: f.youtubeId, name: f.name, posted_by: f.by, comments: picked,
  });
  if (saved.error && saved.error.code === '23505') throw fail(409, 'A social post for this song is already being made');
  ok(saved);
  return load();
}

async function cancelPost(body) {
  const res = ok(await db.from('jb_social_posts').update({ status: 'cancelled', updated_at: now() })
    .eq('id', songId(body.id)).eq('status', 'requested').select('id'));
  if (!res.data.length) throw fail(409, 'Too late to cancel, the post is already being made. You can delete the draft in Buffer.');
  return load();
}

// ---------- helpers ----------

function ok(res) {
  if (res.error) throw new Error(res.error.message);
  return res;
}
function changed(res) {
  if (res.error && res.error.code === '23505') throw fail(409, 'This video is already on the channel');
  if (!ok(res).data.length) throw fail(409, 'This changed in the meantime. Reload the page.');
}
function now() { return new Date().toISOString(); }
function hex(b) { return b.toString(16).padStart(2, '0'); }

function songId(v) {
  if (!/^[\w-]{1,80}$/.test(String(v || ''))) throw fail(400, 'Missing song');
  return String(v);
}
function text(v, max) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max).replace(/[\ud800-\udbff]$/, '');
}
function nick(v) {
  const n = text(v, 40).replace(/\s+/g, '');
  return n && !n.startsWith('@') ? '@' + n : n;
}
function messages(v) {
  return (Array.isArray(v) ? v : []).map((c) => text(c, 400)).filter(Boolean).slice(0, 8);
}
function seconds(v, fallback) {
  const n = parseInt(v, 10);
  return Number.isFinite(n) && n >= 0 ? Math.min(n, 3600) : fallback;
}
function songFields(f) {
  f = f || {};
  const out = {
    youtubeId: needYouTubeId(f.url), name: text(f.name, 160), by: nick(f.by),
    comments: messages(f.comments), start: seconds(f.start, 0), end: seconds(f.end, 0),
  };
  if (!out.name) throw fail(400, 'The song needs a name');
  if (!out.by) throw fail(400, 'Add who posted it');
  if (out.end && out.end <= out.start) throw fail(400, 'The end has to be after the start');
  return out;
}

function needYouTubeId(input) {
  const s = String(input || '').trim();
  if (YT_ID.test(s)) return s;
  const m = s.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  if (!m) throw fail(400, 'Please paste a valid YouTube link');
  return m[1];
}

async function youtubeMeta(id) {
  const res = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id));
  if (!res.ok) throw fail(400, 'That video can\'t be played on other sites');
  const data = await res.json();
  const title = text(data.title, 160)
    .replace(/\s*[\(\[](official\s*(music\s*)?(video|audio|visuali[sz]er|lyric video)|lyric video|lyrics|audio|hd|4k|visuali[sz]er|music video)[\)\]]/gi, '')
    .replace(/\s{2,}/g, ' ').trim();
  const author = text(data.author_name, 100).replace(/VEVO$/i, '').replace(/\s*-\s*Topic$/i, '').trim();
  const named = /\s[-–—]\s/.test(title) || !author || title.toLowerCase().includes(author.toLowerCase());
  return { name: (named ? title : author + ' - ' + title).slice(0, 160) || id, author };
}

function visitorIp(request) {
  return request.headers.get('cf-connecting-ip') ||
    (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
}
async function hmac(value) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(SERVICE_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(value)))].map(hex).join('');
}
async function sha256(value) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))].map(hex).join('');
}

async function readJson(request) {
  let body = null;
  try { body = await request.json(); } catch (e) { /* handled below */ }
  if (!body || typeof body !== 'object') throw fail(400, 'Invalid request');
  return body;
}
function fail(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}
function corsHeaders(request) {
  const origin = request.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': ORIGINS.some((o) => o.test(origin)) ? origin : 'https://jukboxx.vercel.app',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey, x-admin-token',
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
