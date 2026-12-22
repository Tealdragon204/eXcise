'use strict';

// Pictures of posts and threads, for people who don't have X.

const THREAD_MAX = 20;    // each way
const CARD_WIDTH = 600;
const PAGE_MAX = 1800;    // a taller picture is shrunk by chat apps until nobody can read it
const CANVAS_MAX = 16000; // Firefox refuses much taller canvases

// What the post replies to, the post, and its author's own follow-ups, as far as X has loaded them.
function threadOf(post, posts) {
  const chain = [post.card], seen = new Set([post.id]);
  const take = p => p?.card && !seen.has(p.id) && seen.add(p.id);
  for (let p = post, n = 0; n < THREAD_MAX && take(p = posts.get(p.card.replyTo)); n++) chain.unshift(p.card);

  const next = new Map();   // post id -> the author's own first reply to it
  for (const p of posts.values())
    if (p.card?.replyTo && p.handle.toLowerCase() === post.handle.toLowerCase() && !(next.get(p.card.replyTo)?.id < p.id)) next.set(p.card.replyTo, p);
  for (let p = post, n = 0; n < THREAD_MAX && take(p = next.get(p.id)); n++) chain.push(p.card);
  return chain;
}

// Photos make a PNG several times larger, too large for some chat apps.
const hasImages = cards => cards.some(c => c && (c.images.length || c.attached?.image || hasImages([c.quote])));

const LINE = 62, LINES_MAX = 60;   // letters that fit on a line, and lines on a page
const widthOf = text => text.length + (text.match(/[\u2e80-\uffef]/g)?.length ?? 0);   // Chinese and the like are twice as wide
function textParts(text, lines) {
  const parts = [''];
  let line = 0, column = 0;
  for (const word of text.match(/\s?\S{1,30}|\s/gu) ?? []) {
    if (word[0] === '\n') { line++; column = widthOf(word) - 1; }
    else if ((column += widthOf(word)) > LINE) { line++; column = widthOf(word); }
    if (line >= lines) { parts.push(''); line = 0; }
    parts[parts.length - 1] += word;
  }
  return parts;
}
// A post too long for one page, as several. Its images come with the last, as on X.
function splitLong(card) {
  const parts = textParts(card.text ?? '', LINES_MAX);
  return parts.map((text, i) => i === parts.length - 1 ? { ...card, text } : { ...card, text, images: [], attached: null, quote: null });
}

const CARD_CSS = `
  .cards { width: ${CARD_WIDTH}px; box-sizing: border-box; padding: 16px; font: 17px/1.4 system-ui, sans-serif; background: #fff; color: #0f1419; }
  .cards.dark { background: #15181c; color: #e7e9ea; }
  .post { position: relative; padding: 0 0 18px 60px; }
  .post:last-child { padding-bottom: 0; }
  .post:not(:last-child)::before { content: ""; position: absolute; left: 23px; top: 52px; bottom: 4px; width: 2px; background: rgba(128,128,128,.4); }
  .avatar { position: absolute; left: 0; top: 0; width: 48px; height: 48px; border-radius: 50%; object-fit: cover; background: rgba(128,128,128,.4); }
  .head { overflow-wrap: anywhere; }
  .name { font-weight: 700; }
  .dim { color: #71767b; }
  .text { margin-top: 2px; white-space: pre-wrap; overflow-wrap: anywhere; }
  .images { display: grid; gap: 4px; margin-top: 10px; border-radius: 14px; overflow: hidden; }
  .images.many { grid-template-columns: 1fr 1fr; }
  .image { position: relative; background: rgba(128,128,128,.3); }
  .image img { display: block; width: 100%; height: 100%; object-fit: cover; }
  .play { position: absolute; left: 50%; top: 50%; width: 64px; height: 64px; margin: -32px; border-radius: 50%; background: rgba(0,0,0,.6); }
  .play::after { content: ""; position: absolute; left: 25px; top: 18px; border: solid transparent; border-width: 14px 0 14px 20px; border-left-color: #fff; }
  .missing { position: absolute; inset: 0; display: grid; place-content: center; color: #71767b; }
  .attached { margin-top: 10px; border: 1px solid rgba(128,128,128,.5); border-radius: 14px; overflow: hidden; font-size: 15px; }
  .attached .about { padding: 10px 12px; }
  .quote { margin-top: 10px; padding: 12px; border: 1px solid rgba(128,128,128,.5); border-radius: 14px; font-size: 15px; }
  .quote .avatar { position: static; width: 20px; height: 20px; margin-right: 6px; vertical-align: -4px; }
`;

