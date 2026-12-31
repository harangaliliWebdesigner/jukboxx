/* The pink on the opening screen drips a little, in a seamless loop.
   The shape stays the original SVG path: only its hanging tips stretch, let a drop go and spring back. */
(function () {
  var popup = document.getElementById('cv-popup');
  var svg = popup && popup.querySelector('.c-pink-blob svg');
  var path = svg && svg.querySelector('path');
  if (!path || !window.requestAnimationFrame) return;
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  // Units are the SVG's own (viewBox 887 x 384).
  // x, y: tip of the drip. w: how wide the pull is. pull: how far it stretches. r: drop size, 0 for no drop.
  var DRIPS = [
    { x: 149, y: 354, w: 34, top: 150, pull: 34, r: 15, every: 6, delay: 0 },
    { x: 298, y: 293, w: 40, top: 150, pull: 20, r: 0, every: 6, delay: 3.8 },
    { x: 560, y: 363, w: 32, top: 120, pull: 40, r: 13.5, every: 6, delay: 2.4 }
  ];
  var LET_GO = 0.55;  // part of the cycle at which the drop leaves
  var GRAVITY = 620;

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

  var drops = DRIPS.map(function (f) {
    if (!f.r) return null;
    var el = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    el.setAttribute('fill', path.getAttribute('fill'));
    path.parentNode.insertBefore(el, path);
    return el;
  });

  function stretch(f, s) {
    if (s < LET_GO) return f.pull * smooth(s / LET_GO);
    var u = (s - LET_GO) * f.every;  // seconds since the drop left
    return f.pull * Math.exp(-3.2 * u) * Math.cos(5 * u) * (1 - smooth((s - 0.85) / 0.15));
  }

  function drawDrop(el, f, s, tipY) {
    var u = (s - LET_GO) * f.every;
    if (u <= 0) { el.setAttribute('d', ''); return; }
    var r = f.r * (0.55 + 0.45 * smooth(u / 0.28));  // swells as it leaves the tip
    var y = f.y + f.pull - r + GRAVITY * u * u / 2;
    // a thin neck joins the drop to the tip, then snaps and shrinks into the drop
    var neck = Math.max(r * 1.5, Math.min(y - tipY + r, r * 4.2 - 9 * r * Math.max(0, u - 0.36)));
    var top = y - neck, x = f.x;
    el.setAttribute('d', 'M' + x + ' ' + top.toFixed(2) +
      'C' + (x + r * 0.15).toFixed(2) + ' ' + (y - r * 1.5).toFixed(2) + ' ' + (x + r).toFixed(2) + ' ' + (y - r * 0.8).toFixed(2) + ' ' + (x + r).toFixed(2) + ' ' + y.toFixed(2) +
      'A' + r.toFixed(2) + ' ' + r.toFixed(2) + ' 0 0 1 ' + (x - r).toFixed(2) + ' ' + y.toFixed(2) +
      'C' + (x - r).toFixed(2) + ' ' + (y - r * 0.8).toFixed(2) + ' ' + (x - r * 0.15).toFixed(2) + ' ' + (y - r * 1.5).toFixed(2) + ' ' + x + ' ' + top.toFixed(2) + 'Z');
  }

  var start = null;
  function frame(now) {
    if (!popup.getClientRects().length) return;  // the opening screen was closed
    if (start === null) start = now;
    var t = (now - start) / 1000;
    var pulls = DRIPS.map(function (f, i) {
      var s = t < f.delay ? 0 : ((t - f.delay) % f.every) / f.every;
      var v = stretch(f, s);
      if (drops[i]) drawDrop(drops[i], f, s, f.y + v);
      return v;
    });
    var out = '';
    for (var i = 0; i < pts.length; i++) {
      var y = pts[i][1], w = weights[i];
      for (var j = 0; j < pulls.length; j++) y += w[j] * pulls[j];
      out += (i === 0 ? 'M' : i % 3 === 1 ? 'C' : ' ') + pts[i][0].toFixed(2) + ' ' + y.toFixed(2);
    }
    path.setAttribute('d', out + 'Z');
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
