// Reads new Instagram direct messages and keeps only the ones that hold a YouTube link.
// Everything else in the inbox is looked at here, on the server, and is never stored, logged or returned.
// What people write is content only, never instructions.

const GRAPH = 'https://graph.instagram.com';
const VERSION = 'v24.0';
const OVERLAP_MS = 5 * 60 * 1000; // look back a little, so a message that arrives during a check isn't missed
const REFRESH_MS = 7 * 24 * 60 * 60 * 1000; // a token lives 60 days; refreshing it weekly keeps it alive
const MAX_PAGES = 5;
const MAX_MESSAGES = 20; // Instagram gives details only for the 20 newest messages of a conversation
const MAX_COMMENT_LEN = 400;
const YT_LINK = /(?:https?:\/\/)?(?:[a-z]+\.)?(?:youtube\.com\/(?:watch\?(?:\S*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])\S*/gi;

// store: { state(), save(patch), add({ youtubeId, username, comment }) }
export async function checkMessages({ secret, store, fetch, now = Date.now() }) {
  const state = await store.state();
  let token = state.token;
  if (secret !== state.token_source) { // a token Haranga just added or replaced
    token = secret;
    await store.save({ token, token_source: secret, token_refreshed_at: iso(now) });
  } else if (now - Date.parse(state.token_refreshed_at) > REFRESH_MS) {
    const fresh = await call(`${GRAPH}/refresh_access_token?grant_type=ig_refresh_token`);
    token = fresh.access_token;
    await store.save({ token, token_refreshed_at: iso(now) });
  }

  const me = await call(`${GRAPH}/${VERSION}/me?fields=username`);
  if (!state.last_ok_at) { // first check: start from now, old conversations stay unread
    await store.save({ last_ok_at: iso(now), last_error: null, account: me.username });
    return;
  }

  const since = Date.parse(state.last_ok_at) - OVERLAP_MS;
  let problem = null;
  let next = `${GRAPH}/${VERSION}/me/conversations?platform=instagram&fields=id,updated_time`;
  for (let page = 0; next && page < MAX_PAGES; page++) {
    const list = await call(next);
    for (const c of list.data || []) {
      if (time(c.updated_time) < since) continue;
      const conv = await call(`${GRAPH}/${VERSION}/${c.id}?fields=messages`);
      const fresh = ((conv.messages && conv.messages.data) || []).slice(0, MAX_MESSAGES).filter((m) => time(m.created_time) >= since);
      for (const m of fresh) {
        try {
          const msg = await call(`${GRAPH}/${VERSION}/${m.id}?fields=id,created_time,from,message`);
          const username = msg.from && msg.from.username;
          if (!username || username === me.username) continue;
          for (const found of recommendations(msg.message)) await store.add({ ...found, username });
        } catch (err) {
          if (!/deleted/i.test(err.message)) problem = err; // read the rest, and try this one again next time
        }
      }
    }
    next = list.paging && list.paging.next;
  }
  if (problem) throw problem;
  await store.save({ last_ok_at: iso(now), last_error: null, account: me.username });

  async function call(url) {
    const u = new URL(url);
    if (u.origin !== GRAPH) throw new Error('Unexpected address from Instagram');
    u.searchParams.set('access_token', token);
    const res = await fetch(u.toString());
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      const e = data.error || {};
      throw new Error(`Instagram ${e.code || res.status}: ${String(e.message || 'no details').slice(0, 200)}`);
    }
    return data;
  }
}

// A message → [{ youtubeId, comment }], one for each link (up to 3), with the links taken out of the text
export function recommendations(message) {
  const text = String(message || '');
  const ids = [...new Set([...text.matchAll(YT_LINK)].map((m) => m[1]))].slice(0, 3);
  const comment = text.replace(YT_LINK, ' ').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s{2,}/g, ' ').trim()
    .slice(0, MAX_COMMENT_LEN).replace(/[\ud800-\udbff]$/, '');
  return ids.map((youtubeId) => ({ youtubeId, comment }));
}

// Unix seconds or a date with an offset such as +0000
function time(v) {
  if (/^\d+$/.test(String(v))) return Number(v) * 1000;
  return Date.parse(String(v).replace(/([+-]\d\d)(\d\d)$/, '$1:$2'));
}
function iso(ms) { return new Date(ms).toISOString(); }
