// Jukboxx admin dashboard. Everything shown or changed here goes through the jukboxx-admin
// function, which checks the sign-in. Text from visitors is only ever set as text, never as HTML.
(function () {
  var CONFIG = window.JB_CONFIG;
  var API = CONFIG.apiUrl.replace(/jukboxx-api\/?$/, 'jukboxx-admin');
  var TOKEN_KEY = 'jb-admin-token';
  var BUFFER_URL = 'https://publish.buffer.com/';
  var NEXT_COUNT = 3;
  var TZ = 'Asia/Jerusalem';
  // When the search automation prepares a video: Sunday, Tuesday, Thursday at 11:17
  var RUN_DAYS = ['Sun', 'Tue', 'Thu'];
  var RUN_TIME = '11:17';

  var data = null;
  var work = {}; // song id → comments being edited or chosen: { items: [{ text, picked }], dirty }
  var COMMENTS = 5;
  var PICKS = 3;
  var health = {}; // youtubeId → ok | blocked | unknown
  var $ = function (id) { return document.getElementById(id); };

  // ---------- small helpers ----------
  function el(tag, props) {
    var node = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      if (k === 'onclick') node.addEventListener('click', props[k]);
      else if (k in node) node[k] = props[k];
      else node.setAttribute(k, props[k]);
    });
    for (var i = 2; i < arguments.length; i++) if (arguments[i] != null) node.append(arguments[i]);
    return node;
  }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  function token(value) {
    if (value === undefined) return localStorage.getItem(TOKEN_KEY) || '';
    if (value) localStorage.setItem(TOKEN_KEY, value); else localStorage.removeItem(TOKEN_KEY);
  }

  function call(action, fields) {
    return fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + CONFIG.apiKey, 'x-admin-token': token() },
      body: JSON.stringify(Object.assign({}, fields, { action: action }))
    }).catch(function () {
      throw new Error('No connection to the server. Nothing was changed.');
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        if (res.ok) return body;
        if (res.status === 401 && action !== 'login') { token(''); showLogin(); }
        throw new Error(body.message || 'Something went wrong');
      });
    });
  }

  // Runs a change, redraws, and offers Undo. The pressed button is off meanwhile.
  function change(button, action, fields, done, undo) {
    button.disabled = true;
    return call(action, fields).then(function (res) {
      data = res;
      render();
      toast(done, undo && function () { undo(res); });
      return res;
    }).catch(function (err) { button.disabled = false; toast(err.message); });
  }

  var toastTimer;
  function toast(text, undo) {
    var box = $('toast');
    box.replaceChildren(el('span', { dir: 'auto' }, text));
    if (undo) box.append(el('button', { onclick: function () { box.hidden = true; undo(); } }, 'Undo'));
    box.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { box.hidden = true; }, undo ? 10000 : 5000);
  }
  function undoCall(action, fields, text) {
    call(action, fields).then(function (res) { data = res; render(); toast(text); }, function (err) { toast(err.message); });
  }

  // ---------- songs ----------
  // One list from both places: js/songs.js with its edits, and the database
  function songs() {
    var originals = (window.JB_SONGS || []).map(window.JB_DATA.normalise);
    var hidden = {};
    data.edits.forEach(function (e) { if (e.hidden) hidden[e.song_id] = true; });
    var edits = data.edits.map(function (e) { return Object.assign({ id: e.song_id, hidden: false }, e.edit); });
    var list = window.JB_DATA.applyEdits(originals, edits).map(function (s) {
      s.kind = 'built-in';
      s.status = hidden[s.id] ? 'hidden' : 'live';
      return s;
    });
    data.songs.forEach(function (r) {
      var s = window.JB_DATA.normalise({
        id: r.id, youtubeId: r.youtube_id, name: r.name, by: r.nickname, comments: r.comments, start: r.start_s, end: r.end_s
      });
      s.kind = 'database';
      s.status = r.status;
      s.instagram = r.instagram_status;
      s.consent = r.instagram_consent;
      s.noInstagram = (r.source === 'form' || r.source === 'dm') && !r.instagram_consent;
      s.from = r.source;
      s.added = r.created_at;
      list.push(s);
    });
    list.forEach(function (s) { s.likes = s.baseLikes + (data.likes[s.id] || 0); });
    return list;
  }

  function thumb(youtubeId, name) {
    return el('button', { className: 'thumb', type: 'button', 'aria-label': 'Play ' + name, onclick: function () { play(youtubeId, name); } },
      el('img', { src: 'https://i.ytimg.com/vi/' + youtubeId + '/mqdefault.jpg', alt: '', loading: 'lazy' }));
  }

  function row(s, meta, actions, likes) {
    return el('div', { className: 'row' },
      thumb(s.youtubeId, s.name),
      el('div', { className: 'info' },
        el('div', { className: 'name', dir: 'auto' }, s.name),
        meta),
      likes ? el('div', { className: 'likes' }, plural(s.likes, 'like', 'likes')) : null,
      actions.reduce(function (box, a) { box.append(a); return box; }, el('div', { className: 'row-actions' })));
  }

  // A song with its comments under it
  function song(s, meta, actions, likes) {
    return el('div', { className: 'song' }, row(s, meta, actions, likes), commentsEditor(s, true));
  }

  // ---------- comments: edit in place, choose three, make a social post ----------
  function workFor(s) {
    var w = work[s.id];
    var same = w && w.items.length === s.comments.length && w.items.every(function (c, i) { return c.text === s.comments[i]; });
    if (!w || (!w.dirty && !same)) {
      var picked = w ? w.items.filter(function (c) { return c.picked; }).map(function (c) { return c.text; }) : [];
      w = work[s.id] = { dirty: false, items: s.comments.map(function (t) { return { text: t, picked: picked.indexOf(t) >= 0 }; }) };
    }
    return w;
  }
  function songPayload(s, comments) {
    return { id: s.id, kind: s.kind, fields: { name: s.name, url: s.youtubeId, by: s.by, start: s.startTime, end: s.endTime, comments: comments } };
  }
  function saveComments(s, w) {
    w.items = w.items.filter(function (c) { return c.text.trim(); });
    var comments = w.items.map(function (c) { return c.text = c.text.trim(); });
    var saved = s.kind === 'queue'
      ? call('queueSave', { id: s.id, fields: { artist: s.artist, title: s.title, comments: comments } })
      : call('saveSong', songPayload(s, comments));
    return saved.then(function (res) { w.dirty = false; data = res; });
  }

  function commentsEditor(s, canPost) {
    var w = workFor(s);
    var post = (data.posts || []).find(function (p) { return p.song_id === s.id; });
    var open = post && (post.status === 'requested' || post.status === 'drafting');
    var choose = canPost && !open && !s.noInstagram;
    var list = el('ul', { className: 'comments' });
    var foot = el('div', { className: 'comments-foot' });

    function chosen() { return w.items.filter(function (c) { return c.picked && c.text.trim(); }); }

    function busy(button, work, done) {
      button.disabled = true;
      work.then(function () { render(); toast(done); }, function (err) { drawFoot(); toast(err.message); });
    }

    function drawFoot() {
      var count = chosen().length;
      list.querySelectorAll('input').forEach(function (box) { box.disabled = count >= PICKS && !box.checked; });
      foot.replaceChildren();
      if (choose) {
        foot.append(count === PICKS
          ? el('button', { className: 'btn main', onclick: function (e) {
            var picked = chosen().map(function (c) { return c.text.trim(); });
            busy(e.target, (w.dirty ? saveComments(s, w) : Promise.resolve()).then(function () {
              return call('createPost', Object.assign(songPayload(s, w.items.map(function (c) { return c.text; })), { picked: picked }));
            }).then(function (res) {
              data = res;
              w.items.forEach(function (c) { c.picked = false; });
            }), 'Social post requested');
          } }, 'Create social post')
          : el('span', { className: 'note' }, count ? count + ' of ' + PICKS + ' chosen' : 'Choose ' + PICKS + ' comments for a social post'));
      }
      if (w.dirty) foot.append(el('button', { className: 'btn', onclick: function (e) { busy(e.target, saveComments(s, w), 'Comments saved'); } }, 'Save comments'));
      if (w.items.length < COMMENTS) foot.append(el('button', { className: 'btn quiet', onclick: function () {
        w.items.push({ text: '', picked: false });
        w.dirty = true;
        drawList();
        list.lastChild.querySelector('textarea').focus();
      } }, 'Add a comment'));
    }

    function drawList() {
      list.replaceChildren.apply(list, w.items.map(function (c, i) {
        var grow = el('div', { className: 'grow' });
        grow.dataset.text = c.text;
        var area = el('textarea', { value: c.text, rows: 1, maxLength: 400, dir: 'auto', 'aria-label': 'Comment ' + (i + 1) + ' of ' + s.name });
        area.addEventListener('input', function () {
          c.text = area.value.replace(/\n/g, ' ');
          grow.dataset.text = area.value;
          w.dirty = true;
          drawFoot();
        });
        grow.append(area);
        var box = null;
        if (choose) {
          var input = el('input', { type: 'checkbox', checked: c.picked, 'aria-label': 'Use comment ' + (i + 1) + ' in a social post' });
          input.addEventListener('change', function () { c.picked = input.checked; drawFoot(); });
          box = el('label', { className: 'pick' }, input);
        }
        return el('li', {}, box, grow);
      }));
      drawFoot();
    }
    drawList();
    return el('div', { className: 'comments-box' }, list, foot,
      canPost && s.noInstagram ? el('p', { className: 'note' }, 'This person did not agree to Instagram, so there is no social post for this song.') : null,
      canPost && post ? postStatus(post) : null);
  }

  function postStatus(post) {
    var text = {
      requested: 'Social post requested. The drafts reach Buffer within about an hour, between 8:41 and 22:41.',
      drafting: 'The social post is being made now.',
      drafted: 'The social post is ready in Buffer. Publish it from there.',
      published: 'The social post is published.',
      failed: 'The social post could not be made. ' + (post.note || 'Try again.')
    }[post.status];
    return el('div', { className: 'post-status' }, el('span', { dir: 'auto' }, text),
      post.status === 'requested' ? el('button', { className: 'btn quiet', onclick: function (e) {
        change(e.target, 'cancelPost', { id: post.id }, 'The social post was cancelled');
      } }, 'Cancel') : null,
      post.status === 'drafted' ? bufferLink() : null);
  }

  function clock(sec) { return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); }

  // ---------- drawing ----------
  function render() {
    var all = songs();
    var live = all.filter(function (s) { return s.status === 'live'; });
    var waiting = all.filter(function (s) { return s.status === 'pending'; });
    var removed = all.filter(function (s) { return s.status === 'hidden'; });

    var likes = live.reduce(function (n, s) { return n + s.likes; }, 0);
    var minutes = Math.round(live.reduce(function (n, s) {
      return n + (s.endTime > s.startTime ? s.endTime - s.startTime : CONFIG.defaultDuration);
    }, 0) / 60);
    $('summary').replaceChildren(
      el('b', {}, plural(live.length, 'song', 'songs')), ' on the channel, ',
      el('b', {}, minutes + ' minutes'), ' of music, ',
      el('b', {}, plural(likes, 'like', 'likes')), ' and ',
      el('b', {}, String(waiting.length)), ' waiting for your approval.');

    renderNext(live);
    renderWaiting(waiting);
    renderChannel(live);
    fill($('removed-list'), removed.map(function (s) {
      return row(s, el('div', { className: 'meta', dir: 'auto' }, s.by), [
        el('button', { className: 'btn', onclick: function (e) {
          change(e.target, 'restoreSong', { id: s.id, kind: s.kind }, s.name + ' is back on the channel');
        } }, 'Put back')
      ]);
    }), 'Nothing here. Songs you delete can be put back from this list.');
    $('removed-count').textContent = removed.length ? '(' + removed.length + ')' : '';
  }

  function fill(box, nodes, emptyText) {
    if (nodes.length) box.replaceChildren.apply(box, nodes);
    else box.replaceChildren(el('p', { className: 'empty' }, emptyText));
  }

  function runDates(count) {
    var dates = [], now = new Date();
    for (var i = 0; dates.length < count && i < 30; i++) {
      var d = new Date(now.getTime() + i * 86400000);
      var day = d.toLocaleDateString('en-US', { weekday: 'short', timeZone: TZ });
      if (RUN_DAYS.indexOf(day) < 0) continue;
      var time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TZ });
      if (i === 0 && time >= RUN_TIME) continue;
      dates.push(d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: TZ }) + ', ' + RUN_TIME);
    }
    return dates;
  }

  function renderNext(live) {
    var queued = data.queue.filter(function (q) { return q.status === 'queued'; });
    var next = queued.slice(0, NEXT_COUNT);
    var reserves = Math.max(0, queued.length - NEXT_COUNT);
    var dates = runDates(NEXT_COUNT);
    var onAir = {};
    live.forEach(function (s) { onAir[s.youtubeId] = s; });

    $('reserves').textContent = reserves
      ? plural(reserves, 'more song', 'more songs') + ' ready to swap in'
      : 'No songs left to swap in. The next search run adds more.';

    fill($('next-list'), next.map(function (q, i) {
      var name = q.artist + ' - ' + q.title;
      var song = onAir[q.youtube_id];
      var editor = commentsEditor({ id: q.id, kind: 'queue', name: name, artist: q.artist, title: q.title, comments: q.comments }, false);
      var source = q.source_url && /^https:\/\//.test(q.source_url)
        ? el('a', { href: q.source_url, target: '_blank', rel: 'noopener' }, q.source_name) : q.source_name;

      return el('article', { className: 'card' },
        thumb(q.youtube_id, name),
        el('div', { className: 'card-body' },
          el('div', { className: 'when' }, dates[i]),
          el('div', {},
            el('h3', { dir: 'auto' }, q.title),
            el('div', { className: 'by', dir: 'auto' }, q.artist)),
          editor,
          source ? el('p', { className: 'note' }, 'Found in: ', source) : null,
          el('div', { className: 'actions' },
            song ? el('div', { className: 'onair' }, 'On the channel now')
              : el('button', { className: 'btn main', onclick: function (e) {
                change(e.target, 'queueLive', { id: q.id }, name + ' is on the channel', function (res) {
                  var item = res.queue.find(function (x) { return x.id === q.id; });
                  undoCall('removeSong', { id: item.live_id, kind: 'database' }, name + ' is off the channel');
                });
              } }, 'Push live now'),
            el('button', { className: 'btn', onclick: function (e) {
              if (!reserves) return replaceDialog(q);
              change(e.target, 'queueSwap', { id: q.id }, name + ' was swapped for another song', function (res) {
                undoCall('queueUndo', { id: q.id, swappedIn: res.swappedIn, oldPosition: res.oldPosition }, name + ' is back');
              });
            } }, 'Find a different one'),
            el('button', { className: 'btn', onclick: function () { queueDialog(q); } }, 'Edit'),
            el('button', { className: 'btn quiet', onclick: function () { replaceDialog(q); } }, 'Use my own link'))));
    }), 'No videos planned. The next search run adds new ones.');

    var drafts = data.queue.filter(function (q) { return q.status === 'drafted'; }).map(function (q) {
      return row({ youtubeId: q.youtube_id, name: q.artist + ' - ' + q.title },
        el('div', { className: 'meta' }, 'Instagram draft ready in Buffer'), [bufferLink()]);
    });
    $('drafts').replaceChildren.apply($('drafts'), drafts);
  }

  function bufferLink() {
    return el('button', { className: 'btn', onclick: function () { window.open(BUFFER_URL, '_blank', 'noopener'); } }, 'Open Buffer');
  }

  function renderWaiting(list) {
    fill($('waiting-list'), list.map(function (s) {
      var instagram = s.from === 'dm' ? 'Sent in a direct message. Ask the sender before you put it up.'
        : s.instagram === 'drafted' ? 'Instagram draft ready in Buffer'
        : s.consent ? 'Agreed to an Instagram post' : 'Channel only, no Instagram';
      var actions = [
        el('button', { className: 'btn main', onclick: function (e) {
          change(e.target, 'approve', { id: s.id }, s.name + ' is on the channel');
        } }, 'Put on channel'),
        el('button', { className: 'btn', onclick: function () { songDialog(s); } }, 'Edit'),
        el('button', { className: 'btn quiet', onclick: function (e) { remove(e.target, s); } }, 'Delete')
      ];
      if (s.instagram === 'drafted') actions.splice(1, 0, bufferLink());
      return song(s, el('div', { className: 'meta' },
        el('bdi', {}, s.by), '. ' + instagram), actions);
    }), 'No recommendations are waiting.');
  }

  function renderChannel(live) {
    var q = $('search').value.trim().toLowerCase();
    var sort = $('sort').value;
    var list = live.filter(function (s) { return !q || (s.name + ' ' + s.by).toLowerCase().indexOf(q) >= 0; });
    list.sort(function (a, b) {
      var bad = (health[b.youtubeId] === 'blocked') - (health[a.youtubeId] === 'blocked');
      return bad || (sort === 'likes' && b.likes - a.likes) || (sort === 'by' && a.by.localeCompare(b.by)) || a.name.localeCompare(b.name);
    });
    fill($('channel-list'), list.map(function (s) {
      var meta = el('div', { className: 'meta' }, el('bdi', {}, s.by),
        (s.endTime > s.startTime ? ', ' + clock(s.endTime - s.startTime) + ' on air' : '') +
        (s.instagram === 'drafted' ? '. Instagram draft ready in Buffer' : ''));
      if (health[s.youtubeId] === 'blocked') meta.append(' ', el('b', { className: 'bad' }, 'This video does not play. Edit it to change the link.'));
      return song(s, meta, [
        el('button', { className: 'btn', 'aria-label': 'Edit ' + s.name, onclick: function () { songDialog(s); } }, 'Edit'),
        el('button', { className: 'btn quiet', 'aria-label': 'Delete ' + s.name, onclick: function (e) { remove(e.target, s); } }, 'Delete')
      ], true);
    }), q ? 'No songs match your search.' : 'The channel is empty.');
  }

  function remove(button, s) {
    var wasLive = s.status === 'live';
    change(button, 'removeSong', { id: s.id, kind: s.kind }, s.name + ' was deleted',
      wasLive && function () { undoCall('restoreSong', { id: s.id, kind: s.kind }, s.name + ' is back on the channel'); });
  }

  // ---------- dialogs ----------
  var dialog = $('dialog');
  dialog.addEventListener('close', function () { dialog.replaceChildren(); });
  function openDialog() {
    dialog.replaceChildren.apply(dialog, arguments);
    dialog.showModal();
  }
  function closeButton(label) {
    return el('button', { className: 'btn quiet', type: 'button', onclick: function () { dialog.close(); } }, label);
  }

  function play(youtubeId, name) {
    openDialog(el('h2', { dir: 'auto' }, name),
      el('iframe', { src: 'https://www.youtube.com/embed/' + youtubeId + '?autoplay=1&rel=0', title: name,
        allow: 'autoplay; encrypted-media; fullscreen', referrerPolicy: 'strict-origin-when-cross-origin' }),
      el('div', { className: 'foot' }, closeButton('Close')));
  }

  var fieldId = 0;
  function field(label, name, value, props) {
    var id = 'f' + (++fieldId);
    return el('div', {}, el('label', { htmlFor: id }, label),
      el('input', Object.assign({ id: id, name: name, value: value == null ? '' : value, dir: 'auto' }, props)));
  }

  function messagesField(comments) {
    var box = el('div', {});
    function add(text) {
      var line = el('div', { className: 'message' },
        el('textarea', { name: 'comment', value: text, maxLength: 400, dir: 'auto', 'aria-label': 'Comment' }),
        el('button', { className: 'btn quiet', type: 'button', onclick: function () { line.remove(); } }, 'Delete'));
      box.append(line);
    }
    comments.forEach(add);
    return el('div', {}, el('label', {}, 'Comments'), box,
      el('p', { className: 'note' }, 'A comment that starts with "@jukboxx: " is shown as written by Jukboxx.'),
      el('button', { className: 'btn', type: 'button', onclick: function () { add(''); box.lastChild.firstChild.focus(); } }, 'Add a comment'));
  }

  // A form in the dialog. It stays open with the text in it if saving fails.
  function formDialog(title, parts, submitLabel, action, fields, done) {
    var error = el('p', { className: 'error', role: 'alert' });
    var submit = el('button', { className: 'btn main' }, submitLabel);
    var form = el('form', {});
    form.append.apply(form, parts.concat(error, el('div', { className: 'foot' }, closeButton('Cancel'), submit)));
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      submit.disabled = true;
      error.textContent = '';
      var f = new FormData(form);
      call(action, fields(f)).then(function (res) {
        data = res;
        dialog.close();
        render();
        toast(done);
      }).catch(function (err) { submit.disabled = false; error.textContent = err.message; });
    });
    openDialog(el('h2', {}, title), form);
  }

  function songDialog(s) {
    formDialog('Edit song', [
      field('Song (artist - title)', 'name', s.name, { required: true, maxLength: 160 }),
      field('YouTube link', 'url', 'https://www.youtube.com/watch?v=' + s.youtubeId, { required: true }),
      field('Posted by', 'by', s.by, { required: true, maxLength: 40 }),
      el('div', { className: 'two' },
        field('Starts at second', 'start', s.startTime, { type: 'number', min: 0, max: 3600 }),
        field('Ends at second (0 = to the end)', 'end', s.endTime, { type: 'number', min: 0, max: 3600 })),
      messagesField(s.comments)
    ], 'Save', 'saveSong', function (f) {
      return { id: s.id, kind: s.kind, fields: {
        name: f.get('name'), url: f.get('url'), by: f.get('by'), start: f.get('start'), end: f.get('end'), comments: f.getAll('comment')
      } };
    }, 'Saved');
  }

  function queueDialog(q) {
    formDialog('Edit next video', [
      field('Artist', 'artist', q.artist, { required: true, maxLength: 100 }),
      field('Song', 'title', q.title, { required: true, maxLength: 120 }),
      messagesField(q.comments)
    ], 'Save', 'queueSave', function (f) {
      return { id: q.id, fields: { artist: f.get('artist'), title: f.get('title'), comments: f.getAll('comment') } };
    }, 'Saved');
  }

  function replaceDialog(q) {
    formDialog('Use my own link', [
      el('p', { className: 'note' }, 'This song takes the place of ', el('bdi', {}, q.artist + ' - ' + q.title), '.'),
      field('YouTube link', 'url', '', { required: true })
    ], 'Replace', 'queueReplace', function (f) { return { id: q.id, url: f.get('url') }; }, 'Replaced. You can add comments on its card.');
  }

  $('add').addEventListener('click', function () {
    formDialog('Add a song to the channel', [
      field('YouTube link', 'url', '', { required: true }),
      field('Posted by', 'by', '@jukboxx', { required: true, maxLength: 40 }),
      field('Ends at second', 'end', 240, { type: 'number', min: 20, max: 3600 }),
      messagesField([''])
    ], 'Put on channel', 'addSong', function (f) {
      return { url: f.get('url'), by: f.get('by'), end: f.get('end'), comments: f.getAll('comment') };
    }, 'The song is on the channel');
  });

  // ---------- checking that videos still play ----------
  $('check').addEventListener('click', function () {
    var button = $('check');
    var ids = songs().filter(function (s) { return s.status === 'live'; }).map(function (s) { return s.youtubeId; });
    var groups = [];
    for (var i = 0; i < ids.length; i += 20) groups.push(ids.slice(i, i + 20));
    button.disabled = true;
    button.textContent = 'Checking';
    Promise.all(groups.map(function (g) { return call('check', { ids: g }); })).then(function (all) {
      health = Object.assign.apply(null, [{}].concat(all.map(function (r) { return r.results; })));
      var count = function (v) { return ids.filter(function (id) { return health[id] === v; }).length; };
      render();
      var blocked = count('blocked'), unknown = count('unknown');
      toast((blocked ? plural(blocked, 'video does', 'videos do') + ' not play, listed first' : unknown ? 'No broken videos found' : 'All videos play') +
        (unknown ? '. ' + unknown + ' could not be checked' : ''));
    }).catch(function (err) { toast(err.message); }).then(function () { button.disabled = false; button.textContent = 'Check videos'; });
  });

  $('search').addEventListener('input', function () { render(); });
  $('sort').addEventListener('change', function () { render(); });

  // ---------- sign in ----------
  function show(signedIn) {
    $('login').hidden = signedIn;
    $('dash').hidden = $('nav').hidden = $('sign-out').hidden = !signedIn;
  }
  function showLogin() { if (dialog.open) dialog.close(); show(false); $('password').focus(); }

  function start() {
    return call('load').then(function (res) { data = res; render(); show(true); });
  }

  $('login-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var button = e.target.querySelector('button');
    button.disabled = true;
    $('login-error').textContent = '';
    call('login', { password: $('password').value }).then(function (res) {
      token(res.token);
      $('password').value = '';
      return start();
    }).catch(function (err) { $('login-error').textContent = err.message; }).then(function () { button.disabled = false; });
  });

  $('sign-out').addEventListener('click', function () {
    call('logout').catch(function () {}).then(function () { token(''); data = null; showLogin(); });
  });

  if (token()) start().catch(function (err) { showLogin(); $('login-error').textContent = err.message; });
  else showLogin();
})();
