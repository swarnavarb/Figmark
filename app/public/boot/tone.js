// The section's colour before the first paint. Safari takes its status bar
// colour from the first frame, so waiting for the app to load and set it left
// every section in Buy's. Keep in step with TONES in src/AppShell.tsx and the
// tabs' paths in src/components/TabBar.tsx.
//
// A file rather than an inline script so the Content-Security-Policy can
// refuse every inline script (staticwebapp.config.json).
(function () {
  var path = location.pathname;
  var starts = function (list) { return list.some(function (p) { return path.indexOf(p) === 0; }); };
  var tone = starts(['/social', '/messages']) ? ['social', '#FF3471']
    : starts(['/services', '/forwarders', '/community-service', '/packing']) ? ['services', '#3A8C4E']
    : starts(['/shop', '/sell', '/lots', '/lot/', '/routes']) ? ['sell', '#177ACE']
    : starts(['/discover']) ? ['discover', '#8B2FC9']
    : starts(['/quests']) ? ['quests', '#C46A08']
    : ['buy', '#B6FF2E'];
  if (path.indexOf('/social/f/') === 0) tone[1] = '#C627CB';
  document.documentElement.setAttribute('data-tone', tone[0]);
  document.querySelector('meta[name="theme-color"]').content = tone[1];
  // The strip over the loading screen (.boottop in loader.css).
  document.documentElement.style.setProperty('--boot-top', tone[1]);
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
