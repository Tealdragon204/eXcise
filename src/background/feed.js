'use strict';

// Reads posts out of X's timeline data and removes the ones we don't want. Works on parsed JSON only.

const FILTERED_OPS = new Set(['HomeTimeline', 'HomeLatestTimeline', 'SearchTimeline', 'TweetDetail', 'HomeLatestTimelineQuery', 'SearchByRawQuery']);   // the last two: X's rebuilt site
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };

const unwrap = r => classic(r?.tweet ?? r);   // TweetWithVisibilityResults keeps the post one level down

// X's rebuilt site (late 2026) sends the same posts with other names. Everything here uses the old ones.
function classic(t) {
  if (!t?.details) return t;
  const { details: d, counts, legacy, media_entities2: media } = t, user = t.core?.user_results?.result;
  return {
    ...t,
    core: { user_results: { result: user && { ...user, is_blue_verified: user.verification?.is_blue_verified } } },
    quoted_status_result: t.quoted_tweet_results,
    legacy: {
      ...legacy, full_text: d.full_text, display_text_range: d.display_text_range, created_at: d.created_at_ms && new Date(d.created_at_ms).toISOString(),
      reply_count: counts?.reply_count, favorite_count: counts?.favorite_count,
      in_reply_to_status_id_str: t.reply_to_results?.rest_id, in_reply_to_screen_name: t.reply_to_user_results?.result?.core?.screen_name,
      entities: { urls: t.url_entities }, ...(media?.length && { extended_entities: { media } }),
      retweeted_status_result: legacy?.retweeted_status_results,
    },
  };
}

const decode = text => text.replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ENTITIES[e]);
const longText = t => t?.note_tweet?.note_tweet_results?.result;
const ownText = t => decode(longText(t)?.text ?? t?.legacy?.full_text ?? '');

const handleOf = t => t?.core?.user_results?.result?.core?.screen_name ?? t?.core?.user_results?.result?.legacy?.screen_name;

const attempt = f => { try { return f(); } catch { return null; } };

// A post's link preview, poll, live video or ad: X keeps their content as a list of named values.
function previewOf(t) {
  const card = t?.card?.legacy, list = card?.binding_values;
  if (!Array.isArray(list)) return null;
  const values = Object.fromEntries(list.map(b => [b.key, b.value]));
  return { name: card.name ?? '', say: k => values[k]?.string_value, image: k => values[k]?.image_value };
}
// Ads keep their photos and videos in there too.
const mediaOf = t => t?.legacy?.extended_entities?.media
  ?? attempt(() => Object.values(JSON.parse(previewOf(t).say('unified_card')).media_entities)) ?? [];

// X gives a video the same ID in every post that shares it from another one ("From @someone"), not when somebody uploads it anew.
const KINDS = { video: 'video', animated_gif: 'GIF', photo: 'photo' };
const mediaIds = t => mediaOf(t).filter(m => m.id_str && Object.hasOwn(KINDS, m.type)).map(m => ({ id: m.id_str, kind: KINDS[m.type] }));

// The name of a video's still, which its player on the page carries too.
const stillName = url => url?.match(/\/([\w-]+)(?:\.\w+)?(?:[?:].*)?$/)?.[1] ?? null;
// Videos and GIFs of one post: { key, media: its place among the post's images, gif, handle, id, nth, of, ms, versions: [{ url, bitrate }] }, best version first.
function ownFiles(t) {
  const files = mediaOf(t).map((m, media) => ({
    key: stillName(m.media_url_https), media, gif: m.type === 'animated_gif', ms: m.video_info?.duration_millis ?? 0,
    versions: (m.video_info?.variants ?? []).filter(v => v.content_type === 'video/mp4' && v.url?.startsWith('https://'))
      .map(v => ({ url: v.url, bitrate: v.bitrate ?? 0 })).sort((a, b) => b.bitrate - a.bitrate),
  })).filter(f => f.versions.length);
  return files.map((f, i) => ({ ...f, handle: handleOf(t), id: t.rest_id, nth: i + 1, of: files.length }));
}

