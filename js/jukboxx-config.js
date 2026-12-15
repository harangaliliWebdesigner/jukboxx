// Jukboxx site settings — the only file you normally need to edit.
window.JB_CONFIG = {
  // Address of your Jukboxx API worker (see worker/README.md), no trailing slash.
  // Leave empty and the site still plays the channel, but likes are only
  // remembered in each visitor's own browser and the Recommend form is off.
  apiUrl: '',

  // Used for songs with no End Time, so every visitor's broadcast stays in sync.
  defaultDuration: 240,

  // All visitors see the same broadcast, counted from this moment.
  epoch: '2026-01-01T00:00:00Z',

  logoCarouselTotal: 6,
  logoCarouselSpeed: 0.08,
  logoCarouselStartDelay: 0.5,
  commentCarousel: {
    prevBtnId: 'prev-slide',
    nextBtnId: 'next-slide',
    slideClass: 'c-comment-wrapper',
    duration: 350,
    easing: 'cubic-bezier(.4,0,.2,1)'
  },
  youtubePreview: {
    inputId: 'youtube-input',
    previewId: 'youtube-preview'
  }
};
