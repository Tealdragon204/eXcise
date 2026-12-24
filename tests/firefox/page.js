'use strict';
// The pages of the pretend X, close to the real ones, so that pictures of them tell something.
// NEW: structure and class names as on X's public pages, logged out, on 2026-12-23. With X's own stylesheet (see tools/browser.js) it looks
//   like the real thing, without it only the structure is right. Seen live: posts, photos, videos, the opened post, the list, tabs, sidebar cards.
//   NOT seen by us, because they need a login: the home feed's tabs, the menu on the left, the post box, trends. Built after X's scripts.
// OLD: the marks (data-testid) are X's; the looks are ours and only roughly right.
// Everything a post shows comes from the data the page gets, as on X, so a mistake in what eXcise passes on shows up.

const ICONS = {   // plain shapes of our own
  reply: 'M4 5h16v11h-8l-4 4v-4H4z', retweet: 'M7 7h9v7l3-3M17 17H8v-7l-3 3', like: 'M12 20l-8-8a5 5 0 0 1 8-6 5 5 0 0 1 8 6z', generic: 'M5 20V12M10 20V5M15 20v-9M20 20V8', bookmark: 'M6 4h12v16l-6-5-6 5z',
  share: 'M12 15V4M8 8l4-4 4 4M5 14v6h14v-6', more: 'M5 12h.1M12 12h.1M19 12h.1', check: 'M12 3l3 2 4 1 0 4 2 3-3 3-1 4-4-1-3 2-3-2-4 0-1-4-2-3 2-3 0-4 4-1zM8 12l3 3 5-6', home: 'M4 11l8-7 8 7v9H4z', find: 'M10 4a6 6 0 1 0 .1 0M15 15l6 6', bell: 'M6 17V10a6 6 0 0 1 12 0v7zM10 20h4', person: 'M12 4a4 4 0 1 0 .1 0M4 21a8 8 0 0 1 16 0z', pin: 'M8 4h8v6l2 4H6l2-4zM12 14v7',
};

