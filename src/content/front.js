'use strict';

// Tells the panel under the toolbar button what is in front of the user: whose posts are on the screen, and what was hidden on this page.

const hiddenOn = new Map();   // page -> ids of the posts hidden or dimmed here since it was opened
new MutationObserver(changes => {
  for (const { target } of changes) {
    const article = target.dataset.excise && (target.matches('article') ? target : target.querySelector('article')), id = article && postId(article);
    if (id) hiddenOn.set(here(), (hiddenOn.get(here()) ?? new Set()).add(id));
  }
}).observe(document.documentElement, { attributes: true, attributeFilter: ['data-excise'], subtree: true });

function inFront() {
  const seen = isProfile() ? [here().split('/')[1]] : allPosts().filter(a => {
    const r = a.getBoundingClientRect(), shown = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
    return a.checkVisibility() && rowOf(a).dataset.excise !== 'hide' && shown > Math.min(r.height, innerHeight) / 2;   // more than half of it
  }).sort((a, b) => (postId(b) === openedPost()) - (postId(a) === openedPost())).map(handleOn);
  return { path: here(), since: performance.timeOrigin, dark: isDark(), handles: [...new Set(seen.filter(Boolean))], hidden: [...hiddenOn.get(here()) ?? []] };
}
browser.runtime.onMessage.addListener(m => m.type === 'inFront' ? Promise.resolve(inFront()) : undefined);
