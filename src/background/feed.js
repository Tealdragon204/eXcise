'use strict';

// Reads posts out of X's timeline data and removes the ones we don't want. Works on parsed JSON only.

const FILTERED_OPS = new Set(['HomeTimeline', 'HomeLatestTimeline', 'SearchTimeline', 'TweetDetail']);
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };

const unwrap = r => r?.tweet ?? r;   // TweetWithVisibilityResults keeps the post one level down

function ownText(t) {
  const text = t?.note_tweet?.note_tweet_results?.result?.text ?? t?.legacy?.full_text ?? '';
  return text.replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ENTITIES[e]);
}

const handleOf = t => t?.core?.user_results?.result?.core?.screen_name ?? t?.core?.user_results?.result?.legacy?.screen_name;

// Videos and GIFs of one post: { gif, handle, id, nth, of, ms, versions: [{ url, bitrate }] }, best version first.
function ownFiles(t) {
  const files = (t?.legacy?.extended_entities?.media ?? []).map(m => ({
    gif: m.type === 'animated_gif', ms: m.video_info?.duration_millis ?? 0,
    versions: (m.video_info?.variants ?? []).filter(v => v.content_type === 'video/mp4' && v.url?.startsWith('https://'))
      .map(v => ({ url: v.url, bitrate: v.bitrate ?? 0 })).sort((a, b) => b.bitrate - a.bitrate),
  })).filter(f => f.versions.length);
  return files.map((f, i) => ({ ...f, handle: handleOf(t), id: t.rest_id, nth: i + 1, of: files.length }));
}

// What the save menu offers for a post.
function saveChoices(post) {
  return post.files.flatMap(f => f.versions.map(({ url, bitrate }) => {
    const size = url.match(/\/(\d+)x(\d+)\//);
    const what = `Save ${f.gif ? 'GIF' : 'video'}${f.of > 1 ? ' ' + f.nth : ''}${f.id === post.id ? '' : ` from @${f.handle}`}`;
    const megabytes = Number((bitrate * f.ms / 8e9).toFixed(1));
    return {
      text: [what, size && !f.gif && `${Math.min(size[1], size[2])}p`, megabytes && `up to ${megabytes} MB`].filter(Boolean).join(', '),
      url,
      filename: `${f.handle}-${f.id}${f.nth > 1 ? '-' + f.nth : ''}`.replace(/[^\w-]/g, '') + '.mp4',
    };
  }));
}

function toPost(itemContent) {
  let t = unwrap(itemContent?.tweet_results?.result);
  t = unwrap(t?.legacy?.retweeted_status_result?.result) ?? t;
  const user = t?.core?.user_results?.result;
  const handle = handleOf(t);
  if (!t?.rest_id || !handle) return null;
  const quoted = unwrap(t.quoted_status_result?.result);
  return {
    id: t.rest_id,
    handle,
    userId: user.rest_id,
    following: user.relationship_perspectives?.following ?? user.legacy?.following,   // undefined: X did not say
    text: [ownText(t), ownText(quoted)].filter(Boolean).join('\n'),
    files: [...ownFiles(t), ...ownFiles(quoted)],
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

// X's "Who to follow" block between posts. Returns whether there was one.
function dropWhoToFollow(json) {
  let dropped = false;
  for (const ins of findInstructions(json)) {
    const left = ins.entries?.filter(e => !e.entryId?.startsWith('who-to-follow'));
    if (left && left.length < ins.entries.length) { ins.entries = left; dropped = true; }
  }
  return dropped;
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
