'use strict';

// Which posts were hidden on which page, for the panel under the toolbar button. Posts cut out of X's data never reach the page, so only
// the background knows of them; those hidden once they were on the screen, only the page does. In memory only.

const HIDDEN_MAX = 2000;
const pageKey = path => path.match(/\/status\/\d+/)?.[0] ?? path.replace(/\/+$/, '');

function createHiddenHere() {
  const tabs = new Map();   // tab id -> Map(page -> Map(post id -> when))
  return {
    cut(tab, path, id, time) {
      const pages = tabs.get(tab) ?? new Map(), key = pageKey(path);
      tabs.set(tab, pages);
      const page = pages.get(key) ?? new Map();
      pages.set(key, page.set(id, time));
      if (page.size > HIDDEN_MAX) page.delete(page.keys().next().value);
    },
    // since: when the page was loaded; what was cut before that is history. Browsers that hide the exact time round it.
    on: (tab, path, since) => [...tabs.get(tab)?.get(pageKey(path)) ?? []].filter(([, time]) => time > since - 500).map(([id]) => id),
    closed: tab => tabs.delete(tab),
  };
}
