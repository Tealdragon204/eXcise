'use strict';

// Reads posts out of X's timeline data and removes the ones we don't want. Works on parsed JSON only.

const FILTERED_OPS = new Set(['HomeTimeline', 'HomeLatestTimeline', 'SearchTimeline', 'TweetDetail']);
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };

const unwrap = r => r?.tweet ?? r;   // TweetWithVisibilityResults keeps the post one level down

function ownText(t) {
  const text = t?.note_tweet?.note_tweet_results?.result?.text ?? t?.legacy?.full_text ?? '';
  return text.replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ENTITIES[e]);
}

function toPost(itemContent) {
  let t = unwrap(itemContent?.tweet_results?.result);
  t = unwrap(t?.legacy?.retweeted_status_result?.result) ?? t;
  const user = t?.core?.user_results?.result;
  const handle = user?.core?.screen_name ?? user?.legacy?.screen_name;
  if (!t?.rest_id || !handle) return null;
  return {
    id: t.rest_id,
    handle,
    userId: user.rest_id,
    following: user.relationship_perspectives?.following ?? user.legacy?.following,   // undefined: X did not say
    text: [ownText(t), ownText(unwrap(t.quoted_status_result?.result))].filter(Boolean).join('\n'),
  };
}

function findInstructions(o, depth = 0) {
  if (!o || typeof o !== 'object' || depth > 8) return [];
  if (Array.isArray(o.instructions)) return o.instructions;
  for (const v of Object.values(o)) {
    const found = findInstructions(v, depth + 1);
    if (found.length) return found;
  }
  return [];
}

function readPosts(json) {
  const posts = [];
  const take = c => { const p = toPost(c); if (p) posts.push(p); };
  for (const ins of findInstructions(json)) {
    for (const e of [...(ins.entries ?? []), ...(ins.entry ? [ins.entry] : [])]) {
      take(e.content?.itemContent);
      e.content?.items?.forEach(i => take(i.item?.itemContent));
    }
    ins.moduleItems?.forEach(i => take(i.item?.itemContent));
  }
  return posts;
}

// keep(post) decides. Returns how many posts were removed.
// Outside conversations one rejected entry stays if nothing else is left: X takes a batch without posts for an
// empty feed and stops loading. The page script hides it.
function filterFeed(json, op, keep) {
  let removed = 0;
  const wanted = itemContent => {
    const p = toPost(itemContent);
    if (!p || keep(p)) return true;
    removed++;
    return false;
  };
  const hasPost = items => items.some(i => i.item?.itemContent?.tweet_results);

  for (const ins of findInstructions(json)) {
    if (ins.moduleItems) ins.moduleItems = ins.moduleItems.filter(i => wanted(i.item?.itemContent));
    if (!ins.entries) continue;
    const before = ins.entries;
    let spare = null;
    ins.entries = before.filter(e => {
      const c = e.content;
      if (c?.items && hasPost(c.items)) {
        const items = c.items.filter(i => wanted(i.item?.itemContent));
        if (!hasPost(items)) { spare = e; return false; }
        c.items = items;
        return true;
      }
      // In a conversation, top-level posts are the one the user opened and what it replies to.
      if (op === 'TweetDetail' || wanted(c?.itemContent)) return true;
      spare = e;
      return false;
    });
    if (spare && op !== 'TweetDetail' && !ins.entries.some(e => toPost(e.content?.itemContent) || hasPost(e.content?.items ?? []))) {
      ins.entries = before.filter(e => e === spare || ins.entries.includes(e));
      removed -= spare.content.items ? spare.content.items.filter(i => toPost(i.item?.itemContent)).length : 1;
    }
  }
  return removed;
}
