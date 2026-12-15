// Jukboxx Chart — ranks every song on the channel by likes.
// Uses the first row on the page as the template, so the Webflow design stays as-is.
(function () {
  function init() {
    var list = document.querySelector('.collection-list-7');
    var template = list && list.querySelector('.collection-item-5');
    if (!list || !template || !window.JB_DATA) return;
    template = template.cloneNode(true);

    window.JB_DATA.load().then(function (songs) {
      if (!songs.length) return;
      songs.sort(function (a, b) {
        return (b.likes - a.likes) || a.name.localeCompare(b.name);
      });
      var frag = document.createDocumentFragment();
      songs.forEach(function (s, i) {
        var row = template.cloneNode(true);
        var rank = row.querySelector('[rank-number]');
        if (rank) rank.textContent = i + 1;
        var title = row.querySelector('#cv-title') || row.querySelector('.cv-info .c-title-1');
        if (title) title.textContent = s.name;
        var by = row.querySelector('#cv-by');
        if (by) by.textContent = s.by;
        var likes = row.querySelector('#cv-like-count') || row.querySelector('.likes-target');
        if (likes) likes.textContent = s.likes;
        var links = row.querySelectorAll('.c-social-links a');
        if (links[0]) { links[0].href = s.videoUrl; links[0].target = '_blank'; links[0].rel = 'noopener'; }
        if (links[1]) {
          if (s.spotify) { links[1].href = s.spotify; links[1].target = '_blank'; links[1].rel = 'noopener'; links[1].style.display = ''; }
          else links[1].style.display = 'none';
        }
        // ids must stay unique on the page
        row.querySelectorAll('[id]').forEach(function (el) { el.removeAttribute('id'); });
        frag.appendChild(row);
      });
      list.innerHTML = '';
      list.appendChild(frag);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
