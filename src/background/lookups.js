'use strict';

// Spends X's 50 country lookups per 15 minutes on the accounts that matter most.
// fetchAbout(handle) -> { status, about, remaining, reset }, reset in ms since 1970.

const LOOKUP_RESERVE   = 5;        // left for the user's own visits to About pages
const URGENT_RESERVE   = 20;       // left for urgent lookups until the window is nearly over
const WINDOW_NEARLY_UP = 120_000;
const LOOKUP_WINDOW    = 15 * 60_000;
const WAITING_MAX      = 5000;     // weeks of lookups; more would never be reached

// on() says whether to look anything up at all, wanted(handle) whether that account still needs it.
function createLookups({ fetchAbout, save, now, sleep, onChange, on = () => true, wanted = () => true }) {
  const waiting = new Map();       // handle -> { priority, seen, tries }
  let remaining = null, reset = 0; // null: not known yet for this window
  let running = false, broken = false, wake = null;

  function next() {
    let best = null;
    for (const [handle, w] of waiting)
      if (!best || w.priority < best.priority || (w.priority === best.priority && w.seen > best.seen)) best = { handle, ...w };
    return best;
  }

  function affordable(priority) {
    if (now() >= reset) remaining = null;
    if (remaining === null) return true;
    return remaining > (priority < 3 || reset - now() <= WINDOW_NEARLY_UP ? LOOKUP_RESERVE : URGENT_RESERVE);
  }

  async function step({ handle, priority }) {
    if (!affordable(priority)) {
      const nap = Math.min(5000, Math.max(1, reset - now()));
      return Promise.race([sleep(nap), new Promise(r => { wake = r; })]);
    }

    let r;
    try { r = await fetchAbout(handle); }
    catch { return sleep(30_000); }

    if (r.reset) { remaining = r.remaining; reset = r.reset; }
    if (r.status === 200) {
      save(handle, r.about ?? {});
      waiting.delete(handle);
    } else if (r.status === 429) {
      remaining = 0;
      if (!(reset > now())) reset = now() + LOOKUP_WINDOW;
    } else if (r.status === 400 || r.status === 404) {
      broken = true;               // X retired the lookup ID
    } else if (r.status === 401 || r.status === 403) {
      return sleep(60_000);        // logged out; try again later
    } else {
      const w = waiting.get(handle);
      if (w && ++w.tries >= 3) waiting.delete(handle);
      return sleep(30_000);
    }
    onChange();
    return sleep(1000);
  }

  return {
    add(handle, priority) {
      const h = handle.toLowerCase(), w = waiting.get(h);
      if (w) { w.seen++; w.priority = Math.min(w.priority, priority); }
      else if (priority < 3 || waiting.size < WAITING_MAX) waiting.set(h, { priority, seen: 1, tries: 0 });
      if (priority < 3) wake?.();   // do not let an urgent account wait out a nap
    },
    drop: handle => waiting.delete(handle.toLowerCase()),
    async run() {
      if (running) return;
      running = true;
      try {
        for (let n; on() && !broken && (n = next());) {
          if (wanted(n.handle)) await step(n);
          else waiting.delete(n.handle);
        }
      } finally { running = false; }
    },
    resume() { broken = false; },
    status: () => ({ waiting: waiting.size, remaining, reset, broken }),
    pending: () => [...waiting].map(([handle, w]) => ({ handle, priority: w.priority, seen: w.seen })),
    restore(list) { for (const { handle, priority, seen } of list ?? []) waiting.set(handle, { priority, seen, tries: 0 }); },
  };
}
