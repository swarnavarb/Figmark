// The header is one colour on every tab (--top-rgb in src/styles.css); the
// theme-color in index.html already matches it, so nothing to do before paint
// but note which tab this is.
//
// A file rather than an inline script so the Content-Security-Policy can
// refuse every inline script (staticwebapp.config.json).
(function () {
  var path = location.pathname;
  var starts = function (list) { return list.some(function (p) { return path.indexOf(p) === 0; }); };
  var tone = starts(['/social', '/messages']) ? 'social'
    : starts(['/services', '/forwarders']) ? 'services'
    : starts(['/shop', '/sell', '/lots', '/lot/', '/routes', '/community-service']) ? 'sell'
    : starts(['/discover']) ? 'discover'
    : starts(['/quests']) ? 'quests'
    : 'buy';
  document.documentElement.setAttribute('data-tone', tone);
})();

// The loading screen is for the first load of a session only: a refresh or a
// reopened tab later in the same session goes straight to the page (and its
// skeletons). src/components/Preloader.tsx sets the flag once it has shown.
(function () {
  try {
    if (sessionStorage.getItem('fm:booted') === '1') document.documentElement.setAttribute('data-booted', '');
  } catch (e) { /* Storage refused: show it. */ }
})();

// The reader's text size, before the first paint, so nothing reflows when the
// app arrives. Keep in step with src/textSize.ts.
(function () {
  try {
    var size = localStorage.getItem('figmark:text-size');
    if (size === 'large' || size === 'larger') document.documentElement.setAttribute('data-text-size', size);
  } catch (e) { /* Storage refused: default size. */ }
})();

// Full or reduced motion, before the first paint, so nothing starts moving
// only to stop. The signed-in account's choice from the profile menu (kept in
// figmark:motion only while that account is signed in), else the phone's.
// Keep in step with src/motion.ts.
(function () {
  var choice = null;
  try { choice = localStorage.getItem('figmark:motion'); } catch (e) { /* Storage refused: the phone decides. */ }
  if (choice !== 'full' && choice !== 'reduced') {
    choice = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduced' : 'full';
  }
  document.documentElement.setAttribute('data-motion', choice);
})();
