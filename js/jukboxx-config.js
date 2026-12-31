// Jukboxx site settings — the only file you normally need to edit.
window.JB_CONFIG = {
  // Address of the Jukboxx API (see supabase/README.md), no trailing slash.
  // Leave empty and the site still plays the channel, but likes are only
  // remembered in each visitor's own browser and the Recommend form is off.
  apiUrl: 'https://hbaydrceipumhgravxbo.supabase.co/functions/v1/jukboxx-api',

  // Supabase's public "anon" key. It is meant to be visible in the browser and
  // opens nothing but the API above. Never put the service_role key here.
  apiKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhiYXlkcmNlaXB1bWhncmF2eGJvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU4OTMzMzYsImV4cCI6MjA5MTQ2OTMzNn0.yriEbCXmm29VPNuKuCnI2Dem_vFOibHGvCNgL2sWhYQ',

  // Used for songs with no End Time, so every visitor's broadcast stays in sync.
  defaultDuration: 240,

  // All visitors see the same broadcast, counted from this moment.
  epoch: '2026-01-01T00:00:00Z',

  logoCarouselTotal: 6,
  logoCarouselSpeed: 0.08,
  logoCarouselStartDelay: 0.5,
  youtubePreview: {
    inputId: 'youtube-input',
    previewId: 'youtube-preview'
  }
};
