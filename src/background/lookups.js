'use strict';

// Spends X's 50 country lookups per 15 minutes on the accounts that matter most.
// fetchAbout(handle) -> { status, about, remaining, reset }, reset in ms since 1970.

const LOOKUP_RESERVE   = 5;        // left for the user's own visits to About pages
const URGENT_RESERVE   = 20;       // left for urgent lookups until the window is nearly over
const WINDOW_NEARLY_UP = 120_000;
const LOOKUP_WINDOW    = 15 * 60_000;
const FAILS_MAX        = 40;
const WAITING_MAX      = 5000;     // weeks of lookups; more would never be reached
const GIVE_UP          = 24 * 60 * 60_000;

// on() says whether to look anything up at all, wanted(handle, marks) whether that account still needs it, inUse() whether X is open.
// save(handle, about, marks) gets back the marks given to add().
function createLookups({ fetchAbout, save, now, sleep, onChange, on = () => true, wanted = () => true, inUse = async () => true }) {
  const waiting = new Map();       // handle -> { priority, seen, last, marks, fails }
  const gaveUp = new Map();        // handle -> when
  let clock = 0, failsInARow = 0;
  let remaining = null, reset = 0; // null: not known yet for this window
  let running = false, broken = false, wake = null;

  function next() {
    let best = null;
    // Accounts that failed go last. Among equals, the one seen most, then the one seen most recently.
    const better = (a, b) => a.fails - b.fails || a.priority - b.priority || b.seen - a.seen || b.last - a.last;
    for (const [handle, w] of waiting) if (!best || better(w, best) < 0) best = { handle, ...w };
    return best;
  }

  async function affordable(priority) {
    if (now() >= reset) remaining = null;
    if (remaining === null) return true;
    if (!await inUse()) return remaining > 0;   // nobody to keep any for
    return remaining > (priority < 3 || reset - now() <= WINDOW_NEARLY_UP ? LOOKUP_RESERVE : URGENT_RESERVE);
  }

  // Trouble at X or with the connection: wait longer each time.
  const nap = ms => Promise.race([sleep(ms), new Promise(r => { wake = r; })]);
  const rest = () => nap(Math.min(300_000, 30_000 * 2 ** failsInARow++));

  async function step({ handle, priority }) {
    if (!await affordable(priority)) {
      return nap(Math.min(5000, Math.max(1, reset - now())));
    }

    let r;
    try { r = await fetchAbout(handle); }
    catch { return rest(); }

    if (r.reset) { remaining = r.remaining; reset = r.reset; }
    if (r.status === 200) {
      failsInARow = 0;
      save(handle, r.about ?? {}, waiting.get(handle)?.marks);
      waiting.delete(handle);
    } else if (r.status === 429) {
      remaining = 0;
      if (!(reset > now())) reset = now() + LOOKUP_WINDOW;
    } else if (r.status === 400 || r.status === 404) {
      broken = true;               // X retired the lookup ID
    } else if (r.status === 401) {
      return sleep(60_000);        // logged out; try again later
    } else {
      // Mostly it is X, not the account. It goes last, so trying it many times holds up nobody.
      const w = waiting.get(handle);
      if (w && ++w.fails >= FAILS_MAX) { waiting.delete(handle); gaveUp.set(handle, now()); }
      onChange();
      return rest();
    }
    onChange();
    return sleep(1000);
  }

  return {
    // again: a post that has been counted.
    add(handle, priority, marks, again = false) {
      const h = handle.toLowerCase(), w = waiting.get(h);
      if (w) Object.assign(w, { seen: w.seen + !again, last: ++clock, priority: Math.min(w.priority, priority), marks: { ...w.marks, ...marks } });
      else {
        if (priority > 0 && now() - gaveUp.get(h) < GIVE_UP) return;   // X kept refusing: leave it for a day, however often it is seen again (priority 0 is the user asking)
        if (priority >= 2 && waiting.size >= WAITING_MAX) {   // full: the oldest that was seen only once makes room, or else the one not seen for longest
          let out = null;
          for (const [old, o] of waiting) if (o.priority >= Math.max(3, priority) && (!out || ((o.seen > 1) - (out.seen > 1) || o.last - out.last) < 0)) out = { old, ...o };
          if (!out) return;
          waiting.delete(out.old);
        }
        waiting.set(h, { priority, seen: 1, last: ++clock, marks, fails: 0 });
      }
      if (priority < 3) wake?.();   // do not let an urgent account wait out a nap
    },
    // For adding one again and again, which should not count as seeing it often.
    hasRoomFor: h => !waiting.has(h) && waiting.size < WAITING_MAX && !(now() - gaveUp.get(h) < GIVE_UP),
    forgetMarks(h) { if (waiting.get(h)?.marks) { waiting.get(h).marks = undefined; onChange(); } },
    // Returns the marks of the account.
    drop(handle) {
      const h = handle.toLowerCase(), marks = waiting.get(h)?.marks;
      waiting.delete(h);
      return marks;
    },
    async run() {
      if (running) return;
      running = true;
      try {
        for (let n; on() && !broken && (n = next());) {
          if (wanted(n.handle, n.marks)) await step(n);
          else waiting.delete(n.handle);
        }
      } finally { running = false; }
    },
    resume() { broken = false; },
    status: () => ({ waiting: waiting.size, remaining, reset, broken }),
    pending: () => [...waiting].map(([handle, w]) => ({ handle, priority: w.priority, seen: w.seen, marks: w.marks })),
    restore(list) { for (const { handle, priority, seen, marks } of list ?? []) waiting.set(handle, { priority, seen, last: ++clock, marks, fails: 0 }); },
  };
}
