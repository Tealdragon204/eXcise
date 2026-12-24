'use strict';
// A pretend x.com and community list on this computer, behind a proxy that Firefox sends everything through. Nothing reaches the internet.
const https = require('node:https'), http = require('node:http'), net = require('node:net'), fs = require('node:fs'), path = require('node:path');
const { execFileSync } = require('node:child_process'), { deflateSync } = require('node:zlib'), { tempDir } = require('./firefox'), { pageHtml } = require('./page');

const CLIP = fs.readFileSync(path.join(__dirname, '../fixtures/clip.mp4'));

function certificates() {
  const dir = tempDir('certs'), at = n => path.join(dir, n), ssl = (...a) => execFileSync('openssl', a, { cwd: dir, stdio: 'ignore' });
  fs.writeFileSync(at('ext'), 'subjectAltName=DNS:x.com,DNS:api.x.com,DNS:pbs.twimg.com,DNS:abs.twimg.com,DNS:video.twimg.com,DNS:x-posed-cache.xaitax.workers.dev\nbasicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth');
  ssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca.key', '-out', 'ca.pem', '-days', '2', '-subj', '/CN=eXcise test', '-addext', 'basicConstraints=critical,CA:TRUE');
  ssl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'key.pem', '-out', 'request', '-subj', '/CN=x.com');
  ssl('x509', '-req', '-in', 'request', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-days', '2', '-extfile', 'ext', '-out', 'cert.pem');
  return { ca: fs.readFileSync(at('ca.pem'), 'utf8'), key: fs.readFileSync(at('key.pem')), cert: fs.readFileSync(at('cert.pem')) };
}

// SITE=new acts like X's rebuilt site (late 2026): other addresses, names and markup. What the page looks like: page.js.
const SITE = process.env.SITE === 'new' ? 'new' : 'old';

// Accounts u1, u2, ...: every third is from India, the others from Canada. x.about[handle] gives any account another answer.
const countryOf = handle => Number(handle.slice(1)) % 3 === 0 ? 'India' : 'Canada', idOf = handle => '9' + (/^u\d+$/.test(handle) ? handle.slice(1) : [...handle.toLowerCase()].reduce((h, c) => h * 31 + c.charCodeAt(0) >>> 0, 7));

// A picture to stand for a photo: two colours with a frame, so that one cut off or turned shows. PNG.
function photo(width, height, seed) {
  const crc = b => { let c = ~0; for (const x of b) { c ^= x; for (let i = 0; i < 8; i++) c = c >>> 1 ^ (c & 1 && 0xedb88320); } return ~c >>> 0; };
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(8); out.writeUInt32BE(data.length); out.writeUInt32BE(crc(body), 4); return Buffer.concat([out.subarray(0, 4), body, out.subarray(4)]); };
  const h = [...seed].reduce((h, c) => h * 31 + c.charCodeAt(0) >>> 0, 7), one = [h & 127, h >> 7 & 127, h >> 14 & 127], rows = Buffer.alloc((width * 3 + 1) * height), edge = Math.round(width / 40);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const rim = x < edge || y < edge || x >= width - edge || y >= height - edge, part = (x / width + y / height) / 2;
    for (let c = 0; c < 3; c++) rows[y * (width * 3 + 1) + 1 + x * 3 + c] = rim ? 235 : one[c] + 128 * part;
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head.set([8, 2], 8);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

