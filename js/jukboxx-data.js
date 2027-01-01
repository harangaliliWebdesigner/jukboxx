// Shared data layer for the channel and the chart.
// Song catalogue = js/songs.js (window.JB_SONGS) + songs recommended through the form (from the API).
// Likes shown = the song's starting likes (from the old CMS) + likes stored by the API.
(function () {
  var CONFIG = window.JB_CONFIG || {};
  var API = (CONFIG.apiUrl || '').replace(/\/+$/, '');
  var API_HEADERS = { 'Content-Type': 'application/json' };
  if (CONFIG.apiKey) API_HEADERS.Authorization = 'Bearer ' + CONFIG.apiKey;
  var LIKED_KEY = 'jb-liked-v2';
  var LOCAL_LIKES_KEY = 'jb-local-likes';
  var VOTER_KEY = 'jb-voter';

  function store(key, value) {
    try {
      if (value === undefined) return JSON.parse(localStorage.getItem(key) || 'null');
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) { return null; }
  }

  function voterId() {
    var id = store(VOTER_KEY);
    if (!id) {
      id = 'v' + Math.random().toString(36).slice(2) + Date.now().toString(36);
      store(VOTER_KEY, id);
    }
    return id;
  }

  function likedMap() { return store(LIKED_KEY) || {}; }
  function setLiked(id, on) {
    var m = likedMap();
    if (on) m[id] = 1; else delete m[id];
    store(LIKED_KEY, m);
  }

  function splitName(name) {
    var m = String(name || '').match(/^(.+?)\s[-–—]\s(.+)$/);
    return m ? { artist: m[1].trim(), title: m[2].trim() } : { artist: '', title: name || '' };
  }

  function normalise(s) {
    var parts = splitName(s.name);
    return {
      id: s.id,
      itemId: s.id,
      youtubeId: s.youtubeId,
      name: s.name,
      title: parts.title,
      artist: parts.artist,
      by: s.by || '',
      comments: (s.comments || []).filter(Boolean),
      startTime: parseInt(s.start || 0, 10) || 0,
      endTime: parseInt(s.end || 0, 10) || 0,
      baseLikes: parseInt(s.likes || 0, 10) || 0,
      likes: parseInt(s.likes || 0, 10) || 0,
      videoUrl: s.videoUrl || ('https://www.youtube.com/watch?v=' + s.youtubeId),
      spotify: s.spotify || '',
      source: s.source || ''
    };
  }

  function fetchJSON(url, opts, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var t = setTimeout(function () { if (!done) { done = true; reject(new Error('timeout')); } }, timeoutMs || 4000);
      fetch(url, opts).then(function (r) {
        return r.json().then(function (body) {
          if (done) return;
          done = true; clearTimeout(t);
          if (!r.ok) { var e = new Error(body && body.message || 'Request failed'); e.body = body; e.status = r.status; reject(e); }
          else resolve(body);
        });
      }).catch(function (err) { if (!done) { done = true; clearTimeout(t); reject(err); } });
    });
  }

  // Changes made in the dashboard (/admin) to the songs in js/songs.js
  function applyEdits(list, edits) {
    var byId = {};
    edits.forEach(function (e) { byId[e.id] = e; });
    return list.filter(function (s) { return !(byId[s.id] && byId[s.id].hidden); }).map(function (s) {
      var e = byId[s.id];
      if (!e || !e.youtubeId) return s;
      return normalise({
        id: s.id, youtubeId: e.youtubeId, name: e.name, by: e.by, comments: e.comments, start: e.start, end: e.end,
        likes: s.baseLikes, spotify: s.spotify, source: s.source
      });
    });
  }

  // Loads the catalogue. Always resolves (falls back to the static songs).
  function load() {
    var base = (window.JB_SONGS || []).map(normalise);
    if (!API) return Promise.resolve(applyLocalLikes(base));
    return fetchJSON(API + '/api/state', { cache: 'no-store', headers: API_HEADERS }, 3500).then(function (state) {
      base = applyEdits(base, state.edits || []);
      var known = {};
      base.forEach(function (s) { known[s.youtubeId] = true; });
      (state.songs || []).forEach(function (s) {
        if (!known[s.youtubeId]) { base.push(normalise(s)); known[s.youtubeId] = true; }
      });
      var likes = state.likes || {};
      api.remoteLikes = likes;
      base.forEach(function (s) { s.likes = s.baseLikes + (likes[s.id] || 0); });
      api.online = true;
      return base;
    }).catch(function (err) {
      console.warn('Jukboxx: API not reachable, using built-in songs only.', err && err.message);
      return applyLocalLikes(base);
    });
  }

  // Without an API, remember likes in this browser only
  function applyLocalLikes(list) {
    var local = store(LOCAL_LIKES_KEY) || {};
    list.forEach(function (s) { s.likes = s.baseLikes + (local[s.id] || 0); });
    return list;
  }

  // Toggle a like. Returns a promise for the new total.
  function toggleLike(song) {
    var on = !likedMap()[song.id];
    setLiked(song.id, on);
    song.likes = Math.max(0, song.likes + (on ? 1 : -1));
    if (!API || !api.online) {
      var local = store(LOCAL_LIKES_KEY) || {};
      local[song.id] = Math.max(0, (local[song.id] || 0) + (on ? 1 : -1));
      store(LOCAL_LIKES_KEY, local);
      return Promise.resolve({ likes: song.likes, liked: on });
    }
    return fetchJSON(API + '/api/like', {
      method: 'POST',
      headers: API_HEADERS,
      body: JSON.stringify({ itemId: song.id, voter: voterId(), action: on ? 'like' : 'unlike' })
    }, 6000).then(function (res) {
      song.likes = song.baseLikes + (res.likes || 0);
      return { likes: song.likes, liked: on };
    }).catch(function (err) {
      console.warn('Jukboxx: like not saved', err && err.message);
      return { likes: song.likes, liked: on };
    });
  }

  function recommend(payload) {
    if (!API) return Promise.reject(new Error('Recommendations are not switched on yet.'));
    return fetchJSON(API + '/api/recommend', {
      method: 'POST',
      headers: API_HEADERS,
      body: JSON.stringify(payload)
    }, 12000).then(function (res) {
      if (res.song) res.song = normalise(res.song);
      return res;
    });
  }

  // Likes for anything with an id (songs, wall posts)
  function likesFor(id) {
    if (api.online) return api.remoteLikes[id] || 0;
    return (store(LOCAL_LIKES_KEY) || {})[id] || 0;
  }

  var api = {
    online: false,
    remoteLikes: {},
    likesFor: likesFor,
    load: load,
    isLiked: function (id) { return !!likedMap()[id]; },
    toggleLike: toggleLike,
    recommend: recommend,
    normalise: normalise,
    applyEdits: applyEdits,
    hasApi: function () { return !!API; }
  };
  window.JB_DATA = api;
})();
