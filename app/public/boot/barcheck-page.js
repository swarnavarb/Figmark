// TEMPORARY, with /barcheck.html: the question, and the answer to send back.
(function () {
  var check = window.barcheck, main = document.getElementById('main');
  var add = function (tag, text, to) {
    var node = document.createElement(tag);
    node.textContent = text;
    (to || main).appendChild(node);
    return node;
  };
  if (check.done) {
    document.getElementById('strip').remove();
    document.getElementById('band').remove();
    add('h1', 'Done, thank you').style.paddingTop = '30px';
    add('p', 'Send a screenshot of this page.');
    var version = /Version\/([\d.]+)/.exec(navigator.userAgent);
    add('code', check.said + ' · ' + (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') + ' phone · Safari ' + (version ? version[1] : '?'));
    return;
  }
  var test = check.test, strip = document.getElementById('strip');
  Object.assign(document.body.style, test.body);
  strip.style.backgroundColor = test.green;
  Object.assign(strip.style, test.strip);
  document.getElementById('band').style.background = test.green;
  add('h1', 'Test ' + test.id);
  add('p', 'Look behind the clock. Is it the same green as the band below it?');
  var link = function (text, worked) {
    var said = check.said + test.id + (worked ? '+' : '-');
    var letter = /[A-F]/.test(test.id);
    // A letter that works is the answer; a plain green that does not is the limit.
    var over = letter === worked || check.at === check.tests.length - 1;
    var node = add('a', text);
    node.href = '?n=' + (check.at + 1) + '&a=' + encodeURIComponent(said) + (over ? '&done' : '');
    return node;
  };
  link('Yes, same green', true).className = 'yes';
  link('No, dark or different', false);
})();
