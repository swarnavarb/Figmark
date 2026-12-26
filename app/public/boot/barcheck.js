// TEMPORARY, with /barcheck.html. Before the first paint: which test this is.
// Letters are ways of asking for the full acid green, best first; numbers are
// plainer greens, darkest first. Each is a page of its own, as Safari looks
// again only on a new page. The first letter that works ends it.
window.barcheck = (function () {
  var ACID = 'rgb(182, 255, 46)';
  var tests = [
    { id: 'A', green: ACID },
    { id: 'B', green: ACID, root: { colorScheme: 'light' } },
    { id: 'C', green: ACID, strip: { backgroundColor: 'rgba(182, 255, 46, 0.8)' } },
    { id: 'D', green: ACID, strip: { backgroundColor: 'transparent', backgroundImage: 'linear-gradient(' + ACID + ', ' + ACID + ')' } },
    { id: 'E', green: ACID, root: { colorScheme: 'light', backgroundColor: ACID }, body: { backgroundColor: ACID } },
    { id: 'F', green: ACID, root: { colorScheme: 'light', backgroundColor: ACID }, body: { backgroundColor: ACID }, strip: { display: 'none' } },
    { id: '1', green: 'rgb(118, 175, 15)' },
    { id: '2', green: 'rgb(129, 189, 21)' },
    { id: '3', green: 'rgb(140, 203, 26)' },
    { id: '4', green: 'rgb(150, 215, 31)' },
    { id: '5', green: 'rgb(160, 228, 36)' },
    { id: '6', green: 'rgb(171, 241, 41)' },
  ];
  var asked = new URLSearchParams(location.search);
  var at = Number(asked.get('n')) || 0;
  var said = (asked.get('a') || '').replace(/[^A-F1-6+-]/g, '');
  var test = tests[at];
  if (test && !asked.has('done')) Object.assign(document.documentElement.style, test.root);
  return { tests: tests, at: at, said: said, test: test, done: asked.has('done') || !test };
})();