// Runs in the page. draw(post, n) makes X's row for a post out of X's data for it.
function drawing(NEW, ICONS) {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const icon = (name, size = '') => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="${name === 'more' ? 4 : 1.8}" stroke-linecap="round" ${size}><path d="${ICONS[name]}"/></svg>`;
  const short = n => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? (n / 1e3).toFixed(1) + 'K' : String(n);
  const read = t => {
    t = t.tweet ?? t;
    const user = t.core?.user_results?.result ?? {}, d = t.details ?? t.legacy ?? {}, c = t.counts ?? t.legacy ?? {};
    const card = t.card?.legacy, values = Object.fromEntries((Array.isArray(card?.binding_values) ? card.binding_values : []).map(b => [b.key, b.value.string_value ?? b.value.image_value?.url]));
    return {
      id: t.rest_id, handle: user.core?.screen_name, name: user.core?.name ?? user.core?.screen_name ?? 'Name', verified: !!(user.verification?.is_blue_verified ?? user.is_blue_verified), avatar: user.avatar?.image_url,
      text: t.note_tweet?.note_tweet_results?.result?.text ?? d.full_text ?? 'Text', long: !!t.note_tweet, time: d.pretend_time ?? '2h', replies: c.reply_count ?? 0, likes: c.favorite_count ?? 0, reposts: c.retweet_count ?? 0,
      media: t.media_entities2 ?? t.legacy?.extended_entities?.media ?? [], quote: (t.quoted_status_result ?? t.quoted_tweet_results)?.result,
      card: card?.name, values, article: t.article?.article_results?.result,
    };
  };
  const link = 'rounded-xs disabled:cursor-not-allowed disabled:opacity-70 x-link', words = 'max-w-full text-[length:inherit] font-[weight:inherit] text-[color:inherit]';
  const parts = text => esc(text).split(/((?:^|\s)[@#]\w+|\bhttps?:\/\/\S+)/).map(p => /^\s?[@#h]/.test(p) && /[@#]|http/.test(p) ? `<a class="${link} hover:underline max-w-full text-brand tag" href="/x">${p}</a>` : p).join('');

  // ── The rebuilt site ──
  const person = (p, at, size, by) => `<span class="max-w-full min-w-0 flex shrink-0 items-center gap-1">${by ? `<a class="${link} hover:underline max-w-full min-w-0" href="/${p.handle}">` : ''}<div class="max-w-full text-body font-semibold text-primary block truncate min-w-0" dir="auto">${esc(p.name)}</div>${by ? '</a>' : ''}${p.verified ? `<div class="max-w-full text-body font-normal text-primary flex shrink-0 items-center gap-1"><span aria-label="Verified account" class="flex cursor-pointer items-center" role="button" aria-haspopup="dialog" style="color:rgb(29,155,240)">${icon('check', 'width="18" height="18"')}</span></div>` : ''}</span>
    <span class="flex max-w-full min-w-0 items-center gap-2">${by ? `<a class="${link} max-w-full min-w-0" tabindex="-1" href="/${p.handle}">` : ''}<span class="max-w-full text-body font-normal text-secondary line-clamp-1 wrap-break-word w-fit" dir="ltr">@${esc(p.handle)}</span>${by ? '</a>' : ''}</span>`;
  const face = (p, size) => `<div class="x-avatar rounded-full ${size}"><img draggable="false" alt="@${esc(p.handle)}" class="size-full object-cover" ${p.avatar ? `src="${esc(p.avatar)}"` : ''}></div>`;
  const frame = (inside, ratio, more = '') => `<div class="relative overflow-hidden after:pointer-events-none after:absolute after:inset-0 after:z-10 after:rounded-[inherit] after:border after:border-normal rounded-md ${more}" style="aspect-ratio: ${ratio} / 1;">${inside}</div>`;
  const one = (m, at, i) => m.type === 'photo'
    ? `<div class="relative h-full w-full"><div inert class="h-full w-full"><div data-slot="xds-context-menu-trigger" class="h-full w-full"><img alt="Image" class="h-full w-full object-cover" src="${esc(m.media_url_https)}"></div></div><a class="absolute inset-0 z-10" href="${at}/photo/${i + 1}"><span class="sr-only">View media</span></a></div>`
    : `<div aria-label="Video" class="h-full w-full" role="group"><div class="relative isolate z-0 flex h-full w-full overflow-hidden bg-black"><video class="h-full w-full" poster="${esc(m.media_url_https)}" ${m.type === 'animated_gif' ? 'loop' : ''}></video><div class="absolute inset-0 flex w-full" data-slot="xds-context-menu-trigger"></div><div class="pointer-events-none absolute z-1 flex bottom-3 start-3"><div class="inline-flex h-5 items-center rounded-sm px-2 bg-black-80 text-on-color text-subtext2">${m.type === 'animated_gif' ? 'GIF' : '01:42'}</div></div></div></div>`;
  const ratioOf = m => Math.max(.75, Math.min(5, (m.original_info?.width ?? 16) / (m.original_info?.height ?? 9)));
  const media = (list, at) => !list.length ? '' : list.length === 1 ? frame(one(list[0], at, 0), ratioOf(list[0]))
    : frame(`<div class="grid h-full w-full" style="gap:2px; grid-template-columns:1fr 1fr; grid-template-rows:${list.length > 2 ? '1fr 1fr' : '1fr'}">${list.map((m, i) => `<div style="min-height:0; ${list.length === 3 && !i ? 'grid-row:span 2' : ''}">${one(m, at, i)}</div>`).join('')}</div>`, 16 / 9);
  const box = 'border-normal rounded-md border overflow-hidden';
  const cards = (p, at) => {
    if (p.article) return `<a class="${box} block" href="${at}"><img class="w-full" style="aspect-ratio:5/2; object-fit:cover" src="${esc(p.article.cover_media?.media_info?.original_img_url)}"><div class="p-3"><div class="text-body font-bold text-primary">${esc(p.article.title)}</div><div class="text-subtext1 text-secondary line-clamp-2">${esc(p.article.preview_text)}</div></div></a>`;
    if (/^poll/.test(p.card ?? '')) { const all = [1, 2, 3, 4].filter(n => p.values[`choice${n}_label`]); return `<div class="flex flex-col gap-1">${all.map(n => `<div class="border-normal rounded-full border px-4 py-1 text-center text-body font-bold text-brand">${esc(p.values[`choice${n}_label`])}</div>`).join('')}<div class="text-subtext1 text-secondary">812 votes · 3 hours left</div></div>`; }
    if (p.card) return `<a class="${box} block" href="/x"><img class="w-full" style="aspect-ratio:1.91; object-fit:cover" src="${esc(p.values.photo_image_full_size_large)}"><div class="p-3"><div class="text-subtext1 text-secondary">${esc(p.values.vanity_url)}</div><div class="text-body text-primary">${esc(p.values.title)}</div></div></a>`;
    return '';
  };
  const quoteNew = t => {
    const q = read(t), at = `/${q.handle}/status/${q.id}`;
    return `<div data-slot="embedded-tweet-frame" class="embedded-tweet ${box} cursor-pointer" role="link" tabindex="0" data-href="${at}"><article class="flex flex-col gap-1" style="padding:12px"><div><div style="display:flex; gap:4px; align-items:center; min-width:0">${face(q, 'size-5')}<div class="by" style="display:flex; gap:4px; min-width:0"><div style="display:flex; gap:4px; min-width:0">${person(q, at, '', false)}</div><span class="text-body text-secondary shrink-0 whitespace-nowrap" data-base-ui-tooltip-trigger="">${esc(q.time)}</span></div></div></div><div class="text max-w-full text-body font-normal text-primary whitespace-pre-wrap wrap-anywhere" dir="auto">${parts(q.text)}</div>${media(q.media, at)}${cards(q, at)}</article></div>`;
  };
  const COUNTS = [['reply', 'replies'], ['retweet', 'reposts'], ['like', 'likes'], ['generic', 'views']];
  const bar = (p, n, opened) => `<div class="@container ${opened ? 'mt-3' : ''}"><div class="-mx-2 flex h-5 min-h-5 w-[calc(100%+16px)] items-center justify-between overflow-visible @max-[290px]:[&>:not(:last-child)]:flex-auto" id="_r_${n}_-counts" role="group">
    ${COUNTS.map(([a, k]) => `<div class="min-w-0 flex-1" data-engagement-action="${a}"><button aria-label="${p[k] ?? 0} ${k}" class="group x-engagement-button transition-colors hover:text-brand text-secondary" type="button"><span class="x-engagement-pill h-9 px-2.5 [&>:first-child]:size-[18.75px] before:bg-brand/10">${icon(a)}<span class="inline-flex overflow-hidden"><span class="inline-flex tabular-nums text-subtext2 ps-1"><span class="x-animated-count-visual" dir="ltr">${short(p[k] ?? 12_345)}</span></span></span></span></button></div>`).join('')}
    <div class="flex shrink-0 items-center"><div class="@max-[290px]:hidden"><span class="contents" data-engagement-action="bookmark"><button aria-label="Bookmark" class="group x-engagement-button transition-colors hover:text-brand text-secondary" type="button"><span class="x-engagement-pill h-9 [&>:first-child]:size-[18.75px] before:bg-brand/10 w-9 justify-center px-0">${icon('bookmark')}</span></button></span></div><button data-engagement-action="share" aria-haspopup="menu" aria-label="Share" class="group x-engagement-button transition-colors hover:text-brand text-secondary" type="button"><span class="x-engagement-pill h-9 [&>:first-child]:size-[18.75px] before:bg-brand/10 w-9 justify-center px-0">${icon('share')}</span></button></div></div></div>`;
  const moreButton = `<button data-slot="xds-menu-trigger" aria-haspopup="menu" aria-label="More" type="button" class="group x-button transition-colors h-8 text-subtext1 [&_svg:not([class*='size-'])]:size-4 w-8 min-w-8 px-0 text-tertiary hover:text-primary -my-2 shrink-0" style="border-radius: 9999px;"><span class="x-button-slot">${icon('more', 'width="16" height="16"')}</span></button>`;
  const around = 'relative isolate outline-focus transition-colors before:pointer-events-none before:absolute before:inset-0 before:-z-1 focus-visible:outline-2 focus-visible:-outline-offset-2 px-horizontal py-vertical border-b border-divider before:opacity-0';
  const social = (word, name) => `<div class="max-w-full text-subtext2 font-bold text-secondary flex items-center gap-2" id="_social"><span class="flex w-10 shrink-0 justify-end">${icon(name, 'width="16" height="16"')}</span><span>${esc(word)}</span></div>`;

  function drawNew(t, n, how) {
    const p = read(t), at = `/${p.handle}/status/${p.id}`, cell = document.createElement('li');
    const what = `${media(p.media, at)}${cards(p, at)}${p.quote ? quoteNew(p.quote) : ''}`, attached = what ? `<div class="flex flex-col gap-3 empty:hidden" id="_r_${n}_-attachments">${what}</div>` : '';
    const text = `<div class="text max-w-full text-${how.opened ? 'lead' : 'body'} font-normal text-primary whitespace-pre-wrap letterforms-chirp wrap-anywhere" dir="auto"><span id="_r_${n}_-text"><span class="${words}">${parts(p.text.length > 280 && !how.opened ? p.text.slice(0, 275) + '…' : p.text)}</span></span>${p.text.length > 280 && !how.opened ? `<button class="${link} text-brand" type="button" style="display:block">Show more</button>` : ''}</div>`;
    cell.dataset.index = n;
    cell.innerHTML = how.opened
      ? `<div class="contents"><div class="${around}"><article class="flex flex-col gap-1"><div class="@container/post flex flex-col gap-2"><div class="flex flex-col gap-3"><div class="flex gap-2"><div class="relative flex w-10 shrink-0 flex-col items-center self-stretch"><div data-post-avatar="true"><div class="size-10"></div></div></div><div class="flex min-w-0 flex-1 flex-col"><div class="flex items-start justify-between gap-2"><div class="-ms-12 flex min-w-0 items-start gap-2"><div class="relative z-10 shrink-0"><a tabindex="-1" href="/${p.handle}">${face(p, 'size-10')}</a></div><div class="flex flex-col items-start min-w-0">${person(p, at, '', true)}</div></div><div class="-me-0.5 flex shrink-0 items-center gap-1 whitespace-nowrap">${moreButton}</div></div></div></div></div>${text}${attached}<div class="text-secondary flex shrink items-center"><span class="inline-flex w-fit"><a class="${link} hover:underline text-body text-secondary" href="${at}">7:36 PM · Nov 26, 2026</a></span></div></div>${bar(p, n, true)}</article></div></div>`
      : `<div role="article" tabindex="0" class="${around} group/entry cursor-pointer" data-href="${at}"><a aria-hidden="true" class="absolute inset-0 pointer-events-none" href="${at}" tabindex="-1"></a><article class="flex flex-col gap-1" role="none">${how.repostedBy ? social(`${how.repostedBy} reposted`, 'retweet') : ''}<div class="flex gap-2"><div class="relative flex w-10 shrink-0 flex-col items-center self-stretch"><div data-post-avatar="true"><div class="size-10"></div></div></div><div class="flex min-w-0 flex-1 flex-col gap-3"><div class="flex flex-col gap-0.5"><div class="@container/post flex items-start justify-between gap-2"><div class="x-middot-group max-w-full text-body font-normal text-secondary min-w-0"><div class="-ms-12 -mb-5 flex min-w-0 items-start gap-2"><div class="relative z-10 shrink-0"><a tabindex="-1" href="/${p.handle}">${face(p, 'size-10')}</a></div><div class="flex items-center gap-1 min-w-0" id="_r_${n}_-author">${person(p, at, '', true)}</div></div><span class="inline-flex w-fit shrink-0 whitespace-nowrap"><a class="${link} hover:underline max-w-full text-body text-secondary inline-flex w-fit" id="_r_${n}_-time" data-base-ui-tooltip-trigger="" href="${at}">${esc(p.time)}</a></span></div><div class="-me-[5px] flex shrink-0 items-center gap-1 whitespace-nowrap">${moreButton}</div></div>${text}</div>${attached}${bar(p, n, false)}</div></div></article></div>`;
    return cell;
  }

  // ── The old site ──
  const oldName = (p, by) => `<div data-testid="User-Name" class="o-name"><span class="o-who">${by ? `<a href="/${p.handle}">` : ''}<b dir="auto">${esc(p.name)}</b>${by ? '</a>' : ''}${p.verified ? icon('check', 'width="18" height="18" style="color:rgb(29,155,240)"') : ''}</span><span class="o-at" dir="ltr">@${esc(p.handle)}</span></div>`;
  const oldMedia = (list, at) => !list.length ? '' : `<div class="o-media" style="aspect-ratio:${list.length === 1 ? ratioOf(list[0]) : 16 / 9}; grid-template-columns:${list.length > 1 ? '1fr 1fr' : '1fr'}">${list.map((m, i) => m.type === 'photo' ? `<a href="${at}/photo/${i + 1}" style="position:relative"><div data-testid="tweetPhoto" style="position:absolute; inset:0"><div style="position:absolute; inset:0; background:center/cover url('${esc(m.media_url_https)}')"></div><img alt="Image" src="${esc(m.media_url_https)}" style="position:absolute; inset:0; width:100%; height:100%; z-index:-1; opacity:0"></div></a>` : `<div data-testid="videoPlayer" style="position:relative; background:#000"><video poster="${esc(m.media_url_https)}" style="width:100%; height:100%; object-fit:cover"></video></div>`).join('')}</div>`;
  const oldCards = (p, at) => p.article ? `<div class="o-box"><img src="${esc(p.article.cover_media?.media_info?.original_img_url)}"><p><b>${esc(p.article.title)}</b><br>${esc(p.article.preview_text)}</p></div>`
    : /^poll/.test(p.card ?? '') ? `<div data-testid="cardPoll">${[1, 2, 3, 4].filter(n => p.values[`choice${n}_label`]).map(n => `<div class="o-choice">${esc(p.values[`choice${n}_label`])}</div>`).join('')}</div>`
    : p.card ? `<div class="o-box" data-testid="card.wrapper"><img src="${esc(p.values.photo_image_full_size_large)}"><p>${esc(p.values.vanity_url)}<br>${esc(p.values.title)}</p></div>` : '';
  function drawOld(t, n, how) {
    const p = read(t), at = `/${p.handle}/status/${p.id}`, q = p.quote && read(p.quote), cell = document.createElement('div'), text = (p, c = '') => `<div data-testid="tweetText" class="text ${c}" dir="auto">${parts(p.text.length > 280 && !how.opened ? p.text.slice(0, 275) + '…' : p.text)}</div>`;
    const img = (p, size) => `<img class="o-face" style="width:${size}px; height:${size}px" alt="" ${p.avatar ? `src="${esc(p.avatar)}"` : ''}>`, time = `<a class="o-time" href="${at}"><time>${how.opened ? '7:36 PM · Nov 26, 2026' : esc(p.time)}</time></a>`;
    cell.dataset.testid = 'cellInnerDiv';
    const inside = `${text(p, how.opened ? 'o-big' : '')}${oldMedia(p.media, at)}${oldCards(p, at)}${q ? `<div role="link" tabindex="0" class="o-quote"><div class="by">${img(q, 20)}<div style="min-width:0">${oldName(q)}</div></div>${text(q)}${oldMedia(q.media, '/x')}</div>` : ''}${how.opened ? time : ''}
      <div role="group" class="o-bar">${['reply', 'retweet', 'like'].map((a, i) => `<button data-testid="${a}">${icon(a, 'width="19" height="19"')}<span data-testid="app-text-transition-container">${short(p[['replies', 'reposts', 'likes'][i]])}</span></button>`).join('')}<a class="o-views" href="${at}/analytics">${icon('generic', 'width="19" height="19"')}<span data-testid="app-text-transition-container">12.3K</span></a><button data-testid="bookmark">${icon('bookmark', 'width="19" height="19"')}</button><button aria-haspopup="menu" aria-label="Share post">${icon('share', 'width="19" height="19"')}</button></div>`;
    const caret = `<button aria-haspopup="menu" data-testid="caret" aria-label="More">${icon('more', 'width="18" height="18"')}</button>`;
    cell.innerHTML = `<article data-testid="tweet" tabindex="0" class="o-post">${how.repostedBy ? `<div class="o-social" data-testid="socialContext">${esc(how.repostedBy)} reposted</div>` : ''}<div class="o-row">${img(p, 40)}<div class="o-main"><div class="o-head">${oldName(p, true)}${how.opened ? '' : `<span class="o-time">·</span>${time}`}<span style="flex:1"></span>${caret}</div>${how.opened ? '' : inside}</div></div>${how.opened ? inside : ''}</article>`;
    return cell;
  }
  return NEW ? drawNew : drawOld;
}

const OLD_CSS = `
  * { box-sizing: border-box; } body { margin: 0; font: 15px/20px system-ui, sans-serif; background: rgb(255, 255, 255); color: rgb(15,20,25); } html[data-theme=dark] body { background: rgb(0, 0, 0); color: rgb(231,233,234); color-scheme: dark; }
  a { color: inherit; text-decoration: none; } button { all: unset; cursor: pointer; } body { --line: rgb(239,243,244); --grey: rgb(83,100,113); } html[data-theme=dark] body { --line: rgb(47,51,54); --grey: rgb(113,118,123); } .tag { color: rgb(29,155,240); }
  .o-page { display: flex; justify-content: center; } .o-nav { width: 68px; padding: 12px; display: flex; flex-direction: column; gap: 24px; align-items: center; } .o-nav svg { width: 26px; } [data-testid=primaryColumn] { width: 600px; min-width: 0; border: 0 solid var(--line); border-width: 0 1px; min-height: 100vh; } [data-testid=sidebarColumn] { width: 350px; margin-left: 30px; }
  .o-tabs { display: flex; border-bottom: 1px solid var(--line); } .o-tabs > div { flex: 1; text-align: center; padding: 16px; color: var(--grey); font-weight: 500; } .o-tabs [aria-selected=true] { color: inherit; font-weight: 700; }
  .o-post { padding: 12px 16px; border-bottom: 1px solid var(--line); } .o-row { display: flex; gap: 8px; } .o-main { flex: 1; min-width: 0; display: flex; flex-direction: column; } .o-face { border-radius: 99px; flex: none; background: var(--line); object-fit: cover; }
  .o-head, .by { display: flex; gap: 4px; align-items: center; min-width: 0; } .o-name { display: flex; gap: 4px; min-width: 0; } .o-who { display: flex; gap: 2px; min-width: 0; flex-shrink: 1; } .o-who > a, .o-who > b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .o-who svg { flex: none; } .o-at, .o-time, .o-social { color: var(--grey); white-space: nowrap; } .o-at { overflow: hidden; text-overflow: ellipsis; } .o-social { font-size: 13px; font-weight: 700; padding: 0 0 2px 24px; } .o-head [data-testid=caret] { color: var(--grey); }
  .text { white-space: pre-wrap; overflow-wrap: anywhere; } .o-big { font-size: 17px; line-height: 24px; margin-top: 12px; } .o-media { margin-top: 12px; border-radius: 16px; overflow: hidden; border: 1px solid var(--line); display: grid; gap: 2px; } .o-quote, .o-box { margin-top: 12px; border: 1px solid var(--line); border-radius: 16px; overflow: hidden; } .o-quote { padding: 12px; } .o-box img { width: 100%; aspect-ratio: 1.91; object-fit: cover; } .o-box p { margin: 12px; } .o-choice { margin-top: 6px; border: 1px solid rgb(29,155,240); border-radius: 99px; padding: 6px; text-align: center; color: rgb(29,155,240); font-weight: 700; }
  .o-bar { display: flex; justify-content: space-between; align-items: center; margin-top: 12px; color: var(--grey); font-size: 13px; } .o-bar > * { display: flex; align-items: center; gap: 4px; } .o-bar span { padding: 0 4px; }
  .o-spin { animation: o-spin .75s linear infinite; } @keyframes o-spin { to { transform: rotate(360deg); } }
  .o-card { border: 1px solid var(--line); border-radius: 16px; margin-top: 12px; padding: 12px 16px; } .o-card h2 { font-size: 20px; margin: 0 0 12px; } @media (max-width: 1100px) { [data-testid=sidebarColumn] { display: none; } } @media (max-width: 500px) { .o-nav { display: none; } }`;

// Runs in the page. The home feed as X's own code does it, after its scripts and the signed-in old site (December 24, 2026): pages join by their ids and
// are sorted by X's number, the next page is asked for long before the reader is there, its loading sign stands at the end meanwhile, a page without
// posts ends the feed, and new posts wait behind "Show N posts". The old site gives up after nine seconds (impatience, in ms) and shows an error.
// Only posts near the screen exist, each at a fixed place. uneven: X takes a post for 250 pixels until it has drawn it, then moves everything below and
// scrolls along.
function xList(NEW, address, row) {
  const LOADING = NEW
    ? `<div aria-label="Loading" class="flex min-h-12 w-full cursor-default items-center justify-center bg-transparent font-chirp" role="status" style="display:flex; min-height:48px; align-items:center; justify-content:center"><svg aria-hidden="true" class="animate-spin [animation-duration:0.75s] size-[18px] text-primary" fill="none" viewBox="0 0 24 24" width="18" height="18"><circle class="opacity-20" opacity=".2" cx="12" cy="12" r="10.75" stroke="currentColor" stroke-width="2.5"></circle><circle cx="12" cy="12" pathLength="100" r="10.75" stroke="currentColor" stroke-dasharray="25 75" stroke-linecap="round" stroke-width="2.5"></circle></svg></div>`
    : `<div style="height:200px; display:flex; align-items:center; justify-content:center"><div role="progressbar" aria-valuemin="0" aria-valuemax="1"><div class="o-spin" style="width:26px; height:26px"><svg height="100%" viewBox="0 0 32 32" width="100%"><circle cx="16" cy="16" fill="none" r="14" stroke-width="4" style="stroke:rgb(29,155,240); opacity:.2"></circle><circle cx="16" cy="16" fill="none" r="14" stroke-width="4" style="stroke:rgb(29,155,240); stroke-dasharray:80px; stroke-dashoffset:60px"></circle></svg></div></div></div>`;
  const find = json => { for (const v of Object.values(json)) if (v && typeof v === 'object') { const f = Array.isArray(v.instructions) ? v.instructions : find(v); if (f) return f; } };
  const ask = (cursor, impatience) => new Promise((done, failed) => {
    const q = new XMLHttpRequest(), variables = { count: 20, cursor, requestContext: cursor ? undefined : 'launch' };
    q.open(NEW ? 'GET' : 'POST', NEW ? `${address}?variables=${encodeURIComponent(JSON.stringify(variables))}` : address);
    if (!NEW) { q.timeout = impatience; q.setRequestHeader('content-type', 'application/json'); }
    q.ontimeout = q.onerror = () => failed(new Error('X did not answer'));
    q.onload = () => { try { done(find(JSON.parse(q.responseText)).flatMap(i => i.entries ?? [])); } catch (e) { failed(e); } };
    q.send(NEW ? undefined : JSON.stringify({ variables, queryId: 'AAA' }));
  });
  return async ({ uneven = false, impatience = 9000 } = {}) => {
    const all = [], high = new Map(), drawn = new Map(), list = document.createElement(NEW ? 'ul' : 'div'), foot = document.createElement('div');
    const guess = uneven ? 250 : 300, tall = id => uneven ? 300 + Number(id.replace(/\D/g, '').slice(-6)) * 137 % 400 : 300;
    const cursors = {}, held = [], x = window.xSays = { count: 0, fetches: 0, state: 'loading', pill: null, asked: [] };
    let fetching = false;
    list.style.cssText = 'position:relative; margin:0; padding:0; list-style:none';
    foot.style.cssText = 'position:relative; z-index:5';
    feed.replaceChildren(list, foot);
    const own = e => /-(\d+)$/.exec(e.entryId ?? e.entry_id)[1], sort = e => BigInt(e.sortIndex ?? e.sort_index), cursor = e => e.content.cursorType ?? e.content.cursor_type;
    const join = entries => {
      for (const e of entries) { const i = all.findIndex(a => own(a) === own(e)); if (i >= 0) all[i] = e; else all.push(e); }
      all.sort((a, b) => sort(b) > sort(a) ? 1 : -1); x.count = all.length;
    };
    const say = state => { x.state = state; foot.innerHTML = state === 'loading' ? LOADING : state === 'error' ? '<div style="padding:32px; text-align:center">Something went wrong. Try reloading.<br><button id="retry">Retry</button></div>' : ''; foot.querySelector('#retry')?.addEventListener('click', more); };
    async function more() {
      if (fetching || (x.state === 'end')) return;
      fetching = true; x.fetches++; say('loading');
      try {
        x.asked.push([cursors.Bottom ? 'more' : 'first', Date.now()]);
        const page = await ask(cursors.Bottom, impatience), posts = page.filter(e => !cursor(e));
        x.asked.push(['got ' + posts.length, Date.now()]);
        for (const e of page) if (cursor(e) && (cursor(e) !== 'Top' || !cursors.Top)) cursors[cursor(e)] = e.content.value;
        join(posts); place();   // first the posts, then the sign goes: the page must not get shorter in between
        fetching = false; say(posts.length ? '' : 'end');
      } catch (e) { fetching = false; say('error'); }
      place();
    }
    // What X does by itself every now and then: asks for newer posts and keeps them behind a button on top.
    window.poll = async () => {
      const page = await ask(cursors.Top, impatience);
      for (const e of page) if (cursor(e) === 'Top') cursors.Top = e.content.value;
      held.unshift(...page.filter(e => !cursor(e)));
      x.pill = held.length;
      if (!held.length) return 0;
      let b = document.querySelector('#pill');
      if (!b) { b = document.createElement('button'); b.id = 'pill'; b.style.cssText = 'position:sticky; top:60px; z-index:30; display:block; margin:auto; padding:8px 16px; border-radius:99px; background:rgb(29,155,240); color:#fff'; feed.before(b); }
      b.textContent = `Show ${held.length} posts`;
      b.onclick = () => { join(held.splice(0)); x.pill = null; b.remove(); for (const [id, c] of drawn) { c.remove(); drawn.delete(id); } scrollTo(0, 0); place(); };
      return held.length;
    };
    const place = () => {
      for (;;) {
        const places = [0];
        for (let i = 0; i < all.length; i++) places.push(places[i] + (high.get(own(all[i])) ?? guess));
        const top = scrollY - list.offsetTop, total = places[all.length], after = y => { const i = places.findIndex((p, i) => i && p > y); return i < 0 ? all.length : i - 1; };
        const from = after(top - innerHeight), to = Math.min(all.length, after(top + 2 * innerHeight) + 1), wanted = new Map(all.slice(from, to).map((e, i) => [own(e), from + i]));
        list.style.minHeight = total + 'px';
        for (const [id, cell] of drawn) if (!wanted.has(id)) { cell.remove(); drawn.delete(id); }
        for (const [id, i] of wanted) {
          if (!drawn.has(id)) { const cell = row(all[i].content.itemContent.tweet_results.result, i); drawn.set(id, cell); list.append(cell); }
          const cell = drawn.get(id);
          cell.dataset.n = i;
          cell.style.cssText = `position:absolute;width:100%;height:${uneven ? tall(id) : 300}px;transform:translateY(${places[i]}px)`;
        }
        const fresh = [...drawn.keys()].filter(id => !high.has(id)), reading = after(top);
        if (!fresh.length) { if (all.length && total - (top + innerHeight) < 2 * innerHeight && x.state !== 'error') more(); return; }
        let grown = 0;
        for (const id of fresh) { high.set(id, tall(id)); if (wanted.get(id) < reading) grown += tall(id) - guess; }
        list.style.minHeight = all.reduce((n, e) => n + (high.get(own(e)) ?? guess), 0) + 'px';
        if (grown) scrollBy(0, grown);
      }
    };
    addEventListener('scroll', place);
    window.say = say;
    await more();
  };
}

// NEW: X's stylesheet address, or null to do without. auto: loads the feed by itself, as X does; the tests call load() when they want.
// markup: X's own, of single posts, from a report: { id: html }. It is drawn instead of ours.
function pageHtml({ NEW, style, auto, feed, markup = {} }) {
  const icon = name => `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8"><path d="${ICONS[name]}"/></svg>`;
  const tab = (name, id, on) => NEW ? `<button role="tab" data-pinned-timeline="${id}" aria-selected="${on}" class="relative flex flex-1 cursor-pointer items-center justify-center whitespace-nowrap py-4 text-center text-body px-4 ${on ? 'font-bold text-primary' : 'font-medium text-secondary'}">${name}</button>` : `<div role="presentation"><a role="tab" href="#${id}" aria-selected="${on}">${name}</a></div>`;
  const trends = ['Something people talk about', 'Another trend', 'A third one'].map(t => `<p>${t}</p>`).join('');
  const newCard = (title, link, inside) => `<section class="border-normal rounded-lg border" style="padding:12px 20px; margin-top:16px"><h2 class="text-headline2 font-bold text-primary">${title}</h2>${inside}<a class="text-brand" href="${link}">Show more</a></section>`;
  const body = NEW
    ? `<div class="mx-auto flex min-h-(--x-page-height) w-full flex-col"><div class="grid grow justify-center grid-cols-[auto_minmax(0,var(--x-main-column-width))] lg:grid-cols-[auto_1fr]"><div class="hidden sm:block"><nav style="position:sticky; top:0; width:72px; padding:14px 12px; display:flex; flex-direction:column; gap:26px; align-items:center">${[['/home', 'home', 'Home'], ['/explore', 'find', 'Explore'], ['/notifications', 'bell', 'Notifications'], ['/me', 'person', 'Profile'], ['/compose/post', 'reply', 'Post']].map(([to, i, name]) => `<a class="text-primary" aria-label="${name}" href="${to}">${icon(i)}</a>`).join('')}</nav></div>
      <div class="col-start-2 min-w-0 grid grid-cols-1 lg:grid-cols-[var(--x-main-column-width)_minmax(0,1fr)]"><main class="border-normal mx-auto flex h-auto w-full max-w-(--x-main-column-width) min-w-0 flex-col sm:border-x" style="--sticky-header-height: 53px;"><div class="sticky top-0 z-20 bg-primary border-b border-divider" role="tablist" style="display:flex" id="top">${tab('For you', 'for-you', true)}${tab('Following', 'following', false)}</div><section><div class="w-full mx-auto max-w-[var(--x-timeline-max-width,600px)]" style="overflow-anchor: none;"><ul id="feed" style="margin:0;padding:0;list-style:none"></ul></div></section></main>
      <aside class="hidden lg:block" style="padding:12px 24px; max-width:400px">${newCard('Subscribe to Premium', '/i/premium_sign_up', '<p>Get more.</p>')}${newCard('What’s happening', '/explore', trends)}${newCard('Who to follow', '/i/connect_people', '<p>@someone</p>')}</aside></div></div></div>`
    : `<div class="o-page"><header class="o-nav"><a aria-label="Home" href="/home">${icon('home')}</a><a data-testid="AppTabBar_Explore_Link" href="/explore">${icon('find')}</a><a data-testid="AppTabBar_Notifications_Link" href="/notifications">${icon('bell')}<div aria-live="polite">3</div></a><a data-testid="AppTabBar_Profile_Link" href="/me">${icon('person')}</a><a data-testid="SideNav_NewTweet_Button" href="/compose/post">${icon('reply')}</a></header>
      <div data-testid="primaryColumn"><div aria-label="Home timeline"><div class="o-tabs" role="tablist" id="top">${tab('For you', 'for-you', true)}${tab('Following', 'following', false)}</div><div><div><div data-testid="tweetTextarea_0" style="padding:16px; color:var(--grey)">What’s happening?</div><div data-testid="toolBar"></div></div></div><section><div id="feed"></div></section></div></div>
      <div data-testid="sidebarColumn"><div aria-label="Trending"><div>${`<div class="o-card"><aside aria-label="Subscribe to Premium"><h2>Subscribe to Premium</h2></aside></div><div class="o-card"><section><h2>What’s happening</h2>${trends}</section></div><div class="o-card"><aside aria-label="Who to follow"><h2>Who to follow</h2><p>@someone</p></aside></div>`}</div></div></div></div>`;
  return `<!doctype html><html lang="en" data-theme="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${'(3) '}Home / X</title>
  <script>(() => { const c = document.cookie.match(/night_mode=(\\d)/)?.[1]; document.documentElement.dataset.theme = (c ? c !== '0' : matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light'; })();</script>
  ${NEW ? style ? `<link rel="stylesheet" href="${style}" crossorigin="">` : '' : `<style>${OLD_CSS}</style>`}</head><body>${body}<script>
  const NEW = ${NEW}, draw = (${drawing})(NEW, ${JSON.stringify(ICONS)});
  const opened = location.pathname.match(/\\/status\\/(\\d+)/)?.[1];
  const profile = location.pathname.match(/^\\/(?!home|explore|compose|notifications)(\\w+)$/)?.[1];
  if (profile) document.querySelector('#feed').before(Object.assign(document.createElement('div'), { id: 'profile', innerHTML: NEW
    ? \`<div class="min-w-0 flex flex-col items-start" style="padding:16px"><span class="max-w-full min-w-0"><h1 class="max-w-full text-headline1 font-semibold text-primary wrap-break-word min-w-0 m-0 inline" dir="auto">\${profile}</h1></span><span class="flex max-w-full min-w-0 items-center gap-2 min-h-5"><span class="max-w-full text-body font-normal text-secondary line-clamp-1 wrap-break-word w-fit" dir="ltr">@\${profile}</span></span></div>\`
    : \`<div data-testid="UserName" style="padding:16px"><b style="font-size:20px">\${profile}</b><br><span class="o-at">@\${profile}</span></div>\` }));
  if (location.pathname !== '/home') document.querySelector('#top').hidden = true, document.querySelector('#top').style.display = 'none', document.title = 'Post / X';
  const address = profile ? '${feed.user}?variables=' + encodeURIComponent(JSON.stringify({ who: profile })) : opened ? '${feed.detail}?variables=' + encodeURIComponent(JSON.stringify({ focalTweetId: opened })) : '${feed.home}';
  const get = more => new Promise((done, failed) => { const q = new XMLHttpRequest(); q.open('GET', address + more); q.onload = () => done(JSON.parse(q.responseText)); q.onerror = failed; q.send(); });
  const find = json => { for (const v of Object.values(json)) if (v && typeof v === 'object') { const f = Array.isArray(v.instructions) ? v.instructions : find(v); if (f) return f; } };
  const postsIn = json => find(json).flatMap(i => i.entries ?? []).flatMap(e => e.content.items?.map(i => i.item) ?? [e.content]).filter(c => c.itemContent?.tweet_results).map(c => c.itemContent.tweet_results.result);
  // A repost comes as a post of whoever shared it, with the real one inside.
  const MARKUP = ${JSON.stringify(markup).replace(/</g, '\\u003c')};
  const reported = id => { const t = document.createElement('template'); t.innerHTML = MARKUP[id]; const cell = t.content.firstElementChild; cell.removeAttribute('style'); for (const e of [cell, ...cell.querySelectorAll('*')]) e.removeAttribute('data-excise'); cell.querySelectorAll('[class^=excise]').forEach(e => e.remove()); return document.adoptNode(cell); };
  const row = (t, n) => { if (MARKUP[(t.tweet ?? t).rest_id]) return reported((t.tweet ?? t).rest_id); const inner = (t.legacy?.retweeted_status_result ?? t.legacy?.retweeted_status_results)?.result, cell = draw(inner ?? t, n, { opened: (inner ?? t).rest_id === opened, repostedBy: inner && (t.core.user_results.result.core.name ?? t.core.user_results.result.core.screen_name) }); return cell; };
  window.load = async () => {
    const start = performance.now(), posts = postsIn(await get(''));
    const took = Math.round(performance.now() - start);
    for (const p of posts) feed.append(row(p, feed.children.length));
    return { took, handles: posts.map(p => (p.tweet ?? p).core.user_results.result.core.screen_name) };
  };
  window.endless = (${xList})(NEW, address, row);
  ${auto ? 'load();' : ''}
</script></body></html>`;
}
module.exports = { pageHtml };