// X's data for a post: { id, handle, name, verified, text, replies, likes, reposts, sensitive, long, media, poll, link, article, quotes, repostedBy, following, location }
// media: ['photo', 'video', 'gif'] or X's own form. quotes: a handle or a whole post. text of 280 letters or more goes into note_tweet, as on X.
function postData(p, x) {
  const NEW = x.site === 'new', at = `https://pbs.twimg.com/media/${p.id}`;
  const media = p.media?.map((m, i) => typeof m !== 'string' ? m : {
    id_str: `7${p.id}${i}`, media_url_https: `${at}-${i}.png`, type: { photo: 'photo', video: 'video', gif: 'animated_gif' }[m], original_info: { width: 1200, height: i % 2 ? 900 : 675 },
    ...(m !== 'photo' && { video_info: { duration_millis: m === 'video' ? 1000 : 0, variants: [{ content_type: 'application/x-mpegURL', url: 'https://video.twimg.com/a.m3u8' }, ...(m === 'gif' ? [[0, '']] : [[832_000, '640x360/'], [256_000, '480x270/']]).map(([bitrate, size]) => ({ content_type: 'video/mp4', bitrate, url: `https://video.twimg.com/ext/${p.id}/${size}${i}.mp4` }))] } }),
  });
  const say = (key, v) => ({ key, value: v.startsWith('https://pbs') ? { image_value: { url: v, width: 1200, height: 628 } } : { string_value: v } });
  const card = p.poll ? { name: `poll${p.poll.length}choice_text_only`, binding_values: p.poll.flatMap((c, i) => [say(`choice${i + 1}_label`, c), say(`choice${i + 1}_count`, String(100 + 91 * i))]) }
    : p.link && { name: 'summary_large_image', binding_values: [say('title', p.link), say('vanity_url', 'example.org'), say('photo_image_full_size_large', `${at}-link.png`)] };
  const text = p.text ?? 'hello', full = [...text].slice(0, 275).join(''), user = { rest_id: idOf(p.handle), avatar: { image_url: `https://pbs.twimg.com/profile_images/${p.handle}_normal.png` }, core: { screen_name: p.handle, name: p.name ?? p.handle }, location: { location: p.location ?? '' }, relationship_perspectives: { following: p.following ?? x.follows.has(p.handle) }, ...(NEW ? { verification: { is_blue_verified: !!p.verified } } : { is_blue_verified: !!p.verified }) };
  const counts = { reply_count: p.replies ?? 0, favorite_count: p.likes ?? 0, retweet_count: p.reposts ?? 0 }, quoted = p.quotes && { result: postData(typeof p.quotes === 'string' ? { id: '1', handle: p.quotes, text: 'quoted' } : p.quotes, x) };
  const post = {
    rest_id: p.id, core: { user_results: { result: user } },
    ...(text.length > 280 && { note_tweet: { note_tweet_results: { result: { text } } } }),
    ...(NEW ? { details: { full_text: full, created_at_ms: Date.UTC(2026, 11, 22, 12) }, counts, media_entities2: media, legacy: { possibly_sensitive: !!p.sensitive } }
      : { legacy: { ...(media && { extended_entities: { media } }), full_text: full, created_at: 'Tue Dec 22 12:00:00 +0000 2026', possibly_sensitive: !!p.sensitive, ...counts } }),
    ...(quoted && { [NEW ? 'quoted_tweet_results' : 'quoted_status_result']: quoted }), ...(card && { card: { legacy: card } }),
    ...(p.article && { article: { article_results: { result: { title: p.article, preview_text: 'The first lines of the article, as X shows them below its title.', cover_media: { media_info: { original_img_url: `${at}-cover.png`, original_img_width: 1200, original_img_height: 480 } } } } } }),
  };
  if (!p.repostedBy) return post;
  const { [NEW ? 'quoted_tweet_results' : 'quoted_status_result']: _, ...outer } = postData({ id: `8${p.id}`, handle: p.repostedBy, name: p.repostedByName, text: 'RT' }, x);
  return { ...outer, legacy: { ...outer.legacy, [NEW ? 'retweeted_status_results' : 'retweeted_status_result']: { result: post } } };
}

