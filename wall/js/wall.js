// Jukboxx Wall — the grid, filters, search and Mix.
(function () {
  var UI = window.JB_WALL_UI;
  var W = UI.W;
  var esc = UI.esc;
  var params = new URLSearchParams(location.search);
  var state = {
    genre: params.get('genre') || '',
    author: params.get('author') || '',
    q: params.get('q') || '',
    order: null // null = newest first, array of ids after Mix
  };

  var grid = document.getElementById('wall');
  var search = document.getElementById('search');

  function count(key, val) { return W.posts.filter(function (p) { return p[key] === val; }).length; }

  function renderFilters() {
    var g = document.getElementById('genre-filters');
    var a = document.getElementById('author-filters');
    var gh = '<span class="filter-label">Genres</span>' +
      '<button class="chip" data-genre="" aria-pressed="' + !state.genre + '">All</button>';
    Object.keys(W.genres).sort(function (x, y) { return count('genre', y) - count('genre', x); }).forEach(function (slug) {
      var gen = W.genres[slug];
      gh += '<button class="chip" data-genre="' + esc(slug) + '" aria-pressed="' + (state.genre === slug) + '">' +
        '<i class="dot" style="background:' + esc(gen.color) + '"></i>' + esc(gen.name) + '</button>';
    });
    g.innerHTML = gh;

    var ah = '<span class="filter-label">Voices</span>' +
      '<button class="chip" data-author="" aria-pressed="' + !state.author + '">Everyone</button>';
    Object.keys(W.authors).sort(function (x, y) { return count('author', y) - count('author', x); }).forEach(function (slug) {
      var au = W.authors[slug];
      ah += '<button class="chip" data-author="' + esc(slug) + '" aria-pressed="' + (state.author === slug) + '"' +
        (au.motto ? ' title="' + esc(au.motto) + '"' : '') + '>' + UI.avatar(au) + esc(au.name) +
        ' <span style="opacity:.55">' + count('author', slug) + '</span></button>';
    });
    a.innerHTML = ah;
  }

  function matches(p) {
    if (state.genre && p.genre !== state.genre) return false;
    if (state.author && p.author !== state.author) return false;
    if (state.q) {
      var hay = [p.title, p.summary, p.body.replace(/<[^>]+>/g, ' '), UI.author(p.author).name, UI.genre(p.genre).name]
        .join(' ').toLowerCase();
      return state.q.toLowerCase().split(/\s+/).every(function (w) { return hay.indexOf(w) !== -1; });
    }
    return true;
  }

  function channelCard() {
    return '<article class="card card-channel">' +
      '<svg class="blob" viewBox="0 0 300 220" aria-hidden="true"><path fill="#FF008A" d="M40 120C10 70 60 10 130 20s120 10 150 60-10 120-80 130S70 170 40 120Z"/></svg>' +
      '<div><span class="live"><i></i>LIVE NOW</span>' +
      '<h2>jukboxx<br>channel</h2>' +
      '<p>A 24/7 broadcast of songs picked by real people, with their comments floating over the video. Everyone hears the same song at the same time.</p></div>' +
      '<div class="card-actions"><a class="btn" href="../index.html">Tune in</a>' +
      '<a class="btn" href="../index.html#recommend">+ Recommend a song</a></div></article>';
  }

  function render() {
    var list = W.posts.filter(matches);
    if (state.order) {
      var pos = {};
      state.order.forEach(function (id, i) { pos[id] = i; });
      list.sort(function (a, b) { return pos[a.id] - pos[b.id]; });
    }
    var html = '';
    var filtered = state.genre || state.author || state.q;
    list.forEach(function (p, i) {
      if (i === 2 && !filtered) html += channelCard();
      html += UI.cardHtml(p);
    });
    if (!filtered && list.length < 3) html += channelCard();
    if (!list.length) {
      html = '<div class="empty">Nothing here yet. <a href="index.html">See everything</a> or ' +
        '<a href="../index.html#recommend">recommend a song on the channel</a>.</div>';
    }
    grid.innerHTML = html;
  }

  function syncUrl() {
    var p = new URLSearchParams();
    if (state.genre) p.set('genre', state.genre);
    if (state.author) p.set('author', state.author);
    if (state.q) p.set('q', state.q);
    var qs = p.toString();
    history.replaceState(null, '', qs ? '?' + qs : location.pathname);
  }

  function update() { renderFilters(); render(); syncUrl(); }

  document.querySelector('.filters').addEventListener('click', function (e) {
    var chip = e.target.closest('.chip');
    if (!chip) return;
    if (chip.hasAttribute('data-genre')) state.genre = chip.getAttribute('data-genre');
    if (chip.hasAttribute('data-author')) state.author = chip.getAttribute('data-author');
    update();
  });

  var t;
  search.value = state.q;
  search.addEventListener('input', function () {
    clearTimeout(t);
    t = setTimeout(function () { state.q = search.value.trim(); render(); syncUrl(); }, 150);
  });

  document.getElementById('mix').addEventListener('click', function () {
    var ids = W.posts.map(function (p) { return p.id; });
    for (var i = ids.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = ids[i]; ids[i] = ids[j]; ids[j] = tmp;
    }
    state.order = ids;
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  UI.initTheme();
  UI.wireCards(grid);
  update();
  UI.loadLikes().then(function () { W.posts.forEach(UI.paintLike); });
})();
