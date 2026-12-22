'use strict';

// Mutes or blocks accounts on X, one at a time.
// send(handle, 'mute' | 'block' | 'unmute' | 'unblock') -> { status, reset }

const ACTION_GAP  = 8000;
const RETRY_AFTER = 24 * 60 * 60_000;

function createActions({ send, allowed, now, sleep, onChange }) {
  let queue = [];              // { handle, action, country, tries }
  const log = new Map();       // handle -> { handle, action, country, status: done | failed | undone, time }
  let running = false, paused = false;

  const isUndo = e => e.action.startsWith('un');
  const drop = entry => { queue = queue.filter(e => e !== entry); };

  function finish(entry, ok) {
    drop(entry);
    if (isUndo(entry)) {
      if (ok) log.get(entry.handle).status = 'undone';
      return;
    }
    log.set(entry.handle, { handle: entry.handle, action: entry.action, country: entry.country, status: ok ? 'done' : 'failed', time: now() });
  }

  async function step(entry) {
    if (!isUndo(entry) && !allowed(entry.handle)) return drop(entry);

    let r;
    try { r = await send(entry.handle, entry.action); }
    catch { return sleep(30_000); }

    if (r.status === 429) return sleep(Math.max(60_000, (r.reset ?? 0) - now()));
    if (r.status === 401 || r.status === 403) { paused = true; return; }
    if (r.status >= 200 && r.status < 300) finish(entry, true);
    else if (++entry.tries >= 3) finish(entry, false);
    onChange();
    return sleep(r.status >= 500 ? 60_000 : ACTION_GAP);
  }

  return {
    add(handle, action, country) {
      const h = handle.toLowerCase();
      const old = log.get(h);
      if (queue.some(e => e.handle === h)) return;
      if (old && !(old.status === 'failed' && now() - old.time >= RETRY_AFTER)) return;
      queue.push({ handle: h, action, country, tries: 0 });
      onChange();
    },
    undo(handle) {
      const h = handle.toLowerCase(), done = log.get(h);
      queue = queue.filter(e => e.handle !== h);
      if (done?.status === 'done') {
        const entry = { handle: h, action: 'un' + done.action, country: done.country, tries: 0 };
        queue = [...queue.filter(isUndo), entry, ...queue.filter(e => !isUndo(e))];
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
