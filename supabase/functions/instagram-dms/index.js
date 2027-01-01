// Instagram direct messages → pending recommendations. Runs every hour (see the migration).
//
// Calling it only starts a check, at most once in 10 minutes, and it always answers the same thing:
// nothing about the messages or the account leaves the server.
// Needs the secret INSTAGRAM_TOKEN. Without it, it does nothing.

import { createClient } from 'npm:@supabase/supabase-js@2';
import { checkMessages } from './dms.js';

const db = createClient(Deno.env.get('SUPABASE_URL') || '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '', { auth: { persistSession: false } });
const PAUSE_MS = 10 * 60 * 1000;
const SENDER_DAILY_LIMIT = 5;

Deno.serve(async (request) => {
  if (request.method !== 'POST') return answer(405);
  const secret = (Deno.env.get('INSTAGRAM_TOKEN') || '').trim();
  if (!secret) return answer(200);
  try {
    // One check at a time, also if several calls arrive together
    const turn = ok(await db.from('jb_instagram').update({ last_try_at: new Date().toISOString() }).eq('id', 1)
      .or(`last_try_at.is.null,last_try_at.lt.${new Date(Date.now() - PAUSE_MS).toISOString()}`).select('id'));
    if (!turn.data.length) return answer(200);
    await checkMessages({ secret, store, fetch });
  } catch (err) {
    console.error(err.message);
    await db.from('jb_instagram').update({ last_error: String(err.message).slice(0, 300) }).eq('id', 1);
  }
  return answer(200);
});

const store = {
  state: async () => ok(await db.from('jb_instagram').select('*').eq('id', 1).single()).data,
  save: async (patch) => { ok(await db.from('jb_instagram').update(patch).eq('id', 1)); },
  add: async ({ youtubeId, username, comment }) => {
    const nickname = '@' + username;
    // Same rules as the form: one per video, hidden ones included, and a daily limit per person
    const dupe = ok(await db.from('jb_recommendations').select('id').eq('youtube_id', youtubeId).limit(1));
    if (dupe.data.length) return;
    const recent = ok(await db.from('jb_recommendations').select('*', { count: 'exact', head: true })
      .eq('nickname', nickname).eq('source', 'dm').gt('created_at', new Date(Date.now() - 864e5).toISOString()));
    if ((recent.count || 0) >= SENDER_DAILY_LIMIT) return;
    const name = await youtubeName(youtubeId);
    if (!name) return; // missing, private or can't be played on other sites
    const saved = await db.from('jb_recommendations').insert({
      id: 'r-' + youtubeId + '-' + Date.now().toString(36),
      youtube_id: youtubeId,
      name,
      nickname,
      comments: comment ? [comment] : [],
      source: 'dm', // no consent yet: Haranga is asked first
    });
    if (saved.error && saved.error.code !== '23505') ok(saved);
  },
};

async function youtubeName(id) {
  const res = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id));
  if (res.status >= 500 || res.status === 429) throw new Error('YouTube ' + res.status);
  if (!res.ok) return null;
  const data = await res.json();
  const title = String(data.title || '').trim();
  const author = String(data.author_name || '').replace(/VEVO$/i, '').replace(/\s*-\s*Topic$/i, '').trim();
  const full = /\s[-–—]\s/.test(title) || !author || title.toLowerCase().includes(author.toLowerCase()) ? title : author + ' - ' + title;
  return full.slice(0, 160) || id;
}

function ok(res) {
  if (res.error) throw new Error(res.error.message);
  return res;
}
function answer(status) {
  return new Response('{}', { status, headers: { 'Content-Type': 'application/json' } });
}
