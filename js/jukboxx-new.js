// "New on jukboxx": a short break between songs on the channel.
// Soap bubbles rise over black, and the newest songs float up in three big ones,
// each with a few seconds from the middle of its YouTube video.
// js/jukboxx-channel.js decides when it runs. Look: css/jb-new.css
(function () {
  var INTRO = 1.3;   // seconds of heading and small bubbles before the first song
  var EACH = 4;      // seconds each song is heard
  var COUNT = 3;
  var OUTRO = 1.2;   // the last bubble has popped and the next song is loading underneath
  var LENGTH = INTRO + EACH * COUNT + OUTRO;
  var RISE = 1.5;    // seconds a big bubble takes to float up into view
  var POP = 0.28;
  var CROP = 1.5;    // the video is this much taller than its bubble, so YouTube's own title is cropped out

  var box = null, canvas, g, size = { w: 0, h: 0 };
  var clips = [];
  var run = null;    // the break on screen now
  var calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  function clamp(x) { return Math.max(0, Math.min(1, x)); }
  function easeOut(x) { return 1 - Math.pow(1 - clamp(x), 3); }
  function el(tag, cls, parent, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    if (parent) parent.appendChild(n);
    return n;
  }

  // ---------- the three videos ----------
  // Called a little before the break, so the videos are loaded, silent and waiting at their middle.
  function prepare(songs) {
    if (box) return;
    var wrap = document.getElementById('cv-player-wrap');
    if (!wrap) return;
    box = el('div', 'jb-new', wrap);
    box.setAttribute('role', 'region');
    box.setAttribute('aria-label', 'New on jukboxx');
    canvas = el('canvas', '', box);
    canvas.setAttribute('aria-hidden', 'true');
    g = canvas.getContext('2d');
    el('h2', 'jb-new-title', box, 'new on jukboxx');
    clips = songs.slice(0, COUNT).map(makeClip);
  }

  function makeClip(song, i) {
    var clip = { song: song, ready: false, live: false, silent: false, volume: -1, dead: false };
    clip.node = el('div', 'jb-new-song', box);
    clip.ball = el('div', 'jb-new-ball', clip.node);
    clip.ball.setAttribute('aria-hidden', 'true');
    clip.ball.style.backgroundImage = 'url("https://i.ytimg.com/vi/' + song.youtubeId + '/hqdefault.jpg")';
    var video = el('div', 'jb-new-video', clip.ball);
    var target = el('div', '', video);
    el('div', 'jb-new-shine', clip.ball);
    var text = el('div', 'jb-new-text', clip.node);
    if (song.artist) el('bdi', 'jb-new-artist', text, song.artist);
    el('bdi', 'jb-new-name', text, song.title);
    var by = el('div', 'jb-new-by', text, 'recommended by ');
    el('bdi', '', by, song.by);

    if (!window.YT || !YT.Player) return clip; // the still picture stays
    clip.player = new YT.Player(target, {
      width: '100%', height: '100%', videoId: song.youtubeId,
      playerVars: {
        autoplay: 1, mute: 1, controls: 0, rel: 0, modestbranding: 1, playsinline: 1,
        iv_load_policy: 3, disablekb: 1, fs: 0, start: song.startTime || 0, origin: location.origin
      },
      events: {
        onReady: function (e) {
          if (clip.dead) return;
          e.target.getIframe().tabIndex = -1;
          e.target.mute();
          e.target.playVideo();
        },
        onStateChange: function (e) {
          if (clip.dead) return;
          if (e.data === YT.PlayerState.PLAYING) {
            if (!clip.ready) {
              clip.ready = true;
              var end = song.endTime || e.target.getDuration() || 0;
              e.target.seekTo(Math.max(0, ((song.startTime || 0) + end) / 2 - 2), true);
            }
            if (!clip.live) e.target.pauseVideo();
            else setTimeout(function () { video.classList.add('is-on'); }, 250);
          } else if (e.data === YT.PlayerState.PAUSED && clip.live && clip.volume > 0) {
            // some phones stop a video that gets its sound back by itself: go on without sound
            clip.silent = true;
            e.target.mute();
            e.target.playVideo();
          }
        }
      }
    });
    return clip;
  }

  function call(clip, name, arg) {
    try { if (clip.ready) clip.player[name](arg); } catch (err) {}
  }
  function setVolume(clip, v) {
    if (clip.silent || !clip.ready || v === clip.volume) return;
    if (v > 0 && clip.volume <= 0) call(clip, 'unMute');
    call(clip, 'setVolume', v);
    if (v === 0) call(clip, 'mute');
    clip.volume = v;
  }

  // ---------- where each bubble is ----------
  function measure() {
    var wrap = box.parentNode.getBoundingClientRect();
    var songBar = document.getElementById('cv-bar');
    var stage = songBar.previousElementSibling.getBoundingClientRect(); // the video
    var bar = songBar.getBoundingClientRect();
    box.style.top = (stage.top - wrap.top) + 'px';
    box.style.bottom = (wrap.bottom - bar.bottom) + 'px';
    var w = box.clientWidth, h = box.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
    var wide = w >= 640 && w > h * 1.1; // room for all three side by side
    var d = Math.round(wide ? Math.min(w * 0.27, h * 0.5) : Math.min(w * 0.62, h * 0.46));
    size = { w: w, h: h, d: d, wide: wide };
    canvas.width = w * dpr; canvas.height = h * dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    box.style.setProperty('--d', d + 'px');
    box.style.setProperty('--crop', CROP);
    clips.forEach(function (c) { c.height = c.node.offsetHeight; });
  }

  var LANES_WIDE = [[0.19, 0.5], [0.81, 0.15], [0.5, 0.85]];
  var LANES_TALL = [[0.36, 0.4], [0.64, 0.75], [0.44, 0.5]];

  function placeClip(c, i, t) {
    var from = INTRO + i * EACH;
    // side by side they wait for each other; on a phone each one leaves as the next arrives
    var until = size.wide ? LENGTH - OUTRO + i * 0.18 : from + EACH + 0.5;
    if (!size.wide && i === clips.length - 1) until = LENGTH - OUTRO + 0.2;
    var age = t - from, left = until - t;
    if (age <= 0 || left <= -POP) { c.node.style.visibility = 'hidden'; return; }

    var lane = (size.wide ? LANES_WIDE : LANES_TALL)[i];
    var head = size.h * (size.wide ? 0.17 : 0.15);
    var room = Math.max(0, size.h - head - c.height - 12);
    var drift = Math.min(room * 0.3, 26) * (1 - age / (until - from)); // never quite still
    var rest = head + room * lane[1] * 0.9 + drift;
    var rise = calm ? 1 : easeOut(age / RISE);
    var x = size.w * lane[0] + (calm ? 0 : Math.sin(t * 1.1 + i * 2) * Math.min(10, size.w * 0.012));
    var y = size.h + 20 + (rest - size.h - 20) * rise;
    var heard = age > 0.4 && age < EACH + 0.4;
    c.big = (c.big === undefined ? 1 : c.big) + ((heard || !size.wide ? 1 : 0.9) - (c.big === undefined ? 1 : c.big)) * 0.08;
    var gone = clamp(-left / POP);
    c.node.style.visibility = 'visible';
    c.node.style.opacity = (calm ? clamp(age / 0.5) : 1) * (1 - gone);
    c.node.style.transform = 'translate(' + (x - c.node.offsetWidth / 2).toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
    c.ball.style.transform = 'scale(' + (c.big * (1 + gone * 0.16)).toFixed(3) + ')';
    if (left <= 0 && !calm) splash(x, y + size.d / 2, size.d / 2 * c.big, gone);
  }

  // ---------- the small bubbles, as in the Instagram story ----------
  var small = [];
  for (var n = 0; n < 26; n++) {
    small.push({ x: Math.random(), y: Math.random(), r: 0.012 + Math.pow(Math.random(), 2.6) * 0.09, v: 45 + Math.random() * 80, p: Math.random() * 6.28, a: 6 + Math.random() * 16 });
  }
  function soap(x, y, r, alpha) {
    var f = g.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
    f.addColorStop(0, 'rgba(116,230,250,.03)');
    f.addColorStop(1, 'rgba(116,230,250,.32)');
    g.globalAlpha = alpha; g.fillStyle = f; g.strokeStyle = '#74e6fa'; g.lineWidth = Math.max(1.2, r * 0.035);
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.stroke();
    g.strokeStyle = '#fff'; g.lineCap = 'round'; g.lineWidth = Math.max(1.2, r * 0.06);
    g.beginPath(); g.arc(x, y, r * 0.72, 3.4, 4.3); g.stroke();
    g.globalAlpha = 1;
  }
  function splash(x, y, r, k) {
    g.globalAlpha = 1 - k; g.fillStyle = '#74e6fa';
    for (var i = 0; i < 14; i++) {
      var a = i / 14 * 6.283 + 0.2, q = r * (1.02 + k * (0.18 + 0.12 * (i % 3)));
      g.beginPath(); g.arc(x + Math.cos(a) * q, y + Math.sin(a) * q, r * (0.02 + 0.012 * (i % 3)), 0, 7); g.fill();
    }
    g.globalAlpha = 1;
  }

  function draw() {
    if (!run) return;
    var t = (performance.now() - run.start) / 1000;
    var unit = Math.min(size.w, size.h * 1.4), span = size.h * 1.3, still = calm ? 0 : t;
    g.clearRect(0, 0, size.w, size.h);
    small.forEach(function (b) {
      var y = ((b.y * span - b.v * still) % span + span) % span - size.h * 0.15;
      soap(b.x * size.w + Math.sin(still * 1.1 + b.p) * b.a, y, b.r * unit, b.r > 0.06 ? 0.5 : 0.8);
    });
    clips.forEach(function (c, i) { placeClip(c, i, t); });
    run.raf = requestAnimationFrame(draw);
  }

  // Sound and timing run on a timer, so the channel goes on when the tab is in the background
  function tick() {
    var t = (performance.now() - run.start) / 1000, sound = run.sound();
    clips.forEach(function (c, i) {
      var age = t - INTRO - i * EACH;
      if (age >= 0 && !c.live) { c.live = true; call(c, 'playVideo'); }
      // a video that finished loading late still joins in
      if (c.live && c.ready && !c.joined) { c.joined = true; call(c, 'playVideo'); }
      var v = sound ? Math.min(clamp((age - 0.3) / 0.6), clamp((EACH + 0.6 - age) / 0.6)) : 0;
      setVolume(c, Math.round(v * 100));
    });
    if (t >= LENGTH - 0.9 && !run.passed) { run.passed = true; run.next(); }
    if (run && t >= LENGTH) stop();
  }

  // opts.sound(): may the clips be heard now?  opts.next(): start the next song, under the last second
  function play(songs, opts) {
    prepare(songs);
    if (!box) { opts.next(); return; }
    run = { start: performance.now(), sound: opts.sound, next: opts.next };
    measure();
    window.addEventListener('resize', measure);
    box.classList.add('is-on');
    run.timer = setInterval(tick, 100);
    draw();
  }

  function stop() {
    if (!run) return;
    clearInterval(run.timer);
    cancelAnimationFrame(run.raf);
    window.removeEventListener('resize', measure);
    run = null;
    var old = box, oldClips = clips;
    box = null; clips = [];
    oldClips.forEach(function (c) { c.dead = true; call(c, 'mute'); });
    old.classList.remove('is-on');
    setTimeout(function () {
      oldClips.forEach(function (c) { try { if (c.player) c.player.destroy(); } catch (err) {} });
      old.remove();
    }, 600);
  }

  window.JB_NEW = { LENGTH: LENGTH, COUNT: COUNT, prepare: prepare, play: play, stop: stop };
})();
