// Jukboxx Recommend panel: opening/closing, live message preview and voice dictation.
// Sending the form itself lives in js/jukboxx-channel.js.
// Tells the channel to be quiet while dictating with the "jb:hush" event.
(function () {
  function $(id) { return document.getElementById(id); }

  function init() {
    var panel = document.querySelector('.c-recommend');
    var frame = panel && panel.querySelector('.rf');
    var form = $('wf-form-youtube-input');
    if (!frame || !form) return;
    var link = $('youtube-input'), comment = $('input-comment'), nick = $('nickname-input');

    // ---------- open / close ----------
    var FADE = 300, closeTimer = null, opener = null;
    function open(e) {
      clearTimeout(closeTimer);
      opener = e && e.currentTarget;
      panel.style.transition = 'none';
      panel.style.opacity = '0';
      panel.style.transform = 'translateY(12px)';
      panel.style.display = 'flex';
      panel.getBoundingClientRect();
      panel.style.transition = 'opacity ' + FADE + 'ms ease, transform ' + FADE + 'ms ease';
      panel.style.opacity = '1';
      panel.style.transform = 'none';
      panel.style.pointerEvents = 'auto';
      // on touch screens focusing would throw the keyboard over the panel
      if (window.matchMedia('(hover: hover)').matches) link.focus();
    }
    function close() {
      dictation.stop();
      document.dispatchEvent(new CustomEvent('jb:recommend-close'));
      panel.style.opacity = '0';
      panel.style.transform = 'translateY(12px)';
      panel.style.pointerEvents = 'none';
      clearTimeout(closeTimer);
      closeTimer = setTimeout(function () { panel.style.display = 'none'; }, FADE);
      if (opener && opener.focus) opener.focus();
    }
    document.querySelectorAll('[recommend-btn]').forEach(function (btn) {
      btn.setAttribute('role', 'button');
      btn.setAttribute('tabindex', '0');
      btn.addEventListener('click', open);
      btn.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(e); }
      });
    });
    panel.querySelectorAll('.rf-close, .close-popup, #kapish').forEach(function (el) {
      el.addEventListener('click', function (e) { e.preventDefault(); close(); });
    });
    document.addEventListener('keydown', function (e) {
      if (panel.style.display !== 'flex' || panel.style.pointerEvents === 'none') return;
      if (e.key === 'Escape') return close();
      if (e.key !== 'Tab') return;
      // keep the keyboard inside the panel
      var stops = Array.prototype.filter.call(frame.querySelectorAll('a[href], button, input, textarea, iframe'), function (el) {
        return el.offsetParent && !el.disabled;
      });
      var first = stops[0], last = stops[stops.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });

    // ---------- the message looks the way it will on the channel ----------
    var MAX = comment.maxLength; // the API keeps this many characters
    var count = $('rf-count'), by = $('rf-by');
    function refresh() {
      var name = nick.value.replace(/\s+/g, '');
      by.textContent = name ? (name[0] === '@' ? name : '@' + name) : '@you';
      by.parentNode.classList.toggle('is-hebrew', /[\u0590-\u05FF]/.test(comment.value)); // as on the channel
      count.textContent = comment.value.length + '/' + MAX;
      count.classList.toggle('is-full', comment.value.length >= MAX);
    }
    nick.addEventListener('input', refresh);
    comment.addEventListener('input', function () { dictation.cancel(); refresh(); });
    form.addEventListener('submit', function () { dictation.stop(); }, true);
    form.addEventListener('reset', function () { dictation.cancel(); setTimeout(refresh, 0); });

    // ---------- voice dictation (built into Chrome, Edge and Safari) ----------
    var dictation = (function () {
      var Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      var mic = $('rf-mic'), micLabel = $('rf-mic-label'), note = $('rf-voice-note');
      var langBox = $('rf-lang'), langs = langBox.querySelectorAll('button');
      if (!Recognition) return { stop: function () {}, cancel: function () {} };
      mic.hidden = false;
      langBox.hidden = false;

      var LANG_KEY = 'jb-dictation-lang';
      var saved = null;
      try { saved = localStorage.getItem(LANG_KEY); } catch (e) {}
      var lang = saved || (/^(he|iw)/i.test(navigator.language || '') ? 'he-IL' : 'en-US');

      // Phones repeat words in continuous mode, so there each tap records one passage
      var continuous = !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) &&
        !(navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

      var session = null; // the recording in progress, or null

      function showLang() {
        langs.forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.lang === lang ? 'true' : 'false'); });
      }
      function setListening(on) {
        frame.classList.toggle('is-listening', on);
        micLabel.textContent = on ? 'Stop' : 'Dictate';
        document.dispatchEvent(new CustomEvent('jb:hush', { detail: on }));
      }
      function end(s, text) {
        if (session !== s) return;
        session = null;
        setListening(false);
        note.textContent = text || '';
      }

      var ERRORS = {
        'not-allowed': 'The microphone is blocked. Allow it in your browser settings, then try again.',
        'service-not-allowed': 'Dictation is turned off on this device. You can still type your comment.',
        'audio-capture': 'No microphone was found.',
        'network': 'Dictation needs an internet connection. Try again in a moment.',
        'language-not-supported': 'This browser can\'t dictate in that language.',
        'no-speech': 'Nothing was heard. Tap Dictate and try again.'
      };

      function start() {
        var s = session = { rec: new Recognition(), before: comment.value.replace(/\s+$/, ''), stopping: false };
        var rec = s.rec;
        rec.lang = lang;
        rec.continuous = continuous;
        rec.interimResults = true;
        rec.onresult = function (e) {
          if (session !== s) return;
          var heard = '';
          for (var i = 0; i < e.results.length; i++) heard += ' ' + e.results[i][0].transcript.trim();
          heard = heard.trim();
          var text = s.before + (s.before && heard ? ' ' : '') + heard;
          comment.value = text.slice(0, MAX);
          comment.scrollTop = comment.scrollHeight;
          refresh();
          if (text.length >= MAX) end(s, 'That\'s the full length of a comment.'), rec.abort();
        };
        rec.onerror = function (e) {
          if (e.error !== 'aborted') end(s, ERRORS[e.error] || 'Dictation stopped. Try again.');
        };
        rec.onend = function () { end(s); };
        note.textContent = '';
        setListening(true);
        try { rec.start(); } catch (err) { end(s, 'Dictation couldn\'t start. Try again.'); }
      }
      // stop: keep listening results that are still on their way
      function stop() {
        var s = session;
        if (!s || s.stopping) return;
        s.stopping = true;
        s.rec.stop();
        setTimeout(function () { end(s); }, 1500); // some browsers never report the end
      }
      // cancel: the visitor is typing, so their text wins
      function cancel() {
        var s = session;
        if (!s) return;
        end(s);
        s.rec.abort();
      }

      mic.addEventListener('click', function () { if (session) stop(); else start(); });
      langs.forEach(function (b) {
        b.addEventListener('click', function () {
          var was = !!session;
          cancel();
          lang = b.dataset.lang;
          try { localStorage.setItem(LANG_KEY, lang); } catch (e) {}
          showLang();
          if (was) start();
        });
      });
      showLang();
      return { stop: stop, cancel: cancel };
    })();

    refresh();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
