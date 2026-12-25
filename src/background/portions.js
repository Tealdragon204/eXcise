'use strict';

// The end of the home feed: after a number of posts, X's own answer to "more posts" takes a while.
// Nothing is drawn or hidden for it. X shows its own loading sign, where and how it does on a slow evening, keeps what is there, and puts new posts
// on top as ever. Counted here, not in the page, so that a reload or a second tab is not quicker.
// size() -> posts in a portion, 0 for no end; wait(luck) -> ms, by the settings as they are now; atEnd(tab) -> whether its reader has come to the end

const BREAK = 30 * 60_000;      // after so long without new posts, start afresh
const PATIENCE = 5 * 60_000;    // X asks for more long before its reader gets there. Whoever reads for so long needs no slowing down
const CURSORS_MAX = 100, LEFTOVERS_MAX = 20;   // pages; X only ever asks for the latest ones

function createPortions({ now, sleep, size, wait, atEnd }) {
  let left = 0, last = -Infinity, portion = 0;
  const kinds = new Map();      // X's cursor -> 'Top' or 'Bottom': what a request with it asks for
  const over = new Map();       // Bottom cursor -> the entries that were too many when it was given out; they come first next time
  const waits = new Map();      // what is waited for -> the promise. A page asked for again, after an error or a reload, does not wait again from the start
  const keep = (map, key, value, most = CURSORS_MAX) => { map.delete(key); map.set(key, value); if (map.size > most) map.delete(map.keys().next().value); };
  const fresh = () => { if (portion !== size() || now() - last >= BREAK) { portion = left = size(); last = now(); } };
  const log = [];               // for the report
  const note = what => { log.push({ time: now(), ...what }); if (log.length > 30) log.shift(); };

  async function hold(tab, isMore) {
    let start = now(), from = start, prev = start;
    const steady = () => { const n = now(); if (n < prev) { start -= prev - n; from -= prev - n; } prev = n; };   // the clock went back: what has passed still counts
    if (isMore) while (size() && !atEnd(tab) && now() - start < PATIENCE) { await sleep(150); steady(); }
    from = prev = now();
    const luck = drawLuck(), rest = () => size() ? from + wait(luck) - now() : 0;
    while (rest() > 0) { await sleep(Math.min(250, rest())); steady(); }   // in steps: it may be switched off or made shorter meanwhile
    portion = left = size(); last = now();
  }

  return {
    // First or more posts, if it is one of those two; null for new ones on top and what is not known.
    asks: cursor => cursor ? kinds.get(cursor) === 'Bottom' ? 'more' : null : 'first',
    leftovers: cursor => cursor && over.get(cursor) || [],
    // Resolves when the page may be given out. True if it took a while.
    async open(feed, cursor, tab) {
      const what = this.asks(cursor);
      if (!what || !size()) return false;
      fresh();
      if (left > 0) return false;
      const id = cursor ?? feed, start = now();
      if (!waits.has(id)) waits.set(id, hold(tab, what === 'more').finally(() => waits.delete(id)));
      await waits.get(id);
      note({ what: 'waited', took: now() - start });
      return true;
    },
    // entries: in X's order, each { posts: how many it shows }. cursors: [{ type, value }] of the same page. Returns those to give out now.
    // waited: what open() said. After a wait everyone who shared it gets a full portion: the first of them may be a page that was reloaded meanwhile.
    take(cursor, entries, cursors, waited = false) {
      for (const c of cursors) keep(kinds, c.value, c.type);
      const bottom = cursors.find(c => c.type === 'Bottom')?.value, what = this.asks(cursor);
      if (!size() || !what || !bottom) {   // without a cursor there is no next time
        if (size()) { fresh(); left = Math.max(0, left - entries.reduce((n, e) => n + e.posts, 0)); }
        return entries;
      }
      fresh();
      if (waited) left = size();
      let n = 0, shown = 0;   // at least one post: X takes a page without any for the end of the feed
      while (n < entries.length && (left > 0 || !shown || !entries[n].posts)) { shown += entries[n].posts; left -= entries[n++].posts; }
      left = Math.max(0, left);
      last = now();
      note({ what, given: n, posts: shown, kept: entries.length - n });
      if (n < entries.length) keep(over, bottom, entries.slice(n), LEFTOVERS_MAX); else over.delete(bottom);
      return entries.slice(0, n);
    },
    state: () => ({ left, portion, waiting: waits.size, log: [...log] }),
  };
}

// Between middle - around and middle + around, more often near the middle, like real loading times. Seconds in, milliseconds out.
const drawLuck = () => Math.random() + Math.random() - 1;
const drawWait = (middle, around, luck = drawLuck()) => Math.max(600, Math.round((middle + around * luck) * 1000));
