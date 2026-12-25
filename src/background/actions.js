'use strict';

// Mutes or blocks accounts on X, one at a time.
// decide(entry) -> 'mute' | 'block' | null, from the settings as they are now
// check(handle) -> { status, reset, skip, already }, asks X; skip means leave this account alone, already is 'mute' or 'block' if it is
// persist(): saves state() at once
// send(handle, 'mute' | 'block' | 'unmute' | 'unblock') -> { status, reset }
// onSettled(handle): done, or X says to leave the account alone

const ACTION_GAP  = 8000;
const RETRY_AFTER = 24 * 60 * 60_000;
const LOG_MAX     = 5000;
const REFUSED_REST = 60 * 60_000, TROUBLE_REST = 5 * 60_000;

function createActions({ send, decide, check, now, sleep, onChange, onSettled = () => {}, persist = async () => {} }) {
  let queue = new Map();       // handle -> { handle, country, tries, since, sent }, or with `undo`: 'unmute' | 'unblock'
  const log = new Map();       // handle -> { handle, action, country, status: done | failed | undone, time }
  let running = false, worked = 0, failsInARow = 0;
  let restUntil = 0, refused = false;   // after trouble; run() does nothing until then

  const queued = entry => queue.get(entry.handle) === entry;
  const drop = entry => { if (queued(entry)) queue.delete(entry.handle); };
  const ok = r => r.status >= 200 && r.status < 300;

  function finish(entry, action, worked) {
    drop(entry);
    if (worked && !entry.undo) onSettled(entry.handle);
    if (!entry.undo) log.delete(entry.handle);   // so that a second try counts as new
    if (!entry.undo) log.set(entry.handle, { handle: entry.handle, action, country: entry.country, status: worked ? 'done' : 'failed', time: now() });
    else if (worked && log.has(entry.handle)) log.get(entry.handle).status = 'undone';   // if not, it stays "done", so Undo can be tried again
    if (log.size > LOG_MAX) log.delete(log.keys().next().value);   // the oldest
  }

  async function step(entry) {
    let action = entry.undo ?? decide(entry), r = { status: 200 };
    if (!action && !entry.sent) return drop(entry);
    try {
      if (!entry.undo) r = await check(entry.handle);
      if (ok(r)) {
        // It worked last time, but the answer was lost or Firefox closed: note it, so that it can be undone.
        if (entry.sent && r.already === entry.sent) {
          finish(entry, entry.sent, true);
          onChange();
          return sleep(1000);
        }
        // Things may have changed while X was answering.
        if (!entry.undo) action = !r.skip && queued(entry) && decide(entry);
        if (!action) {
          drop(entry);
          if (r.skip) onSettled(entry.handle);
          return sleep(1000);
        }
        if (!entry.undo && entry.sent !== action) {
          const was = entry.sent;
          entry.sent = action;
          try { await persist(); } catch (e) { entry.sent = was; throw e; }   // unsaved, so the next try saves first again
        }
        r = await send(entry.handle, action);
      }
    } catch { r = { status: 0, offline: true }; }

    if (r.status === 429) return sleep(Math.max(60_000, (r.reset ?? 0) - now()));
    if (ok(r)) {
      worked++;
      failsInARow = 0;
      finish(entry, action, true);
      onChange();
      return sleep(ACTION_GAP);
    }
    // Next, please. Give up on an account only if others worked in the meantime: otherwise it is X or the login.
    if (r.status !== 401 && !r.offline) {
      entry.since ??= worked;
      entry.tries++;
    }
    if (entry.tries >= 3 && worked > entry.since) finish(entry, action, false);
    else if (queued(entry)) { drop(entry); queue.set(entry.handle, entry); }   // to the end
    if (++failsInARow >= 3 || r.status === 401) {
      failsInARow = 0;
      refused = r.status === 403;
      restUntil = now() + (refused ? REFUSED_REST : TROUBLE_REST);
    }
    onChange();
    return sleep(r.status >= 500 ? 60_000 : ACTION_GAP);
  }

  return {
    add(handle, country) {
      const h = handle.toLowerCase();
      const old = log.get(h);
      if (queue.has(h)) return;
      if (old && old.status !== 'undone' && !(old.status === 'failed' && now() - old.time >= RETRY_AFTER)) return;   // undone blocks nothing: undoing whitelists, and decide() still spares them while that stands
      queue.set(h, { handle: h, country, tries: 0 });
      onChange();
    },
    // The user follows them now. One already sent stays, to be noted.
    forget(h) { const e = queue.get(h); if (e && !e.undo && !e.sent) drop(e); },
    undo(handle) {
      const h = handle.toLowerCase(), done = log.get(h);
      queue.delete(h);
      if (done?.status === 'done') {   // before all the mutes and blocks
        const all = [...queue], first = all.filter(([, e]) => e.undo), entry = { handle: h, undo: 'un' + done.action, tries: 0 };
        queue = new Map([...first, [h, entry], ...all.filter(([, e]) => !e.undo)]);
      }
      onChange();
    },
    async run() {
      if (running) return;
      running = true;
      try {
        while (now() >= restUntil && queue.size) await step(queue.values().next().value);
      } finally { running = false; onChange(); }
    },
    resume() { restUntil = 0; },
    state: () => ({ queue: [...queue.values()], log: [...log.values()], paused: refused && now() < restUntil }),
    restore(s) {
      for (const e of s?.queue ?? []) queue.set(e.handle, e);
      for (const e of s?.log ?? []) log.set(e.handle, e);
    },
  };
}
