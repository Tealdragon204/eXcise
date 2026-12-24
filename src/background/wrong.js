'use strict';

// "Something is wrong here": one click on a post saves everything needed to see it again and repair it, as one file in Downloads/eXcise.
// It stays on this computer; whoever wants help sends the file themselves. No logins, no cookies, nobody else's posts, and of the
// whitelist only whether the accounts in the post are on it. tools/report.js shows such a file and plays it back.

const ANSWERS_MAX = 12_000_000;   // letters of X's answers kept in memory, the newest
const answers = [];               // { op, text }

function keepAnswer(op, bytes) {
  answers.push({ op, text: new TextDecoder().decode(bytes) });
  while (answers.length > 1 && answers.reduce((n, a) => n + a.text.length, 0) > ANSWERS_MAX) answers.shift();
}

// What X sent for one post, the newest: { op, item }. X's marks for its own counting stay out.
function fromX(id, all = answers) {
  for (const { op, text } of all.toReversed()) {
    if (!text.includes(id)) continue;
    let json;
    try { json = JSON.parse(text); } catch { continue; }
    for (const ins of findInstructions(json)) for (const e of [...ins.entries ?? [], ...ins.entry ? [ins.entry] : [], ...(ins.moduleItems ?? ins.module_items ?? []).map(i => ({ content: i.item }))])
      for (const c of [e.content, ...(e.content?.items ?? []).map(i => i.item)]) if (c?.itemContent && toPost(c.itemContent)?.id === id) return { op, item: { tweet_results: c.itemContent.tweet_results } };
  }
  return null;
}

// Only the settings this post depends on, and how much there is of the rest.
function settingsFor(settings, post) {
  const people = post ? withQuoted(post).map(p => key(p.handle)) : [], media = post?.media?.map(m => m.id) ?? [];
  return { ...settings, whitelist: settings.whitelist.filter(h => people.includes(key(h))), hiddenMedia: settings.hiddenMedia.filter(m => media.includes(m.id)), whitelisted: settings.whitelist.length, hiddenMediaKept: settings.hiddenMedia.length };
}
