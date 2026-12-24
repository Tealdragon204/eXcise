'use strict';

// X's old site gives up on an answer after nine seconds and shows an error. Where eXcise lets the home feed load slowly (background/portions.js),
// the page gets more patience, for that request only, and more than the longest wait. The rebuilt site waits by itself. Runs before X's own scripts, and as one of them (world MAIN):
// anything of an add-on's own is dead once it is switched off or renewed, and X could load nothing at all until its page is reloaded.
// Nothing here can ask for the settings; feed.js writes on the page whether patience is wanted. Not known yet: it may be.
{
  const about = document.documentElement.dataset, page = XMLHttpRequest.prototype;
  if (!about.excisePatient) {   // not twice, when eXcise is renewed with X open
    about.excisePatient = 'maybe';
    const home = new WeakSet(), timeout = Object.getOwnPropertyDescriptor(page, 'timeout');
    // Proxies, so that they look and fail like the browser's own.
    page.open = new Proxy(page.open, { apply(open, request, args) {
      if (/\/graphql\/[^/]+\/Home(Latest)?Timeline/.test(String(args[1]))) home.add(request); else if (request) home.delete(request);
      return Reflect.apply(open, request, args);
    } });
    Object.defineProperty(page, 'timeout', { ...timeout, set: new Proxy(timeout.set, { apply: (set, request, [ms]) =>
      Reflect.apply(set, request, [home.has(request) && ms && about.excisePatient !== 'no' ? ms + 30 * 60_000 : ms]) }) });
  }
}