// A video by itself, as X has it. The smaller versions are only for when the server refuses the best one.
const fileName = f => `${f.handle}-${f.id}${f.nth > 1 ? '-' + f.nth : ''}`.replace(/[^\w-]/g, '');
const videoAlone = f => ({ text: f.gif ? 'GIF' : 'Video', urls: f.versions.map(v => v.url), filename: `${fileName(f)}.mp4` });

const PREVIEW_IMAGES = ['photo_image_full_size_large', 'summary_photo_image_large', 'player_image_large', 'broadcast_thumbnail_large', 'image_large', 'thumbnail_image_large'];
// What X shows below the text, other than photos and videos: { title, text, site, image, video }, or null.
function attachedTo(t) {
  const article = t.article?.article_results?.result, cover = (article?.cover_media ?? article?.cover_media_results?.result)?.media_info;
  if (article?.title) return {
    title: article.title, text: article.preview_text ?? '', site: 'Article on X', video: false,
    image: cover?.original_img_url ? { url: cover.original_img_url + '?name=medium', width: cover.original_img_width, height: cover.original_img_height } : null,
  };
  const p = previewOf(t);
  if (!p) return null;
  const image = PREVIEW_IMAGES.map(p.image).find(i => i?.url), shown = image ? { url: image.url, width: image.width, height: image.height } : null;
  if (/^poll\d/.test(p.name)) {
    const choices = [1, 2, 3, 4].map(n => [p.say(`choice${n}_label`), Number(p.say(`choice${n}_count`) ?? 0)]).filter(([label]) => label);
    const all = choices.reduce((sum, [, n]) => sum + n, 0);
    return { title: '', text: choices.map(([label, n]) => all ? `${label}: ${Math.round(n / all * 100)}%` : label).join('\n'), site: 'Poll', video: false, image: shown };
  }
  const live = p.name.endsWith('broadcast'), title = p.say('title') ?? p.say('broadcast_title');
  if (!title) return null;
  return { title, text: p.say('description') ?? '', site: live ? 'Live video on X' : p.say('vanity_url') ?? p.say('domain') ?? '', video: live || p.name === 'player', image: shown };
}

// The text as X shows it: readable links, and no links to things that are shown anyway.
function shownText(t, quoted, attached) {
  const long = longText(t), full = t.legacy?.full_text ?? '', entities = t.legacy?.entities ?? {};
  let text = long?.text ?? [...full].slice(...t.legacy?.display_text_range ?? []).join('');
  const isShown = u => attached && (u.url === previewOf(t)?.say('card_url') || /\/article\/\d/.test(u.expanded_url));
  for (const u of (long?.entity_set ?? entities).urls ?? []) if (isShown(u) && text.trimEnd().endsWith(u.url)) text = text.trimEnd().slice(0, -u.url.length);
  for (const u of (long?.entity_set ?? entities).urls ?? [])
    text = text.replaceAll(u.url, () => quoted && u.expanded_url?.match(/\/status\/(\d+)/)?.[1] === quoted.rest_id ? '' : u.display_url ?? u.url);
  for (const m of entities.media ?? []) text = text.replaceAll(m.url, '');
  return decode(text).trim();
}

// What a picture of the post needs.
function toCard(t, isQuoted = false) {
  const user = t?.core?.user_results?.result, quoted = unwrap(t?.quoted_status_result?.result);
  if (!t?.rest_id || !handleOf(t)) return null;
  const attached = attempt(() => attachedTo(t));
  return {
    id: t.rest_id,
    handle: handleOf(t),
    name: user.core?.name ?? user.legacy?.name ?? handleOf(t),
    verified: !!user.is_blue_verified,
    avatar: user.avatar?.image_url?.replace('_normal.', '_200x200.') ?? null,
    time: Date.parse(t.legacy?.created_at) || null,
    text: shownText(t, quoted, attached), whole: !!longText(t),
    images: mediaOf(t).filter(m => m.media_url_https).map(m => ({
      url: m.media_url_https + (m.type === 'photo' ? '?name=large' : ''), width: m.original_info?.width ?? 16, height: m.original_info?.height ?? 9, video: m.type !== 'photo',
      ...(m.video_info?.duration_millis && { ms: m.video_info.duration_millis }),
    })),
    replyTo: t.legacy?.in_reply_to_status_id_str ?? null, replyingTo: t.legacy?.in_reply_to_screen_name ?? null,
    attached,
    quote: isQuoted ? null : toCard(quoted, true),
  };
}