const div = (className, ...children) => {
  const e = document.createElement('div');
  e.className = className;
  e.append(...children);
  return e;
};
// A picture is drawn through XML, which refuses control characters and broken emoji halves.
const clean = text => text.toWellFormed().replace(/[\0-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '');
const span = (className, text) => Object.assign(document.createElement('span'), { className, textContent: clean(text) });

// A drawn SVG may not load anything, so every image goes in as data. Returns null for one that does not come.
async function inline(url, again = true) {
  if (!url) return null;
  try {
    const r = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return null;
    const blob = await r.blob();
    return await new Promise((resolve, reject) => {
      const f = new FileReader();
      f.onload = () => resolve(f.result);
      f.onerror = reject;
      f.readAsDataURL(blob);
    });
  } catch { return again ? inline(url, false) : null; }
}
async function image(url, className = '') {
  const src = await inline(url);
  return src ? Object.assign(document.createElement('img'), { src, className }) : className ? div(className) : div('missing', 'This image did not load');
}
async function imageBox(i, many = false) {
  const width = i.width || 16, height = i.height || 9;   // a missing size would draw nothing at all
  const box = div(i.hole ? 'image hole' : 'image', ...(i.hole ? [] : [await image(i.url)]), ...(i.video && !i.hole ? [div('play')] : []));
  box.style.aspectRatio = many ? '1' : String(i.hole ? width / height : Math.max(width / height, .6));
  return box;
}

async function cardBody(card, isQuote, answers) {
  const many = card.images.length > 1, a = card.attached;
  const [avatar, images, still, quote] = await Promise.all([   // all at once: each may take a while to fail
    image(card.avatar, 'avatar'), Promise.all(card.images.map(i => imageBox(i, many))),
    a?.image && imageBox({ ...a.image, video: a.video }), card.quote && cardBody(card.quote, true),
  ]);
  const head = div('head', span('name', card.name), span('dim', `${card.verified ? ' ✓' : ''} @${card.handle}${card.time ? ' · ' + new Date(card.time).toLocaleDateString([], { dateStyle: 'medium' }) : ''}`));
  if (isQuote) head.prepend(avatar);
  const parts = isQuote ? [head] : [avatar, head];
  const say = (className, text) => { if (!text) return []; const e = div(className, clean(text)); e.dir = 'auto'; return [e]; };
  if (answers) parts.push(div('dim', `Replying to @${answers}`));
  parts.push(...say('text', card.text));
  if (images.length) parts.push(div('images' + (many ? ' many' : ''), ...images));
  if (a) parts.push(div('attached', ...(still ? [still] : []), div('about', ...say('dim', a.site), ...say('name', a.title), ...say('text', a.text))));
  if (quote) parts.push(div('quote', ...quote));
  return parts;
}

// Groups posts of these heights into pictures, never cutting a post.
function pagesOf(heights) {
  const pages = [];
  let left = 0;
  heights.forEach((h, i) => {
    if (h > left || !pages.length) { pages.push([]); left = PAGE_MAX; }
    pages.at(-1).push(i);
    left -= h;
  });
  return pages;
}

const buildPosts = cards => Promise.all(cards.map(async (c, i) =>
  div('post', ...await cardBody(c, false, i === 0 && c.replyingTo?.toLowerCase() !== c.handle.toLowerCase() && c.replyingTo))));

// Puts the posts in the background page for a moment, to measure them.
function layOut(posts, dark) {
  const style = document.createElement('style'), root = div('cards' + (dark ? ' dark' : ''), ...posts);
  style.textContent = CARD_CSS;
  const page = div('', style, root);
  document.body.append(page);
  const area = root.getBoundingClientRect(), hole = root.querySelector('.hole')?.getBoundingClientRect(), heights = posts.map(p => p.getBoundingClientRect().height);
  page.remove();
  return { page, area, hole, heights };
}

// Returns a canvas, and where on it the image marked `hole` ended up. scaleFor(height) gives the enlargement.
async function paint(posts, dark, scaleFor) {
  const { page, area, hole } = layOut(posts, dark), height = Math.floor(area.height);
  const xml = new XMLSerializer().serializeToString(page);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_WIDTH}" height="${height}"><foreignObject width="100%" height="100%">${xml}</foreignObject></svg>`;
  const picture = new Image();
  picture.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await picture.decode();

  const scale = scaleFor(height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(CARD_WIDTH * scale / 2) * 2;   // video needs even numbers
  canvas.height = Math.round(height * scale / 2) * 2;
  canvas.getContext('2d').drawImage(picture, 0, 0, canvas.width, canvas.height);
  return { canvas, hole: hole && { x: (hole.x - area.x) * scale, y: (hole.y - area.y) * scale, width: hole.width * scale, height: hole.height * scale } };
}

// One picture, or several for a long thread.
async function drawCards(cards, dark) {
  const posts = await buildPosts(cards.flatMap(splitLong)), pictures = [];
  for (const page of pagesOf(layOut(posts, dark).heights)) {
    const { canvas } = await paint(page.map(i => posts[i]), dark, height => Math.min(2, CANVAS_MAX / height));
    pictures.push(await new Promise((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('the picture is too large')), hasImages(cards) ? 'image/jpeg' : 'image/png', .9)));
  }
  return pictures;
}
