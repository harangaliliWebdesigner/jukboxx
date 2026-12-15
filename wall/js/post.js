// Jukboxx Wall — article / video page (post.html?p=<slug>)
(function () {
  var UI = window.JB_WALL_UI;
  var W = UI.W;
  var esc = UI.esc;
  var slug = new URLSearchParams(location.search).get('p');
  var post = UI.bySlug(slug);
  var el = document.getElementById('article');

  UI.initTheme();

  if (!post) {
    el.innerHTML = '<a class="back" href="index.html">&larr; Back to the Wall</a>' +
      '<h1 style="margin-top:30px">This post isn\'t here</h1><p class="lede">It may have moved. Have a look around the wall instead.</p>' +
      '<a class="btn btn-pink" href="index.html">Go to the Wall</a>';
    return;
  }

  var a = UI.author(post.author);
  var g = UI.genre(post.genre);
  document.title = post.title + ' · Jukboxx';

  var hero;
  if (post.youtube) {
    hero = '<div class="article-hero"><iframe src="https://www.youtube-nocookie.com/embed/' + esc(post.youtube) +
      '?rel=0" title="' + esc(post.title) + '" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe></div>';
  } else if (post.image) {
    hero = '<div class="article-hero"><img src="' + esc(post.image) + '" alt="" ' +
      'onerror="this.parentNode.innerHTML=this.dataset.fb" data-fb="' + esc(UI.fallbackArt(post)) + '"></div>';
  } else {
    hero = '<div class="article-hero">' + UI.fallbackArt(post) + '</div>';
  }

  el.setAttribute('dir', post.rtl ? 'rtl' : 'ltr');
  el.innerHTML =
    '<a class="back" href="index.html" dir="ltr">&larr; Back to the Wall</a>' +
    '<div class="article-meta">' +
      '<a class="chip" href="index.html?genre=' + encodeURIComponent(post.genre) + '"><i class="dot" style="background:' + esc(g.color) + '"></i>' + esc(g.name) + '</a>' +
      (post.date ? '<bdi dir="ltr">' + UI.fmtDate(post.date) + '</bdi>' : '') +
    '</div>' +
    '<h1>' + esc(post.title) + '</h1>' +
    (post.summary ? '<p class="lede">' + esc(post.summary) + '</p>' : '') +
    '<div class="byline">' + UI.avatar(a) + '<a href="index.html?author=' + encodeURIComponent(post.author) + '"><bdi>' + esc(a.name) + '</bdi></a></div>' +
    hero +
    (post.spotify ? '<div class="article-listen"><iframe src="' + esc(post.spotify) + '" loading="lazy" title="Listen on Spotify" ' +
      'allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"></iframe></div>' : '') +
    (post.body ? '<div class="post-body">' + post.body + '</div>' : '') +
    '<div class="article-foot" dir="ltr">' +
      '<button class="like" type="button" data-like="' + esc(post.id) + '" aria-label="Like">' + UI.ICON.heart + '<span>0</span></button>' +
      '<a class="btn btn-sm" href="../index.html#recommend">+ Recommend a song on the channel</a>' +
    '</div>' +
    '<div class="author-box" dir="ltr">' + UI.avatar(a) + '<div><b>' + esc(a.name) + '</b>' +
      (a.motto ? '<span>' + esc(a.motto) + '</span>' : '') + '</div></div>';

  UI.wireCards(el);

  // More: same author first, then same genre, then newest
  var others = W.posts.filter(function (p) { return p.id !== post.id; });
  var score = function (p) { return (p.author === post.author ? 2 : 0) + (p.genre === post.genre ? 1 : 0); };
  others.sort(function (x, y) { return score(y) - score(x) || (y.date > x.date ? 1 : -1); });
  var more = others.slice(0, 3);
  if (more.length) {
    document.getElementById('more-title').textContent =
      score(more[0]) >= 2 ? 'More from ' + a.name : 'More on the wall';
    var grid = document.getElementById('more-grid');
    grid.innerHTML = more.map(function (p) { return UI.cardHtml(p, { compact: true }); }).join('');
    UI.wireCards(grid);
    document.getElementById('more').hidden = false;
  }

  UI.loadLikes().then(function () { W.posts.forEach(UI.paintLike); });
})();
