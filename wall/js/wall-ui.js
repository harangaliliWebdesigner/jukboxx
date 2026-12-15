// Jukboxx Wall — shared pieces for the wall and the article page.
(function () {
  var W = window.JB_WALL || { posts: [], authors: {}, genres: {} };
  var DATA = window.JB_DATA;

  var ICON = {
    play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',
    heart: '<svg viewBox="0 0 48 48" fill="none" aria-hidden="true"><path d="M15 8C8.9 8 4 12.9 4 19c0 11 13 21 20 23.3C31 40 44 30 44 19c0-6.1-4.9-11-11-11-3.7 0-7 1.8-9 4.7A11 11 0 0 0 15 8Z" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/></svg>',
    heartFull: '<svg viewBox="0 0 48 48" fill="currentColor" aria-hidden="true"><path d="M15 8C8.9 8 4 12.9 4 19c0 11 13 21 20 23.3C31 40 44 30 44 19c0-6.1-4.9-11-11-11-3.7 0-7 1.8-9 4.7A11 11 0 0 0 15 8Z" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/></svg>',
    read: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    listen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 14v-2a9 9 0 0 1 18 0v2"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>'
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function genre(slug) { return W.genres[slug] || { name: slug || 'Music', color: '#888' }; }
  function author(slug) { return W.authors[slug] || { name: slug || 'jukboxx', motto: '', picture: '' }; }
  function initials(name) {
    return String(name || '?').split(/\s+/).map(function (w) { return w[0]; }).join('').slice(0, 2).toUpperCase();
  }
  function avatar(a, cls) {
    var letters = '<span class="avatar ' + (cls || '') + '"' + (a.picture ? ' style="display:none"' : '') + '>' + esc(initials(a.name)) + '</span>';
    if (!a.picture) return letters;
    return '<img class="avatar ' + (cls || '') + '" src="' + esc(a.picture) + '" alt="" loading="lazy" ' +
      'onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'grid\'">' + letters;
  }
  function fmtDate(d) {
    if (!d) return '';
    var dt = new Date(d + 'T12:00:00');
    return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  function postUrl(p, base) { return (base || '') + 'post.html?p=' + encodeURIComponent(p.slug); }
  function ytThumb(id) { return 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg'; }

  // Fallback art when an image is missing or can't load: genre color + title
  function fallbackArt(p, noText) {
    var c = genre(p.genre).color;
    return '<div class="fallback' + (p.rtl ? ' rtl' : '') + '" style="background:linear-gradient(135deg,' + esc(c) + ',#000 130%)">' + (noText ? '' : esc(p.title)) + '</div>';
  }

  function mediaHtml(p) {
    var g = genre(p.genre);
    var tag = '<span class="media-tag"><i class="dot" style="background:' + esc(g.color) + '"></i>' + esc(g.name) + '</span>';
    if (p.type === 'video' && p.youtube) {
      return '<div class="card-media" data-yt="' + esc(p.youtube) + '">' + tag +
        '<img src="' + ytThumb(p.youtube) + '" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement(\'div\'),{innerHTML:this.dataset.fb}).firstChild)" data-fb="' + esc(fallbackArt(p, true)) + '">' +
        '<button class="play" type="button" aria-label="Play video">' + ICON.play + '</button></div>';
    }
    var img = p.image
      ? '<img src="' + esc(p.image) + '" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement(\'div\'),{innerHTML:this.dataset.fb}).firstChild)" data-fb="' + esc(fallbackArt(p)) + '">'
      : fallbackArt(p);
    return '<a class="card-media" href="' + postUrl(p) + '" tabindex="-1" aria-hidden="true">' + tag + img + '</a>';
  }

  function likeButton(p) {
    var liked = DATA && DATA.isLiked(p.id);
    return '<button class="like" type="button" data-like="' + esc(p.id) + '" aria-pressed="' + liked + '" aria-label="Like">' +
      (liked ? ICON.heartFull : ICON.heart) + '<span>' + (p.likes || 0) + '</span></button>';
  }

  function cardHtml(p, opts) {
    opts = opts || {};
    var a = author(p.author);
    var dir = p.rtl ? ' dir="rtl"' : '';
    var actions = '';
    if (p.body) actions += '<a class="btn btn-sm btn-pink" href="' + postUrl(p) + '">Read ' + ICON.read + '</a>';
    if (p.spotify) actions += '<button class="btn btn-sm" type="button" data-listen>' + ICON.listen + ' Listen</button>';
    if (p.type === 'video') actions += '<a class="btn btn-sm" href="https://www.youtube.com/watch?v=' + esc(p.youtube) + '" target="_blank" rel="noopener">YouTube</a>';
    var title = p.body || p.type !== 'video'
      ? '<a href="' + postUrl(p) + '">' + esc(p.title) + '</a>' : esc(p.title);
    return '<article class="card' + (p.type === 'video' && !opts.compact ? ' is-wide' : '') + '" data-id="' + esc(p.id) + '">' +
      mediaHtml(p) +
      '<div class="card-body"' + dir + '>' +
        '<div class="byline">' + avatar(a) + '<a href="' + (opts.base || '') + 'index.html?author=' + encodeURIComponent(p.author) + '"><bdi>' + esc(a.name) + '</bdi></a>' +
          (p.date ? '<span>·</span><bdi dir="ltr">' + fmtDate(p.date) + '</bdi>' : '') + '</div>' +
        '<h3 class="card-title">' + title + '</h3>' +
        (p.summary ? '<p class="card-summary">' + esc(p.summary) + '</p>' : '') +
        '<div class="card-foot" dir="ltr"><div class="card-actions">' + actions + '</div>' + likeButton(p) + '</div>' +
      '</div></article>';
  }

  // Click handling for cards (play video, listen, like) — one listener per container
  function wireCards(container) {
    container.addEventListener('click', function (e) {
      var playBtn = e.target.closest('.play');
      if (playBtn) {
        var media = playBtn.closest('[data-yt]');
        media.innerHTML = '<iframe src="https://www.youtube-nocookie.com/embed/' + media.getAttribute('data-yt') +
          '?autoplay=1&rel=0" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen title="Video"></iframe>';
        return;
      }
      var listen = e.target.closest('[data-listen]');
      if (listen) {
        var card = listen.closest('.card');
        var p = byId(card.getAttribute('data-id'));
        var open = card.querySelector('.listen-player');
        if (open) { open.remove(); listen.innerHTML = ICON.listen + ' Listen'; return; }
        var box = document.createElement('div');
        box.className = 'listen-player';
        box.innerHTML = '<iframe src="' + esc(p.spotify) + '" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" loading="lazy" title="Spotify player"></iframe>';
        card.appendChild(box);
        listen.innerHTML = ICON.close + ' Close';
        return;
      }
      var like = e.target.closest('[data-like]');
      if (like) toggleLike(like);
    });
  }

  function toggleLike(btn) {
    if (!DATA) return;
    var p = byId(btn.getAttribute('data-like'));
    if (!p) return;
    p.baseLikes = p.baseLikes || 0;
    var res = DATA.toggleLike(p);
    paintLike(p);
    res.then(function () { paintLike(p); });
  }
  function paintLike(p) {
    document.querySelectorAll('[data-like="' + p.id + '"]').forEach(function (b) {
      var liked = DATA.isLiked(p.id);
      b.setAttribute('aria-pressed', liked);
      b.innerHTML = (liked ? ICON.heartFull : ICON.heart) + '<span>' + (p.likes || 0) + '</span>';
    });
  }

  function byId(id) { for (var i = 0; i < W.posts.length; i++) if (W.posts[i].id === id) return W.posts[i]; return null; }
  function bySlug(slug) { for (var i = 0; i < W.posts.length; i++) if (W.posts[i].slug === slug) return W.posts[i]; return null; }

  // Load like counts (shared with the Channel's API)
  function loadLikes() {
    if (!DATA) return Promise.resolve();
    return DATA.load().then(function () {
      W.posts.forEach(function (p) { p.baseLikes = 0; p.likes = DATA.likesFor(p.id); });
    });
  }

  // Light / dark theme, remembered per visitor
  function initTheme() {
    var saved = null;
    try { saved = localStorage.getItem('jb-theme'); } catch (e) {}
    if (saved) document.documentElement.setAttribute('data-theme', saved);
    var btn = document.getElementById('theme-toggle');
    if (!btn) return;
    function paint() {
      var light = document.documentElement.getAttribute('data-theme') === 'light';
      btn.setAttribute('aria-label', light ? 'Switch to dark mode' : 'Switch to light mode');
      btn.innerHTML = light
        ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/></svg>'
        : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
    }
    paint();
    btn.addEventListener('click', function () {
      var next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', next);
      try { localStorage.setItem('jb-theme', next); } catch (e) {}
      paint();
    });
  }

  window.JB_WALL_UI = {
    W: W, ICON: ICON, esc: esc, genre: genre, author: author, avatar: avatar, fmtDate: fmtDate,
    cardHtml: cardHtml, wireCards: wireCards, loadLikes: loadLikes, paintLike: paintLike,
    byId: byId, bySlug: bySlug, initTheme: initTheme, fallbackArt: fallbackArt, postUrl: postUrl
  };
})();
