'use strict';

// Asks the X-Posed community list (github.com/xaitax/x-account-location-device, a free service by its author)
// which country accounts are from: 100 at once, where X allows 50 in 15 minutes. It learns which handles are asked about.
// Anyone can add to that list, so its answers are marked `shared`: good enough to hide a post, never to mute or block.

const COMMUNITY_URL = 'https://x-posed-cache.xaitax.workers.dev';
const COMMUNITY_BATCH = 100, COMMUNITY_PER_MINUTE = 25;   // what its other users keep to
const GIVE_BATCH = 200;
const OUTBOX_MAX = 2000;
const COMMUNITY_REST = 60_000, COMMUNITY_AGAIN = 24 * 60 * 60_000;

// request(url, body) -> the parsed answer, or throws, with the `status` if there was one; a body is posted. learn([[handle, about]]) saves the answers.
function createCommunity({ request, learn, now }) {
  const asked = new Map();   // handle -> when
  const outbox = new Map();  // handle -> entry, answers from X to give back
  let calls = [], restUntil = 0;

  function mayCall() {
    calls = calls.filter(t => now() - t < 60_000);
    if (now() < restUntil || calls.length >= COMMUNITY_PER_MINUTE) return false;
    calls.push(now());
    return true;
  }

  async function askBatch(handles) {
    if (!mayCall()) return;
    for (const h of handles) asked.set(h, now());
    try {
      const { results } = await request(`${COMMUNITY_URL}/lookup?users=${handles.join(',')}`);
      learn(handles.filter(h => Object.hasOwn(results, h) && results[h]).map(h => {
        const r = results[h];
        return [h, { id: r.id, source: r.d, account_based_in: r.l, location_accurate: r.a, username_changes: { count: r.uc }, at: r.t * 1000 }];
      }));
    } catch {
      restUntil = now() + COMMUNITY_REST;
      for (const h of handles) asked.delete(h);
    }
  }

  return {
    // about: what X just said. The list has no use for accounts without a place.
    give(handle, about) {
      if (!about.account_based_in || outbox.size >= OUTBOX_MAX) return;
      outbox.set(handle, { l: about.account_based_in, d: about.source ?? '', a: about.location_accurate !== false, id: about.id, uc: Number(about.username_changes?.count) || undefined });
    },
    // Called every few minutes; sends what has gathered. mayGive(handle, id): the user may have followed them since.
    async flush(mayGive) {
      for (const [h, e] of outbox) if (!mayGive(h, e.id)) outbox.delete(h);
      if (!outbox.size || !mayCall()) return;
      const batch = [...outbox].slice(0, GIVE_BATCH);
      for (const [h] of batch) outbox.delete(h);
      try { await request(`${COMMUNITY_URL}/contribute`, JSON.stringify({ entries: Object.fromEntries(batch) })); }
      catch (e) {
        if (e.status >= 400 && e.status < 500 && e.status !== 429) return;   // it does not want these
        restUntil = now() + COMMUNITY_REST;
        for (const [h, e] of batch) outbox.set(h, e);
      }
    },
    drop: handle => outbox.delete(handle),
    forget: () => outbox.clear(),
    // Done when all answers are in, or failed.
    ask(handles) {
      const news = [...new Set(handles)].filter(h => /^\w{1,15}$/.test(h) && !(now() - asked.get(h) < COMMUNITY_AGAIN)), batches = [];
      for (let i = 0; i < news.length; i += COMMUNITY_BATCH) batches.push(askBatch(news.slice(i, i + COMMUNITY_BATCH)));
      return Promise.all(batches);
    },
  };
}
