// Jukboxx Channel on phones: the like and social buttons over the video.
// They fade out when the screen is not touched for a while, and the next touch brings them back.
(function () {
  var IDLE = 5000; // milliseconds without a touch
  var rail = document.getElementById('jb-rail');
  var shield = document.getElementById('jb-shield');
  if (!rail || !shield) return;

  // on phones "Surprise me" sits to the right of the song name, on wider screens over the video
  var surprise = document.getElementById('surprise_me');
  var songBar = document.querySelector('.cv-bar-inner-title.homepage');
  if (surprise && songBar) {
    var video = surprise.parentNode;
    var phone = window.matchMedia('(max-width: 767px)');
    var place = function () { if (phone.matches) songBar.appendChild(surprise); else video.prepend(surprise); };
    surprise.setAttribute('role', 'button');
    surprise.setAttribute('aria-label', 'Surprise me');
    phone.addEventListener('change', place);
    place();
  }

  // the same social links as the top bar
  document.querySelectorAll('.nav-main .c-social-links a').forEach(function (link) {
    var copy = document.createElement('a');
    copy.href = link.href;
    copy.target = '_blank';
    copy.rel = 'noopener';
    copy.setAttribute('aria-label', /instagram/.test(link.href) ? 'Instagram' : /youtube/.test(link.href) ? 'YouTube' : 'Spotify');
    copy.appendChild(link.querySelector('svg').cloneNode(true));
    rail.appendChild(copy);
  });

  var timer = null;
  function setIdle(idle) {
    rail.classList.toggle('is-idle', idle);
    shield.classList.toggle('is-on', idle);
  }
  function wake() {
    clearTimeout(timer);
    setIdle(false);
    timer = setTimeout(function () { setIdle(true); }, IDLE);
  }

  // Wait for the whole tap on the video: waking on touch-down would let the same tap press a button
  shield.addEventListener('click', wake);
  document.addEventListener('pointerdown', function (e) { if (e.target !== shield) wake(); });
  rail.addEventListener('focusin', wake);
  wake();
})();