function toPost(itemContent) {
  let t = unwrap(itemContent?.tweet_results?.result);
  t = unwrap(t?.legacy?.retweeted_status_result?.result) ?? t;
  const user = t?.core?.user_results?.result;
  const handle = handleOf(t);
  if (!t?.rest_id || !handle) return null;
  const quoted = unwrap(t.quoted_status_result?.result);
  const { quoted: _, ...inner } = quoted ? toPost({ tweet_results: { result: quoted } }) ?? {} : {};   // X sends one level; more would not be shown
  return {
    id: t.rest_id,
    handle,
    userId: user.rest_id,
    following: user.relationship_perspectives?.following ?? user.legacy?.following,   // undefined: X did not say
    sensitive: !!t.legacy?.possibly_sensitive,
    location: user.location?.location ?? user.legacy?.location ?? '',   // whatever they wrote there
    replies: t.legacy?.reply_count ?? 0, likes: t.legacy?.favorite_count ?? 0,
    text: [ownText(t), ownText(quoted)].filter(Boolean).join('\n'),
    files: [...ownFiles(t), ...ownFiles(quoted)],
    media: [...mediaIds(t), ...mediaIds(quoted)],
    card: attempt(() => toCard(t)),   // only for saving: an odd post must not stop the filter
    ...(inner.id && { quoted: inner }),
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
    (ins.moduleItems ?? ins.module_items)?.forEach(i => take(i.item?.itemContent));
  }
  return posts;
}

// X's own address for the next or newest page of a feed, and what else a page of the home feed is made of.
const HOME_OPS = new Set(['HomeTimeline', 'HomeLatestTimeline', 'HomeLatestTimelineQuery']);
const cursorIn = e => /TimelineCursor$/.test(e.content?.entryType ?? e.content?.__typename) ? { type: e.content.cursorType ?? e.content.cursor_type, value: e.content.value } : null;
// { entries, cursors }: without the cursors, and only them. put(entries) changes the page to those, followed by its cursors.
function homePage(json) {
  const all = findInstructions(json);
  if (!Array.isArray(all) || !all.length) return null;
  const add = all.find(i => i.entries), old = add?.entries ?? [], cursors = old.filter(cursorIn);
  const replaced = all.map(i => i.entry).filter(e => e && cursorIn(e));   // how X gives cursors in search; not seen in the home feed
  return {
    entries: old.filter(e => !cursors.includes(e)), cursors: [...cursors, ...replaced].map(cursorIn),
    put(entries) { if (add) add.entries = [...entries, ...cursors]; else if (entries.length) all.push({ type: 'TimelineAddEntries', __typename: 'TimelineAddEntries', entries }); },
  };
}
const postsOf = entry => [entry.content?.itemContent, ...(entry.content?.items ?? []).map(i => i.item?.itemContent)].filter(toPost).length;

// X's "Who to follow" block between posts. Returns whether there was one.
function dropWhoToFollow(json) {
  let dropped = false;
  for (const ins of findInstructions(json)) {
    const left = ins.entries?.filter(e => !(e.entryId ?? e.entry_id)?.startsWith('who-to-follow'));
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

  let spareModule = null;
  for (const ins of findInstructions(json)) {
    for (const k of ['moduleItems', 'module_items']) if (ins[k]) ins[k] = ins[k].filter(i => { if (wanted(i.item?.itemContent)) return true; spareModule = [ins, k, i]; return false; });
    if (ins.entries) {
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
  }
  // A page whose posts all arrived as module items needs its one spare too, or X takes it for the end of the feed.
  if (spareModule && op !== 'TweetDetail' && !findInstructions(json).some(ins => ins.entries?.some(e => toPost(e.content?.itemContent) || hasPost(e.content?.items ?? []))
    || ['moduleItems', 'module_items'].some(k => ins[k]?.some(i => toPost(i.item?.itemContent))))) {
    const [ins, k, item] = spareModule;
    ins[k].push(item);
    removed--;
  }
  return removed;
}
