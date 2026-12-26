// Home's first screen, or Discover's, in the page before the app is (vite.first-screen.ts).
(function () {
  var page = document.documentElement.hasAttribute('data-first') && document.querySelector('.boot__page');
  if (!page) return;
  // Where the band's pattern picks up from the header's (useBandTop in FeedPage).
  var band = page.querySelector('[data-home-top]');
  var top = 0;
  for (var node = band; node; node = node.offsetParent) top += node.offsetTop;
  if (band) band.style.setProperty('--band-top', top + 'px');
  // A tap before the app is here is kept, and made for them once it is (components/Preloader.tsx).
  page.addEventListener('click', function (event) {
    var pressed = event.target.closest('a, button');
    if (!pressed) return;
    event.preventDefault();
    page.querySelectorAll('.is-tapped').forEach(function (other) { other.classList.remove('is-tapped'); });
    pressed.classList.add('is-tapped');
  });
})();
