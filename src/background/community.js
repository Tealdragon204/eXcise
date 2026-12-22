'use strict';

// Asks the X-Posed community list (github.com/xaitax/x-account-location-device, a free service by its author)
// which country accounts are from: 100 at once, where X allows 50 in 15 minutes. It learns which handles are asked about.
// Anyone can add to that list, so its answers are marked `shared`: good enough to hide a post, never to mute or block.

const COMMUNITY_URL = 'https://x-posed-cache.xaitax.workers.dev/lookup?users=';
const COMMUNITY_BATCH = 100, COMMUNITY_PER_MINUTE = 25;   // what its other users keep to
const COMMUNITY_REST = 60_000, COMMUNITY_AGAIN = 24 * 60 * 60_000;

// get(url) -> the parsed answer, or throws. learn([[handle, about]]) saves the answers.
function createCommunity({ get, learn, now }) {
  const asked = new Map();   // handle -> when
  let calls = [], restUntil = 0;

  async function askBatch(handles) {
    calls = calls.filter(t => now() - t < 60_000);
    if (now() < restUntil || calls.length >= COMMUNITY_PER_MINUTE) return;
    calls.push(now());
    for (const h of handles) asked.set(h, now());
    try {
      const { results } = await get(COMMUNITY_URL + handles.join(','));
      learn(handles.filter(h => Object.hasOwn(results, h)).map(h => {
        const r = results[h];
        return [h, { id: r.id, source: r.d, account_based_in: r.l, location_accurate: r.a, username_changes: { count: r.uc }, at: r.t * 1000 }];
      }));
    } catch {
      restUntil = now() + COMMUNITY_REST;
      for (const h of handles) asked.delete(h);
    }
  }

  return {
    // Done when all answers are in, or failed.
    ask(handles) {
      const news = [...new Set(handles)].filter(h => /^\w{1,15}$/.test(h) && !(now() - asked.get(h) < COMMUNITY_AGAIN)), batches = [];
      for (let i = 0; i < news.length; i += COMMUNITY_BATCH) batches.push(askBatch(news.slice(i, i + COMMUNITY_BATCH)));
      return Promise.all(batches);
    },
  };
}
