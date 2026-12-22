'use strict';

// Ends the home feed after a number of posts. More come on request, after a wait.
// Counted here, not in the page, so that a reload or a second tab brings nothing new.
// size() -> posts in a portion, 0 for no end; wait() -> ms; onOpen(): more may be shown now

const BREAK = 30 * 60_000;   // after so long without new posts, start afresh

function createPortions({ now, sleep, size, wait, onOpen }) {
  let shown = new Set(), left = 0, last = -Infinity, portion = 0, readyAt = 0;
  return {
    // ids: the posts on the page, from the top; the first `passed` of them are no further down than the user already was.
    // stop: the first that is too many, or null.
    look(ids, passed = 0) {
      let stop = null;
      if (portion !== size() || now() - last >= BREAK) { portion = left = size(); shown = new Set(); last = now(); }
      if (portion) for (const [i, id] of ids.entries()) {
        if (shown.has(id)) continue;
        if (!left && i >= passed) { stop = id; break; }
        shown.add(id);
        if (left) left--;
        last = now();
      }
      return { stop, open: !portion || left > 0, readyAt };
    },
    async more() {
      if (left || readyAt) return;
      readyAt = now() + wait();
      await sleep(wait());
      left = portion;
      last = now();
      readyAt = 0;
      onOpen();
    },
  };
}
