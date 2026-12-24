'use strict';

// X's old site gives up on an answer after nine seconds and shows an error. Where eXcise lets the home feed load slowly (background/portions.js),
// the page gets more patience, for that request only. The rebuilt site waits by itself. Runs before X's own scripts.
{
  const page = window.wrappedJSObject?.XMLHttpRequest?.prototype, home = new WeakSet();
  const slow = () => typeof settings === 'undefined' || !settings || (settings.enabled && settings.stopAfter > 0);   // not known yet: may be
  if (page) {
    const { open } = page, own = Object.getOwnPropertyDescriptor(page, 'timeout');
    page.open = exportFunction(function (method, url, ...rest) {
      if (/\/graphql\/[^/]+\/Home(Latest)?Timeline/.test(String(url))) home.add(this); else home.delete(this);
      return Reflect.apply(open, this, [method, url, ...rest]);
    }, window);
    Object.defineProperty(page, 'timeout', {
      configurable: true, enumerable: true, get: own.get,
      set: exportFunction(function (ms) { Reflect.apply(own.set, this, [home.has(this) && ms && slow() ? ms + 15 * 60_000 : ms]); }, window),
    });
  }
}
