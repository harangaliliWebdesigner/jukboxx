// Jukboxx Channel — live broadcast player, likes and the Recommend form.
// Needs: js/jukboxx-config.js, js/songs.js, js/jukboxx-data.js (loaded before this file).
(function () {
  var CONFIG = window.JB_CONFIG || {};
  var DATA = window.JB_DATA;
  var DEFAULT_DURATION = CONFIG.defaultDuration || 240;

  var VIDEOS = [];
  var currentIndex = 0;
  var player = null;
  var isMuted = true;
  var hushed = false; // quiet while a visitor dictates a comment
  var commentTimer = null;
  var commentIdx = 0;
  var startOffset = 0;
  var newest = [];     // the last songs that went up, newest first
  var onBreak = false; // "New on jukboxx" is on screen

  var COMMENT_START_DELAY = 4000;
  var COMMENT_INTERVAL = 15000;
  var COMMENT_VISIBLE_TIME = 10000;
  var LOOP_DELAY = 25000;

  // ---------- SEEDED RANDOM (same order for every visitor, changes daily) ----------
  function xmur3(str) {
    for (var i = 0, h = 1779033703 ^ str.length; i < str.length; i++) {
      h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
      h = h << 13 | h >>> 19;
    }
    return function () {
      h = Math.imul(h ^ h >>> 16, 2246822507);
      h = Math.imul(h ^ h >>> 13, 3266489909);
      return (h ^= h >>> 16) >>> 0;
    };
  }
  function mulberry32(a) {
    return function () {
      var t = a += 0x6D2B79F5;
      t = Math.imul(t ^ t >>> 15, t | 1);
      t ^= t + Math.imul(t ^ t >>> 7, t | 61);
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function dailySeed() {
    var d = new Date();
    return d.getUTCFullYear() + '-' + (d.getUTCMonth() + 1) + '-' + d.getUTCDate();
  }

  // How long a song is on air (its scheduled slot)
  function slotLength(v) {
    if (v.endTime > v.startTime) return v.endTime - v.startTime;
    return DEFAULT_DURATION;
  }

  // ---------- "NEW ON JUKBOXX" BREAK (js/jukboxx-new.js) ----------
  // After 2 songs, then after 3, then after 2... It has its own place in the schedule, so visitors stay in sync.
  function breakAfter(i) {
    return !!window.JB_NEW && newest.length === JB_NEW.COUNT && (i % 5 === 1 || i % 5 === 4);
  }
  function panelOpen() {
    var panel = document.querySelector('.c-recommend');
    return !!panel && getComputedStyle(panel).display !== 'none';
  }
  function startBreak() {
    if (onBreak) return;
    onBreak = true;
    clearInterval(window._jbEndWatcher);
    stopComments();
    if (player && player.pauseVideo) { player.mute(); player.pauseVideo(); }
    JB_NEW.play(newest, {
      sound: function () { return !isMuted && !hushed && !panelOpen(); },
      next: function () { onBreak = false; playIndex((currentIndex + 1) % VIDEOS.length); }
    });
  }

  // ---------- LIKES → RANK → WEIGHTED, SHUFFLED PLAYLIST ----------
  function buildBroadcast(videos) {
    var rand = mulberry32(xmur3(CONFIG.seed || dailySeed())());
    // stable base order so every visitor gets the same result
    var ranked = videos.slice().sort(function (a, b) {
      return (b.likes - a.likes) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    });
    var total = ranked.length;
    var pool = [];
    ranked.forEach(function (video, index) {
      var weight = total <= 1 ? 1 : 1 + 0.02 * ((total - (index + 1)) / (total - 1));
      pool.push(video);
      if (rand() < weight - 1) pool.push(video);
    });
    for (var i = pool.length - 1; i > 0; i--) {
      var j = Math.floor(rand() * (i + 1));
      var tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
    }
    for (var k = 1; k < pool.length; k++) {
      if (pool[k].id === pool[k - 1].id) {
        for (var m = k + 1; m < pool.length; m++) {
          if (pool[m].id !== pool[k].id) { var s = pool[k]; pool[k] = pool[m]; pool[m] = s; break; }
        }
      }
    }
    return pool;
  }

  function broadcastPosition() {
    var totalDuration = VIDEOS.reduce(function (sum, v, i) { return sum + slotLength(v) + (breakAfter(i) ? JB_NEW.LENGTH : 0); }, 0);
    if (!totalDuration) return { index: 0, offset: 0 };
    var epoch = new Date(CONFIG.epoch || '2026-01-01T00:00:00Z').getTime();
    var offset = ((Date.now() - epoch) / 1000) % totalDuration;
    for (var i = 0; i < VIDEOS.length; i++) {
      var len = slotLength(VIDEOS[i]);
      if (offset < len) return { index: i, offset: Math.floor(offset) };
      offset -= len;
      if (breakAfter(i)) {
        if (offset < JB_NEW.LENGTH) return { index: (i + 1) % VIDEOS.length, offset: 0 };
        offset -= JB_NEW.LENGTH;
      }
    }
    return { index: 0, offset: 0 };
  }

  // ---------- PLAYER ----------
  function loadYouTubeApi(cb) {
    if (window.YT && window.YT.Player) return cb();
    var prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = function () { if (prev) prev(); cb(); };
    if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
      var tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(tag);
    }
  }

  function tryStartPlayback(attemptsLeft) {
    if (!player || !attemptsLeft || onBreak) return;
    try {
      if (isMuted || hushed) player.mute(); else player.unMute();
      player.playVideo();
    } catch (err) {}
    setTimeout(function () {
      if (!player || typeof player.getPlayerState !== 'function') return;
      if (player.getPlayerState() !== YT.PlayerState.PLAYING) tryStartPlayback(attemptsLeft - 1);
    }, 700);
  }

  function createPlayer() {
    var v = VIDEOS[currentIndex];
    player = new YT.Player('cv-player', {
      width: '100%',
      height: '100%',
      videoId: v.youtubeId,
      playerVars: {
        autoplay: 1, mute: 1, controls: 0, rel: 0, modestbranding: 1, playsinline: 1,
        iv_load_policy: 3, disablekb: 1,
        start: v.startTime + startOffset,
        origin: window.location.origin
      },
      events: {
        onReady: function () {
          setTimeout(function () { tryStartPlayback(5); }, 300);
          songChanged();
        },
        onStateChange: function (e) {
          if (onBreak) { if (e.data === YT.PlayerState.PLAYING) player.pauseVideo(); return; }
          if (e.data === YT.PlayerState.PLAYING) watchForEnd();
          if (e.data === YT.PlayerState.ENDED) { clearInterval(window._jbEndWatcher); advance(); }
        },
        onError: function () {
          // unavailable/blocked video: skip it
          clearInterval(window._jbEndWatcher);
          setTimeout(advance, 1500);
        }
      }
    });
  }

  function watchForEnd() {
    clearInterval(window._jbEndWatcher);
    window._jbEndWatcher = setInterval(function () {
      if (!player || typeof player.getCurrentTime !== 'function') return;
      var v = VIDEOS[currentIndex];
      var endAt = v.endTime || player.getDuration();
      // load the break's videos a little ahead
      if (endAt > 0 && player.getCurrentTime() >= endAt - 15 && breakAfter(currentIndex) && !panelOpen()) JB_NEW.prepare(newest);
      if (endAt > 0 && player.getCurrentTime() >= endAt - 1) {
        clearInterval(window._jbEndWatcher);
        advance();
      }
    }, 1000);
  }

  function playIndex(i) {
    if (onBreak) { onBreak = false; JB_NEW.stop(); }
    currentIndex = i;
    var v = VIDEOS[currentIndex];
    if (player && player.loadVideoById) {
      player.loadVideoById({ videoId: v.youtubeId, startSeconds: v.startTime || 0 });
      setTimeout(function () { tryStartPlayback(3); if (!isMuted && !hushed) player.unMute(); }, 400);
    }
    songChanged();
  }

  function advance() {
    if (onBreak) return;
    if (breakAfter(currentIndex) && !panelOpen()) startBreak();
    else playIndex((currentIndex + 1) % VIDEOS.length);
  }

  function songChanged() {
    updateInfo();
    updateMarquee();
    stopComments();
    startComments();
    updateLikeUI();
  }

  // ---------- INFO BAR ----------
  function setText(id, value) {
    var el = document.getElementById(id);
    if (el) el.textContent = value;
  }
  function updateInfo() {
    var v = VIDEOS[currentIndex];
    if (!v) return;
    setText('cv-title', v.title);
    setText('cv-artist', v.artist);
    setText('cv-by', 'posted by ' + v.by);
    // phones show one line: artist – song
    var line = document.getElementById('cv-line');
    if (line) {
      var title = document.createElement('bdi'); // keeps Hebrew names in place
      title.textContent = v.title;
      if (v.artist) {
        var artist = document.createElement('bdi');
        artist.textContent = v.artist;
        line.replaceChildren(artist, ' – ', title);
      } else line.replaceChildren(title);
      fitLine();
    }
  }
  // a long name gets smaller letters before it is cut with "…"
  function fitLine() {
    var line = document.getElementById('cv-line');
    if (!line || !line.clientWidth) return;
    line.style.fontSize = '';
    for (var size = 18; size > 13 && line.scrollWidth > line.clientWidth; size--) line.style.fontSize = (size - 1) + 'px';
  }

  // ---------- "COMING UP NEXT" TICKER ----------
  var MARQUEE_SPEED = 60; // pixels per second

  function marqueeItem(v) {
    var item = document.createElement('span');
    item.className = 'jb-marquee-item';
    var song = document.createElement('b');
    var name = document.createElement('bdi'); // keeps Hebrew names in place
    name.textContent = v.artist ? v.artist + ' – ' + v.title : v.title;
    song.appendChild(name);
    var by = document.createElement('bdi');
    by.textContent = v.by;
    item.append('coming up next - ', song, ' posted by ', by);
    return item;
  }

  function updateMarquee() {
    var box = document.getElementById('jb-marquee');
    var next = VIDEOS[(currentIndex + 1) % VIDEOS.length];
    if (!box || !next) return;
    box.hidden = false;
    // same song and same width: leave the running animation alone
    var key = [next.id, box.clientWidth, document.fonts ? document.fonts.status : ''].join('|');
    if (box.getAttribute('data-key') === key) return;
    box.setAttribute('data-key', key);

    var track = document.createElement('div');
    track.className = 'jb-marquee-track';
    track.setAttribute('aria-hidden', 'true');
    var item = marqueeItem(next);
    track.appendChild(item);
    var label = document.createElement('span');
    label.className = 'jb-marquee-sr';
    label.textContent = item.textContent;
    box.replaceChildren(label, track);

    // repeat the text until one half fills the screen, then double it
    var width = item.getBoundingClientRect().width || 1;
    var copies = Math.max(1, Math.ceil(box.clientWidth / width));
    for (var i = 1; i < copies * 2; i++) track.appendChild(item.cloneNode(true));
    track.style.setProperty('--jb-marquee-time', (copies * width / MARQUEE_SPEED) + 's');
  }

  // ---------- LIKES ----------
  function updateLikeUI() {
    var v = VIDEOS[currentIndex];
    if (!v) return;
    var liked = DATA.isLiked(v.id);
    document.querySelectorAll('[update-like-local], #cv-likes').forEach(function (el) {
      el.textContent = v.likes;
    });
    var railLike = document.querySelector('.jb-rail-like');
    if (railLike) railLike.setAttribute('aria-pressed', liked ? 'true' : 'false');
    var form = document.getElementById('like-form');
    var done = document.getElementById('success');
    if (form) { form.style.display = liked ? 'none' : ''; form.setAttribute('aria-hidden', liked ? 'true' : 'false'); }
    if (done) { done.style.display = liked ? 'block' : 'none'; done.setAttribute('aria-hidden', liked ? 'false' : 'true'); }
    var fail = document.querySelector('#like-form ~ .w-form-fail');
    if (fail) fail.style.display = 'none';
  }

  var likeBusy = false;
  function onLikeClick(e) {
    e.preventDefault();
    e.stopPropagation();
    var v = VIDEOS[currentIndex];
    if (!v || likeBusy) return;
    likeBusy = true;
    var p = DATA.toggleLike(v);
    updateLikeUI(); // optimistic
    p.then(function () { likeBusy = false; if (VIDEOS[currentIndex] === v) updateLikeUI(); });
  }

  function wireLikes() {
    document.querySelectorAll('[like-submit]').forEach(function (btn) {
      btn.style.cursor = 'pointer';
      btn.addEventListener('click', onLikeClick);
    });
    var form = document.getElementById('like-form');
    if (form) form.addEventListener('submit', function (e) { e.preventDefault(); e.stopPropagation(); });
  }

  // ---------- COMMENT BUBBLES ----------
  function startComments() { commentIdx = 0; scheduleComment(COMMENT_START_DELAY); }
  function stopComments() {
    clearTimeout(commentTimer);
    var layer = document.getElementById('cv-comments');
    if (layer) layer.innerHTML = '';
  }
  function scheduleComment(delay) { commentTimer = setTimeout(showComment, delay || COMMENT_INTERVAL); }

  function randomPositionOutsideCenter() {
    var isMobile = window.innerWidth < 768;
    var LEFT_MARGIN = isMobile ? 10 : 8, RIGHT_MARGIN = isMobile ? 40 : 12;
    var TOP_SAFE = isMobile ? 18 : 15, BOTTOM_SAFE = isMobile ? 55 : 50;
    var left, top;
    do {
      left = LEFT_MARGIN + Math.random() * (100 - LEFT_MARGIN - RIGHT_MARGIN);
      top = TOP_SAFE + Math.random() * (100 - TOP_SAFE - BOTTOM_SAFE);
    } while (left >= 32 && left <= 68 && top >= 30 && top <= 70);
    return { left: left, top: top };
  }
  function containsHebrew(text) { return /[֐-׿]/.test(text || ''); }

  function showComment() {
    var video = VIDEOS[currentIndex];
    if (!video || !video.comments.length) return;
    var layer = document.getElementById('cv-comments');
    if (!layer) return;
    var text = video.comments[commentIdx % video.comments.length];
    var by = video.by;
    // "@jukboxx: ..." is a fact Jukboxx added, so it is signed by Jukboxx and not by the person
    var ours = /^@jukboxx:\s*/.exec(text);
    if (ours) { by = '@jukboxx'; text = text.slice(ours[0].length); }
    var hebrew = containsHebrew(text);

    var bubble;
    var template = document.querySelector('.cv-bubble-template');
    if (template) {
      bubble = template.cloneNode(true);
      bubble.classList.remove('cv-bubble-template');
      bubble.classList.add('cv-bubble-clone');
      var byEl = bubble.querySelector('.cv-bubble-by');
      if (byEl) byEl.textContent = by;
      var textEl = bubble.querySelector('.cv-bubble-text');
      if (textEl) textEl.textContent = text;
    } else {
      bubble = document.createElement('div');
      bubble.className = 'cv-bubble-clone';
      var byLine = document.createElement('div');
      byLine.className = 'cv-bubble-by';
      byLine.textContent = by;
      var body = document.createElement('div');
      body.className = 'cv-bubble-text';
      body.textContent = text;
      bubble.appendChild(byLine);
      bubble.appendChild(body);
    }
    if (hebrew) {
      bubble.classList.add('is-hebrew');
      bubble.setAttribute('dir', 'rtl');
    }
    var pos = randomPositionOutsideCenter();
    bubble.style.left = pos.left + '%';
    bubble.style.top = pos.top + '%';
    // a different patch of the bubble texture each time
    bubble.style.setProperty('--jb-shift', -Math.round(Math.random() * 260) + 'px ' + -Math.round(Math.random() * 220) + 'px');
    layer.appendChild(bubble);
    requestAnimationFrame(function () { requestAnimationFrame(function () { bubble.classList.add('in'); }); });
    setTimeout(function () {
      bubble.classList.remove('in');
      bubble.classList.add('out');
      setTimeout(function () { if (bubble.parentNode) bubble.parentNode.removeChild(bubble); }, 1000);
    }, COMMENT_VISIBLE_TIME);

    commentIdx++;
    scheduleComment((commentIdx % video.comments.length) === 0 ? LOOP_DELAY : COMMENT_INTERVAL);
  }

  // ---------- SOUND / SURPRISE ME / LIVE ----------
  function wireControls() {
    var popup = document.getElementById('cv-popup');
    var tapBtn = document.getElementById('cv-tap');
    var muteBtn = document.getElementById('cv-mute');
    function updateMuteBtn() { if (muteBtn) muteBtn.textContent = isMuted ? '🔇 Muted' : '🔊 Sound on'; }

    if (tapBtn) tapBtn.addEventListener('click', function (e) {
      e.preventDefault();
      if (popup) popup.style.display = 'none';
      isMuted = false;
      if (player && player.unMute) { player.unMute(); tryStartPlayback(3); }
      updateMuteBtn();
      // index.html#new shows the break right after the tap, to look at it without waiting
      if (location.hash === '#new' && newest.length) setTimeout(startBreak, 3000);
    });
    if (muteBtn) muteBtn.addEventListener('click', function () {
      isMuted = !isMuted;
      if (player) { if (isMuted) player.mute(); else player.unMute(); }
      updateMuteBtn();
    });
    document.addEventListener('keydown', function (e) {
      if ((e.key === 'm' || e.key === 'M') && muteBtn && !/input|textarea/i.test(e.target.tagName)) muteBtn.click();
    });

    var surpriseBtn = document.getElementById('surprise_me');
    var surpriseTitle = document.getElementById('surprise_me-title');
    var liveIndicator = document.getElementById('live-indicator');
    if (liveIndicator) liveIndicator.style.display = 'none';
    if (surpriseTitle) surpriseTitle.style.display = 'none';
    if (surpriseBtn) {
      surpriseBtn.style.transition = 'background-color 0.4s ease-out';
      surpriseBtn.addEventListener('mouseenter', function () {
        surpriseBtn.style.backgroundColor = '#e700af';
        if (surpriseTitle) surpriseTitle.style.display = 'block';
      });
      surpriseBtn.addEventListener('mouseleave', function () {
        surpriseBtn.style.backgroundColor = '';
        if (surpriseTitle) surpriseTitle.style.display = 'none';
      });
      surpriseBtn.addEventListener('click', function () {
        if (VIDEOS.length < 2) return;
        var i = currentIndex;
        while (i === currentIndex || VIDEOS[i].id === VIDEOS[currentIndex].id) i = Math.floor(Math.random() * VIDEOS.length);
        playIndex(i);
      });
    }
  }

  // ---------- RECOMMEND FORM ----------
  var preview = { player: null, id: null, duration: 0 };

  function youTubeId(url) {
    var m = String(url || '').match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
    return m ? m[1] : null;
  }

  function showPreview(id) {
    var box = document.getElementById((CONFIG.youtubePreview || {}).previewId || 'youtube-preview');
    if (!box || preview.id === id) return;
    preview.id = id;
    preview.duration = 0;
    box.classList.add('is-on');
    box.innerHTML = '<div id="jb-preview-player" style="width:100%;height:100%"></div>';
    loadYouTubeApi(function () {
      preview.player = new YT.Player('jb-preview-player', {
        width: '100%', height: '100%', videoId: id,
        playerVars: { rel: 0, modestbranding: 1, playsinline: 1 },
        events: {
          onReady: function (e) {
            var tries = 0;
            (function poll() {
              var d = e.target.getDuration ? e.target.getDuration() : 0;
              if (d > 0) preview.duration = Math.round(d);
              else if (tries++ < 20) setTimeout(poll, 300);
            })();
          },
          onStateChange: function (e) {
            // while previewing, hush the channel
            if (e.data === YT.PlayerState.PLAYING && player && player.mute) player.mute();
            if ((e.data === YT.PlayerState.PAUSED || e.data === YT.PlayerState.ENDED) && player && !isMuted && !hushed) player.unMute();
            var d = e.target.getDuration ? e.target.getDuration() : 0;
            if (d > 0) preview.duration = Math.round(d);
          }
        }
      });
    });
  }

  function hidePreview() {
    var box = document.getElementById((CONFIG.youtubePreview || {}).previewId || 'youtube-preview');
    if (!box || !preview.id) return;
    preview.id = null;
    preview.duration = 0;
    if (preview.player && preview.player.destroy) preview.player.destroy();
    preview.player = null;
    box.classList.remove('is-on');
    box.innerHTML = '';
    if (player && player.unMute && !isMuted && !hushed) player.unMute();
  }

  function wireRecommend() {
    var input = document.getElementById('youtube-input');
    if (input) {
      input.addEventListener('input', function () {
        var id = youTubeId(input.value);
        if (id) showPreview(id); else hidePreview();
        fieldError('youtube-input', '');
      });
    }

    var nickInput = document.getElementById('nickname-input');
    if (nickInput) nickInput.addEventListener('input', function () { fieldError('nickname-input', ''); });

    // Dictation: silence the channel and the preview so the microphone hears only the visitor
    document.addEventListener('jb:hush', function (e) {
      hushed = !!e.detail;
      if (hushed && preview.player && preview.player.pauseVideo) preview.player.pauseVideo();
      if (!player || !player.mute) return;
      if (hushed) player.mute(); else if (!isMuted) player.unMute();
    });
    document.addEventListener('jb:recommend-close', function () {
      if (preview.player && preview.player.pauseVideo) preview.player.pauseVideo();
    });

    function fieldError(id, text) {
      var field = document.getElementById(id), note = document.getElementById(id + '-error');
      if (note) note.textContent = text;
      if (!field) return;
      if (text) { field.setAttribute('aria-invalid', 'true'); field.focus(); }
      else field.removeAttribute('aria-invalid');
    }

    var form = document.getElementById('wf-form-youtube-input');
    if (!form) return;
    var block = form.closest('.w-form') || form.parentElement;
    var done = block.querySelector('.w-form-done');
    var fail = block.querySelector('.w-form-fail');
    var submit = form.querySelector('[type="submit"]');
    var submitLabel = submit ? submit.value : '';
    var justAdded = null;

    function message(el, text) {
      if (!el) return;
      // put the text in the first text-only element of the message box
      var target = null;
      el.querySelectorAll('div, p, h1, h2, h3, h4').forEach(function (n) {
        if (!target && !n.children.length && n.textContent.trim() && !n.closest('a')) target = n;
      });
      if (target) target.textContent = text;
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (fail) fail.style.display = 'none';

      var url = (document.getElementById('youtube-input') || {}).value || '';
      var nickname = (document.getElementById('nickname-input') || {}).value || '';
      var comment = ((document.getElementById('input-comment') || {}).value || '').trim();
      var comments = comment ? [comment] : []; // the API takes a list
      if (!youTubeId(url)) { fieldError('youtube-input', 'Please paste a valid YouTube link.'); return; }
      if (!nickname.trim()) { fieldError('nickname-input', 'Please add your name.'); return; }
      var consent = !!(document.getElementById('instagram-consent') || {}).checked;
      var newId = youTubeId(url);
      if (VIDEOS.some(function (v) { return v.youtubeId === newId; })) { fieldError('youtube-input', 'This song is already on the channel.'); return; }

      if (submit) { submit.disabled = true; submit.value = submit.getAttribute('data-wait') || 'Please wait...'; }

      DATA.recommend({ url: url, nickname: nickname, comments: comments, duration: preview.duration, instagramConsent: consent })
        .then(function (res) {
          form.style.display = 'none';
          if (done) {
            message(done, res.status === 'live'
              ? 'Your song is on the channel now! Hit "Kapish!" to watch it.'
              : 'Thanks! It will go live once it\'s approved, stay tuned.');
            done.style.display = 'block';
          }
          if (res.status === 'live') justAdded = res.song;
          form.reset();
          hidePreview();
        })
        .catch(function (err) {
          var msg = (err && err.body && err.body.message) || (err && err.message) || 'Something went wrong.';
          if (err && err.message === 'timeout') msg = 'The server took too long. Please try again.';
          if (err && err.message === 'Failed to fetch') msg = 'Could not reach the server. Please try again.';
          showFail(msg);
        })
        .then(function () {
          if (submit) { submit.disabled = false; submit.value = submitLabel; }
        });
    });

    function showFail(text) {
      if (!fail) { alert(text); return; }
      message(fail, text);
      fail.style.display = 'block';
    }

    // "Kapish!" closes the panel (js/jukboxx-recommend.js). Then play the new song for its sender.
    var kapish = document.getElementById('kapish');
    if (kapish) kapish.addEventListener('click', function (e) {
      e.preventDefault();
      setTimeout(function () {
        form.style.display = '';
        if (done) done.style.display = 'none';
      }, 400);
      if (justAdded) {
        VIDEOS.splice(currentIndex + 1, 0, justAdded);
        justAdded = null;
        playIndex(currentIndex + 1);
      }
    });
  }

  // ---------- START ----------
  function start(songs) {
    if (!songs.length) { console.warn('Jukboxx Channel: no songs found'); return; }
    if (window.JB_NEW) newest = songs.slice(-JB_NEW.COUNT).reverse(); // songs come oldest first
    VIDEOS = buildBroadcast(songs);
    var pos = broadcastPosition();
    currentIndex = pos.index;
    startOffset = pos.offset;

    window.JB_STATE = {
      getCurrentIndex: function () { return currentIndex; },
      getCurrentVideo: function () { return VIDEOS[currentIndex] || null; },
      getVideos: function () { return VIDEOS.slice(); }
    };

    updateInfo();
    updateMarquee();
    window.addEventListener('resize', function () { updateMarquee(); fitLine(); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { updateMarquee(); fitLine(); });
    updateLikeUI();
    loadYouTubeApi(createPlayer);
  }

  // Links like index.html#recommend (from the Wall) open the Recommend panel straight away
  function openRecommendFromHash() {
    var target = { '#recommend': '[recommend-btn]', '#how-it-works': '[open-hiw]' }[location.hash];
    if (!target) return;
    setTimeout(function () {
      var popup = document.getElementById('cv-popup');
      if (popup) popup.style.display = 'none';
      var btn = document.querySelector(target);
      if (btn) btn.click();
      history.replaceState(null, '', location.pathname + location.search);
    }, 300);
  }

  function init() {
    wireLikes();
    wireControls();
    wireRecommend();
    openRecommendFromHash();
    DATA.load().then(start);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