// style: X's stylesheet and fonts, { address: Buffer }, to make it look like X; the tests do without.
// x.slow: how long it takes to answer, x.broken: 'status' or 'text' instead of the feed.
async function pretendX({ windowMs = 900_000, perWindow = 50, site = SITE, style = null, auto = false } = {}) {
  const x = { site, posts: [], replies: [], follows: new Set(), about: {}, lookups: [], refused: 0, mutes: [], sent: [], list: 'ok', asked: [], given: [], slow: 0, broken: null, pages: [] }, certs = certificates(), NEW = site === 'new';
  let used = 0, reset = 0;
  const feed = NEW ? { home: 'https://api.x.com/graphql/AAA/HomeTimeline', detail: 'https://api.x.com/graphql/AAA/TweetDetail', user: 'https://api.x.com/graphql/AAA/UserTweets' } : { home: '/i/api/graphql/AAA/HomeTimeline', detail: '/i/api/graphql/AAA/TweetDetail', user: '/i/api/graphql/AAA/UserTweets' };
  const content = p => ({ itemContent: { tweet_results: { result: x.raw?.[p.id] ?? postData(p, x) } } });
  // answers: below an opened post, each comes in a group of its own, as on X.
  const answer = (root, posts, answers = []) => ({ data: { [root]: { [`${root}_urt`]: { instructions: [{ type: 'TimelineAddEntries', entries: [
    ...posts.map(p => ({ [NEW ? 'entry_id' : 'entryId']: `tweet-${p.id}`, content: content(p) })),
    ...answers.map(p => ({ [NEW ? 'entry_id' : 'entryId']: `conversationthread-${p.id}`, content: { items: [{ item: content(p) }] } })),
  ] }] } } } });
  // One page of the home feed, 20 posts, as X gives it: a cursor leads on from the last post, or to the ones above the first.
  const sorts = new Map(), CURSOR = (type, value, sort) => NEW ? { entry_id: `cursor-${type.toLowerCase()}-${sort}`, sort_index: String(sort), content: { __typename: 'TimelineTimelineCursor', cursor_type: type, value } }
    : { entryId: `cursor-${type.toLowerCase()}-${sort}`, sortIndex: String(sort), content: { entryType: 'TimelineTimelineCursor', __typename: 'TimelineTimelineCursor', cursorType: type, value } };
  function homePage(cursor) {
    const [, type, id] = cursor?.match(/^(\w+):(.+)$/) ?? [], known = x.posts.findIndex(p => sorts.has(p.id)), start = known < 0 ? 10n ** 18n : sorts.get(x.posts[known].id) + BigInt(known) * 1000n;
    x.posts.forEach((p, i) => { if (!sorts.has(p.id)) sorts.set(p.id, start - BigInt(i) * 1000n); });
    const at = x.posts.findIndex(p => p.id === id), some = type === 'top' ? x.posts.slice(0, at) : type === 'bottom' ? x.posts.slice(at + 1, at + 21) : x.posts.slice(0, 20), first = some[0]?.id ?? id, last = some.at(-1)?.id ?? id;
    x.pages.push([type ?? 'first', some.length]);
    const entries = some.map(p => ({ [NEW ? 'entry_id' : 'entryId']: `tweet-${p.id}`, [NEW ? 'sort_index' : 'sortIndex']: String(sorts.get(p.id)), content: content(p) }));
    entries.push(CURSOR('Top', `top:${first}`, sorts.get(first) + 1n), ...(type === 'top' ? [] : [CURSOR('Bottom', `bottom:${last}`, sorts.get(last) - 1n)]));
    return { data: { home: { home_timeline_urt: { instructions: [{ type: 'TimelineAddEntries', entries }] } } } };
  }
  const aboutOf = handle => x.about[handle] ?? { source: `${countryOf(handle)} App Store`, account_based_in: countryOf(handle) };
  const server = https.createServer(certs, (q, r) => {
    let body = '';
    q.on('data', d => { body += d; }).on('end', () => {
      const url = new URL(q.url, `https://${q.headers.host}`), is = s => url.pathname.includes(s);
      const say = (json, status = 200, headers = {}) => { r.writeHead(status, { 'content-type': 'application/json', ...(q.headers.origin && url.host === 'api.x.com' && { 'access-control-allow-origin': q.headers.origin }), ...headers }); r.end(JSON.stringify(json)); };
      if (url.host === 'video.twimg.com') { r.writeHead(200, { 'content-type': 'video/mp4', 'content-length': CLIP.length, 'access-control-allow-origin': '*' }); return r.end(q.method === 'HEAD' ? undefined : CLIP); }
      if (url.host === 'pbs.twimg.com') { const face = is('profile'); r.writeHead(200, { 'content-type': 'image/png', 'access-control-allow-origin': '*' }); return r.end(photo(face ? 96 : 600, face ? 96 : is('-link') ? 314 : 338, url.pathname)); }
      if (url.host === 'abs.twimg.com') { const file = style?.[url.origin + url.pathname]; r.writeHead(file ? 200 : 404, { 'content-type': url.pathname.endsWith('.css') ? 'text/css' : 'font/woff2', 'access-control-allow-origin': '*' }); return r.end(file); }
      if (!/^(api\.)?x\.com$/.test(url.host)) {
        if (q.headers.cookie || /moz-extension/.test(JSON.stringify(q.headers))) x.leaked = true;
        if (is('contribute')) { x.given.push(...Object.keys(JSON.parse(body).entries)); return say({}); }
        const handles = url.searchParams.get('users').split(',');
        x.asked.push(...handles);
        if (x.list === 'stalls') { r.writeHead(200, { 'content-type': 'application/json' }); return r.write('{"results":{'); }
        return say({ results: Object.fromEntries(handles.map(h => [h, { l: countryOf(h), d: `${countryOf(h)} App Store`, a: true, t: Math.floor(Date.now() / 1000) - 60, id: idOf(h) }])) });
      }
      if (is('HomeTimeline') || is('TweetDetail') || is('UserTweets')) {
        const opened = is('TweetDetail') && JSON.parse(url.searchParams.get('variables')).focalTweetId;
        const who = is('UserTweets') && JSON.parse(url.searchParams.get('variables')).who;
        const page = is('HomeTimeline') && (q.method === 'POST' ? JSON.parse(body).variables : JSON.parse(url.searchParams.get('variables')));
        const json = page ? homePage(page.cursor) : who ? answer('user', x.posts.filter(p => p.handle === who)) : opened ? answer('threaded_conversation_with_injections_v2', x.posts.filter(p => p.id === opened), x.replies) : answer('home', x.posts);
        return setTimeout(() => {
          if (x.broken === 'status') return say({ errors: [{ message: 'Over capacity' }] }, 503);
          if (x.broken === 'text') { r.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': q.headers.origin ?? '*' }); return r.end('<html>Something went wrong'); }
          say(json);
        }, x.slow);
      }
      if (is('AboutAccountQuery')) {
        if (Date.now() >= reset) { used = 0; reset = Date.now() + windowMs; }
        const headers = () => ({ 'x-rate-limit-remaining': String(perWindow - used), 'x-rate-limit-reset': String(reset / 1000) });
        if (used >= perWindow) { x.refused++; return say({}, 429, headers()); }
        used++;
        const { screenName } = JSON.parse(url.searchParams.get('variables'));
        x.lookups.push(screenName);
        return say({ data: { user_result_by_screen_name: { result: { rest_id: idOf(screenName), about_profile: aboutOf(screenName) } } } }, 200, headers());
      }
      if (is('friendships/lookup')) { const h = url.searchParams.get('screen_name'); return say([{ id_str: idOf(h), connections: [x.follows.has(h) ? 'following' : 'none'] }]); }
      if (is('mutes/users/create')) { x.mutes.push(new URLSearchParams(body).get('screen_name')); return say({}, q.headers.origin === 'https://x.com' ? 200 : 403); }   // as X does
      if (q.method === 'POST') x.sent.push([url.pathname, body]);
      if (is('/i/api/')) return say({});
      r.writeHead(200, { 'content-type': 'text/html', 'set-cookie': ['ct0=abc; Path=/; Secure; Max-Age=99999', 'twid=u%3D42; Path=/; Secure; Max-Age=99999'] });
      r.end(pageHtml({ NEW, auto, feed, markup: x.markup, style: style && Object.keys(style).find(a => a.endsWith('.css')) }));
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));

  let offline = false;
  const open = new Set(), proxy = http.createServer((q, r) => { r.writeHead(502); r.end(); });
  proxy.on('connect', (q, socket) => {
    socket.on('error', () => {}).on('close', () => open.delete(socket));
    if (offline || !/^((api\.)?x\.com|(pbs|abs|video)\.twimg\.com|x-posed-cache\.xaitax\.workers\.dev):443$/.test(q.url)) return socket.destroy();
    open.add(socket);
    const inner = net.connect(server.address().port, '127.0.0.1', () => { socket.write('HTTP/1.1 200 OK\r\n\r\n'); inner.pipe(socket); socket.pipe(inner); });
    inner.on('error', () => socket.destroy());
    socket.on('close', () => inner.destroy());
  });
  await new Promise(r => proxy.listen(0, '127.0.0.1', r));
  x.cut = on => { offline = on; if (on) for (const s of open) s.destroy(); };
  x.close = () => { proxy.close(); server.close(); for (const s of open) s.destroy(); };
  x.firefox = { ca: certs.ca, prefs: {
    'network.proxy.type': 1, 'network.proxy.ssl': '127.0.0.1', 'network.proxy.ssl_port': proxy.address().port,
    'network.stricttransportsecurity.preloadlist': false, 'security.cert_pinning.enforcement_level': 0,
  } };
  return x;
}
module.exports = { pretendX, countryOf, postData };
