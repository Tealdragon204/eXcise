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
const hasImages = cards => cards.some(c => c.images.length || c.quote?.images.length);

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

// A drawn SVG may not load anything, so every image goes in as data. A failed one is left out.
async function inline(url) {
  if (!url) return null;
  try {
    const r = await fetch(url, { credentials: 'omit' });
    if (!r.ok) return null;
    const blob = await r.blob();
    return await new Promise((resolve, reject) => {
      const f = new FileReader();
      f.onload = () => resolve(f.result);
      f.onerror = reject;
      f.readAsDataURL(blob);
    });
  } catch { return null; }
}
async function image(url, className = '') {
  const src = await inline(url);
  return src ? Object.assign(document.createElement('img'), { src, className }) : div(className);
}

async function cardBody(card, isQuote, answers) {
  const avatar = await image(card.avatar, 'avatar');
  const head = div('head', span('name', card.name), span('dim', `${card.verified ? ' ✓' : ''} @${card.handle}${card.time ? ' · ' + new Date(card.time).toLocaleDateString([], { dateStyle: 'medium' }) : ''}`));
  if (isQuote) head.prepend(avatar);
  const parts = isQuote ? [head] : [avatar, head];
  if (answers) parts.push(div('dim', `Replying to @${answers}`));
  if (card.text) { const text = div('text', clean(card.text)); text.dir = 'auto'; parts.push(text); }
  if (card.images.length) {
    const many = card.images.length > 1;
    parts.push(div('images' + (many ? ' many' : ''), ...await Promise.all(card.images.map(async i => {
      const box = div(i.hole ? 'image hole' : 'image', await image(i.url), ...(i.video && !i.hole ? [div('play')] : []));
      box.style.aspectRatio = many ? '1' : String(i.hole ? i.width / i.height : Math.max(i.width / i.height, .6));
      return box;
    }))));
  }
  if (card.quote) parts.push(div('quote', ...await cardBody(card.quote, true)));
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
  const posts = await buildPosts(cards), pictures = [];
  for (const page of pagesOf(layOut(posts, dark).heights)) {
    const { canvas } = await paint(page.map(i => posts[i]), dark, height => Math.min(2, CANVAS_MAX / height));
    pictures.push(await new Promise((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('the picture is too large')), hasImages(cards) ? 'image/jpeg' : 'image/png', .9)));
  }
  return pictures;
}
