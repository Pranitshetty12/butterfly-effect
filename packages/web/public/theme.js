// Runs before first paint so the page never flashes the wrong theme.
(function () {
  var theme = null;
  try {
    theme = localStorage.getItem('theme');
  } catch (error) {}
  if (theme !== 'light' && theme !== 'dark') theme = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme;
})();
