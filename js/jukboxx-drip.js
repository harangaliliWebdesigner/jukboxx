/* The pink on the opening screen: the whole smear slowly runs down until it stops,
   and round drops as wide as its fingers keep falling from it in a loop. */
(function () {
  var popup = document.getElementById('cv-popup');
  var svg = popup && popup.querySelector('.c-pink-blob svg');
  var path = svg && svg.querySelector('path');
  if (!path || !window.requestAnimationFrame) return;
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  // Units are the SVG's own (viewBox 887 x 384).
  // The smear starts at FROM of its drawn length and ends at TO, over about RUN seconds.
  var RUN = 16, FROM = 0.45, TO = 1.15;
  // x, y: tip of the finger. w: how wide the pull is. pull: how far it stretches before a drop. r: drop size.
  var DRIPS = [
    { x: 148.5, y: 358, w: 36, top: 150, pull: 16, r: 27, every: 8, delay: 0 },
    { x: 560, y: 367, w: 34, top: 120, pull: 18, r: 21, every: 8, delay: 3.6 }
  ];
  var LET_GO = 0.4;   // part of the cycle at which the drop leaves
  var GRAVITY = 230;  // low, so the drops ooze out before they fall
  var SNAP = 2.7;     // the neck breaks when the drop is this many radii away

  // Read the path's curves and split each one, so the stretch bends smoothly between its points.
  var n = path.getAttribute('d').match(/-?\d*\.?\d+(?:e-?\d+)?/g).map(Number);
  var pts = [[n[0], n[1]]];
  var SPLIT = 4;
  for (var i = 2; i + 5 < n.length; i += 6) {
    var a = pts[pts.length - 1], b = [n[i], n[i + 1]], c = [n[i + 2], n[i + 3]], d = [n[i + 4], n[i + 5]];
    for (var k = SPLIT; k > 0; k--) {
      var ab = mid(a, b, 1 / k), bc = mid(b, c, 1 / k), cd = mid(c, d, 1 / k);
      var abc = mid(ab, bc, 1 / k), bcd = mid(bc, cd, 1 / k), e = mid(abc, bcd, 1 / k);
      pts.push(ab, abc, e);
      a = e; b = bcd; c = cd;
    }
  }
  function mid(p, q, t) { return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; }
  function smooth(x) { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }

  // How much each drip moves each point: all of it at the tip, none at the body.
  var weights = pts.map(function (p) {
    return DRIPS.map(function (f) {
      var dx = (p[0] - f.x) / f.w;
      return Math.exp(-dx * dx / 2) * smooth((p[1] - f.top) / (f.y - f.top));
    });
  });

  // Let drops fall past the SVG's own box, to the bottom of the screen.
  svg.style.overflow = 'visible';
  var clipped = path.closest('[clip-path]');
  if (clipped) clipped.removeAttribute('clip-path');

  function shape() {
    var el = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    el.setAttribute('fill', path.getAttribute('fill'));
    path.parentNode.insertBefore(el, path);
    return el;
  }
  var drops = DRIPS.map(function () { return { drop: shape(), neck: shape() }; });

  // How long the smear is at time t. Each part of it runs at a slightly different speed.
  function length(x, t) {
    var p = Math.min(1, t / (RUN * (1 + 0.15 * Math.sin(x * 0.012))));
    return FROM + (TO - FROM) * (1 - Math.pow(1 - p, 2.2));
  }

  function stretch(f, s) {
    if (s < LET_GO) return f.pull * smooth(s / LET_GO);
    var u = (s - LET_GO) * f.every;  // seconds since the drop left
    return f.pull * Math.exp(-1.8 * u) * Math.cos(2.6 * u) * (1 - smooth((s - 0.85) / 0.15));
  }

  function xy(x, y) { return x.toFixed(2) + ' ' + y.toFixed(2) + ' '; }
  function circle(x, y, r) {
    return 'M' + xy(x - r, y) + 'a' + r + ' ' + r + ' 0 1 1 ' + 2 * r + ' 0a' + r + ' ' + r + ' 0 1 1 ' + -2 * r + ' 0Z';
  }

  // A drop is a circle that starts inside the tip of the finger and slides out of it.
  function drawDrop(el, f, s, tipY, t) {
    var u = (s - LET_GO) * f.every, r = f.r, x = f.x, tip = tipY - r, drop = '', neck = '';
    // the tip itself gets round before a drop, and goes back after it
    var round = r * (0.4 + 0.6 * smooth((s - 0.1) / (LET_GO - 0.1)) * (1 - smooth((u - 0.9) / 1.6)));
    var end = circle(x, tipY - round, round);
    if (u > 0) {
      var y = f.y * length(x, t - u) + f.pull - r + GRAVITY * u * u / 2;
      var d = y - tip, q = d / (r * SNAP);
      drop = circle(x, y, r);
      if (q > 0.05 && q < 1) {
        // the neck: a curve that touches both the tip and the drop, w wide in the middle
        var w = r * Math.sqrt(1 - q * q);
        var c = (d * d / 4 - r * r + w * w) / (2 * (r - w)), k = r / (r + c);
        var sx = (w + c) * k, sy = d / 2 * k, arc = 'A' + xy(c, c) + '0 0 ';
        neck = 'M' + xy(x + sx, tip + sy) + arc + '0 ' + xy(x + sx, y - sy) +
          'L' + xy(x - sx, y - sy) + arc + '0 ' + xy(x - sx, tip + sy) + 'Z';
      } else if (q >= 1) {
        // it snapped: both ends shrink back
        var tail = r * 0.4 * Math.exp((Math.sqrt(2 * r * SNAP / GRAVITY) - u) / 0.07), e = r * 0.29, g = r * 0.95;
        if (tail > 0.3) {
          neck = spike(x, y - g, e, -Math.min(tail, r * 0.4)) + spike(x, tip + g, e, Math.min(tail, r * 0.4));
        }
      }
    }
    el.drop.setAttribute('d', end + drop);
    el.neck.setAttribute('d', neck);
  }
  function spike(x, y, half, h) {
    return 'M' + xy(x - half, y) + 'Q' + xy(x, y + h * 0.3) + xy(x, y + h) + 'Q' + xy(x, y + h * 0.3) + xy(x + half, y) + 'Z';
  }

  function draw(t) {
    var pulls = DRIPS.map(function (f, i) {
      var s = t < f.delay ? 0 : ((t - f.delay) % f.every) / f.every;
      var v = stretch(f, s);
      drawDrop(drops[i], f, s, f.y * length(f.x, t) + v, t);
      return v;
    });
    var out = '';
    for (var i = 0; i < pts.length; i++) {
      var x = pts[i][0], y = pts[i][1], w = weights[i];
      if (y > 0) y *= length(x, t);
      for (var j = 0; j < pulls.length; j++) y += w[j] * pulls[j];
      out += (i === 0 ? 'M' : i % 3 === 1 ? 'C' : ' ') + x.toFixed(2) + ' ' + y.toFixed(2);
    }
    path.setAttribute('d', out + 'Z');
  }

  var start = null;
  function frame(now) {
    if (!popup.getClientRects().length) return;  // the opening screen was closed
    if (start === null) start = now;
    draw((now - start) / 1000);
    requestAnimationFrame(frame);
  }
  draw(0);
  requestAnimationFrame(frame);
})();
