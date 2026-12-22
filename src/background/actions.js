'use strict';

// Mutes or blocks accounts on X, one at a time.
// decide(entry) -> 'mute' | 'block' | null, from the settings as they are now
// check(handle) -> { status, reset, skip }, asks X; skip means leave this account alone
// send(handle, 'mute' | 'block' | 'unmute' | 'unblock') -> { status, reset }

const ACTION_GAP  = 8000;
const RETRY_AFTER = 24 * 60 * 60_000;
const LOG_MAX     = 5000;

function createActions({ send, decide, check, now, sleep, onChange }) {
  let queue = [];              // { handle, country, topic, tries, refused }, or with `undo`: 'unmute' | 'unblock'
  const log = new Map();       // handle -> { handle, action, country, status: done | failed | undone, time }
  let running = false, paused = false;

  const drop = entry => { queue = queue.filter(e => e !== entry); };
  const ok = r => r.status >= 200 && r.status < 300;

  function finish(entry, action, worked) {
    drop(entry);
    if (!entry.undo) log.delete(entry.handle);   // so that a second try counts as new
    if (!entry.undo) log.set(entry.handle, { handle: entry.handle, action, country: entry.country, status: worked ? 'done' : 'failed', time: now() });
    else if (worked && log.has(entry.handle)) log.get(entry.handle).status = 'undone';   // if not, it stays "done", so Undo can be tried again
    if (log.size > LOG_MAX) log.delete(log.keys().next().value);   // the oldest
  }

  async function step(entry) {
    let action = entry.undo ?? decide(entry), r = { status: 200 };
    if (!action) return drop(entry);
    try {
      if (!entry.undo) r = await check(entry.handle);
      if (ok(r)) {
        // Things may have changed while X was answering.
        if (!entry.undo) action = !r.skip && queue.includes(entry) && decide(entry);
        if (!action) { drop(entry); return sleep(1000); }
        r = await send(entry.handle, action);
      }
    } catch { return sleep(30_000); }

    if (r.status === 429) return sleep(Math.max(60_000, (r.reset ?? 0) - now()));
    // Refused: usually the login, so stop everything. Refused again after Resume: it is this account.
    if (r.status === 401 || (r.status === 403 && !entry.refused)) {
      entry.refused = r.status === 403;
      paused = true;
      return;
    }
    if (ok(r)) finish(entry, action, true);
    else if (r.status === 403 || ++entry.tries >= 3) finish(entry, action, false);
    onChange();
    return sleep(r.status >= 500 ? 60_000 : ACTION_GAP);
  }

  return {
    add(handle, country, topic = false) {
      const h = handle.toLowerCase();
      const old = log.get(h), waiting = queue.find(e => e.handle === h);
      if (waiting) { waiting.topic ||= topic; return; }
      if (old && !(old.status === 'failed' && now() - old.time >= RETRY_AFTER)) return;
      queue.push({ handle: h, country, topic, tries: 0 });
      onChange();
    },
    undo(handle) {
      const h = handle.toLowerCase(), done = log.get(h);
      queue = queue.filter(e => e.handle !== h);
      if (done?.status === 'done') {
        const entry = { handle: h, undo: 'un' + done.action, tries: 0 };
        queue = [...queue.filter(e => e.undo), entry, ...queue.filter(e => !e.undo)];
      }
      onChange();
    },
    async run() {
      if (running) return;
      running = true;
      try {
        while (!paused && queue.length) await step(queue[0]);
      } finally { running = false; onChange(); }
    },
    resume() { paused = false; },
    state: () => ({ queue, log: [...log.values()], paused }),
    restore(s) {
      queue = s?.queue ?? [];
      for (const e of s?.log ?? []) log.set(e.handle, e);
    },
  };
}
