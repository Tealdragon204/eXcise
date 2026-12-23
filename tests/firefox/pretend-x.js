'use strict';
// A pretend x.com and community list on this computer, behind a proxy that Firefox sends everything through. Nothing reaches the internet.
const https = require('node:https'), http = require('node:http'), net = require('node:net'), fs = require('node:fs'), path = require('node:path');
const { execFileSync } = require('node:child_process'), { tempDir } = require('./firefox');

function certificates() {
  const dir = tempDir('certs'), at = n => path.join(dir, n), ssl = (...a) => execFileSync('openssl', a, { cwd: dir, stdio: 'ignore' });
  fs.writeFileSync(at('ext'), 'subjectAltName=DNS:x.com,DNS:api.x.com,DNS:x-posed-cache.xaitax.workers.dev\nbasicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth');
  ssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca.key', '-out', 'ca.pem', '-days', '2', '-subj', '/CN=eXcise test', '-addext', 'basicConstraints=critical,CA:TRUE');
  ssl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'key.pem', '-out', 'request', '-subj', '/CN=x.com');
  ssl('x509', '-req', '-in', 'request', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-days', '2', '-extfile', 'ext', '-out', 'cert.pem');
  return { ca: fs.readFileSync(at('ca.pem'), 'utf8'), key: fs.readFileSync(at('key.pem')), cert: fs.readFileSync(at('cert.pem')) };
}

// SITE=new acts like X's rebuilt site (late 2026): other addresses, names and markup, copied from its public pages.
const NEW = process.env.SITE === 'new';
const FEED = NEW ? 'https://api.x.com/graphql/AAA/HomeTimeline' : '/i/api/graphql/AAA/HomeTimeline';

// Only what eXcise needs of X's page. load() gets the feed like X does and draws it.
const PAGE = `<!doctype html><title>X</title><body>${NEW ? '<nav><a aria-label="Profile" href="/me"></a></nav><main><ul id="feed" style="margin:0;padding:0;list-style:none"></ul></main>' : '<a data-testid="AppTabBar_Profile_Link" href="/me"></a><div data-testid="primaryColumn"><div aria-label="Home timeline" id="feed"></div></div>'}<script>
  const row = (handle, id, n, quote) => {
    const cell = document.createElement('${NEW ? 'li' : 'div'}'), at = '/' + handle + '/status/' + id;
    ${NEW ? `cell.dataset.index = n;
    cell.innerHTML = '<div role="article" data-href="' + at + '"><a aria-hidden="true" href="' + at + '"></a><article role="none"><div style="display:flex;flex-direction:column"><div style="display:flex"><div id="_r_' + n + '_-author"><span><a href="/' + handle + '"><div>Name</div></a></span><span><a href="/' + handle + '"><span dir="ltr">@' + handle + '</span></a></span></div><a id="_r_' + n + '_-time" href="' + at + '">2h</a><button aria-haspopup="menu"></button></div><div class="text">Text</div>' + (quote ? '<div role="link" data-href="/' + quote + '/status/1"><article><div><div style="display:flex"><div class="by" style="display:flex"><div><span>Name</span><span dir="ltr">@' + quote + '</span></div><span data-base-ui-tooltip-trigger="">2h</span></div></div></div><div class="text">Quoted</div></article></div>' : '') + '</div><div role="group"><div data-engagement-action="reply"><button></button></div></div></article></div>';`
    : `cell.dataset.testid = 'cellInnerDiv';
    cell.innerHTML = '<article data-testid="tweet"><div style="display:flex;flex-direction:column"><div style="display:flex"><div data-testid="User-Name">' + handle + '</div><a href="' + at + '"><time>now</time></a><button aria-haspopup="menu"></button></div><div class="text">Text</div>' + (quote ? '<div role="link"><div class="by"><div data-testid="User-Name">' + quote + '</div></div><div class="text">Quoted</div></div>' : '') + '</div><div role="group"><button data-testid="reply"></button></div></article>';`}
    return cell;
  };
  window.load = async () => {
    const start = performance.now();
    const json = await new Promise((done, failed) => { const q = new XMLHttpRequest(); q.open('GET', '${FEED}'); q.onload = () => done(JSON.parse(q.responseText)); q.onerror = failed; q.send(); });
    const took = Math.round(performance.now() - start), entries = json.data.home.home_timeline_urt.instructions[0].entries;
    for (const e of entries) {
      const post = e.content.itemContent.tweet_results.result, handle = post.core.user_results.result.core.screen_name;
      const quoted = (post.quoted_status_result ?? post.quoted_tweet_results)?.result;
      feed.append(row(handle, post.rest_id, feed.children.length, quoted?.core.user_results.result.core.screen_name));
    }
    return { took, handles: entries.map(e => e.content.itemContent.tweet_results.result.core.user_results.result.core.screen_name) };
  };
  // Like X's own list: only posts near the screen exist, each at a fixed place, and more are fetched near the end.
  // uneven: X takes a post for 250 pixels until it has drawn it, then moves everything below and scrolls along.
  window.endless = async uneven => {
    const all = [], high = [], drawn = new Map(), list = document.createElement('${NEW ? 'ul' : 'div'}');
    const guess = uneven ? 250 : 300, real = i => uneven ? 300 + i * 137 % 400 : 300;
    let fetching = false;
    window.fetches = 0;
    list.style.position = 'relative';
    feed.append(list);
    const more = async () => {
      if (fetching) return;
      fetching = true; window.fetches++;
      const json = await new Promise(done => { const q = new XMLHttpRequest(); q.open('GET', '${FEED}?from=' + all.length); q.onload = () => done(JSON.parse(q.responseText)); q.send(); });
      all.push(...json.data.home.home_timeline_urt.instructions[0].entries.map(e => e.content.itemContent.tweet_results.result));
      fetching = false; draw();
    };
    const draw = () => {
      for (;;) {
        const places = [0];
        for (let i = 0; i < all.length; i++) places.push(places[i] + (high[i] ?? guess));
        const top = scrollY - list.offsetTop, total = places[all.length], after = y => { const i = places.findIndex((p, i) => i && p > y); return i < 0 ? all.length : i - 1; };
        const from = after(top - innerHeight), to = Math.min(all.length, after(top + 2 * innerHeight) + 1);
        list.style.minHeight = total + 'px';
        for (const [i, cell] of drawn) if (i < from || i >= to) { cell.remove(); drawn.delete(i); }
        for (let i = from; i < to; i++) {
          if (!drawn.has(i)) {
            const post = all[i], handle = post.core.user_results.result.core.screen_name, cell = row(handle, post.rest_id, i);
            cell.dataset.n = i;
            const next = [...drawn.keys()].filter(j => j > i);
            list.insertBefore(cell, next.length ? drawn.get(Math.min(...next)) : null);
            drawn.set(i, cell);
          }
          drawn.get(i).style.cssText = 'position:absolute;width:100%;height:' + real(i) + 'px;transform:translateY(' + places[i] + 'px)';
        }
        const fresh = [...drawn.keys()].filter(i => high[i] === undefined), reading = after(top);
        if (!fresh.length) { if (total - (top + innerHeight) < 2 * innerHeight) more(); return; }
        let grown = 0;
        for (const i of fresh) { high[i] = real(i); list.style.minHeight = parseFloat(list.style.minHeight) + real(i) - guess + 'px'; if (i < reading) grown += real(i) - guess; }
        if (grown) scrollBy(0, grown);
      }
    };
    addEventListener('scroll', draw);
    const change = (at, ...how) => { all.splice(at, ...how); high.length = 0; for (const c of drawn.values()) c.remove(); drawn.clear(); draw(); };
    window.insert = (at, id, handle) => change(at, 0, { rest_id: id, core: { user_results: { result: { core: { screen_name: handle } } } } });
    window.drop = at => change(at, 1);
    await more();
  };
</script>`;

// Accounts are u1, u2, ...; every third is from India, the others from Canada. x.posts: [{ id, handle, text, replies, likes, media, quotes }]
const countryOf = handle => Number(handle.slice(1)) % 3 === 0 ? 'India' : 'Canada', idOf = handle => '9' + handle.slice(1);

async function pretendX({ windowMs, perWindow }) {
  const x = { posts: [], follows: new Set(), lookups: [], refused: 0, mutes: [], list: 'ok', asked: [], given: [] }, certs = certificates();
  let used = 0, reset = 0;
  const author = handle => ({ user_results: { result: { rest_id: idOf(handle), core: { screen_name: handle }, relationship_perspectives: { following: x.follows.has(handle) } } } });
  const server = https.createServer(certs, (q, r) => {
    let body = '';
    q.on('data', d => { body += d; }).on('end', () => {
      const url = new URL(q.url, `https://${q.headers.host}`), is = s => url.pathname.includes(s);
      const say = (json, status = 200, headers = {}) => { r.writeHead(status, { 'content-type': 'application/json', ...(q.headers.origin && url.host === 'api.x.com' && { 'access-control-allow-origin': q.headers.origin }), ...headers }); r.end(JSON.stringify(json)); };
      if (!/^(api\.)?x\.com$/.test(url.host)) {
        if (q.headers.cookie || /moz-extension/.test(JSON.stringify(q.headers))) x.leaked = true;
        if (is('contribute')) { x.given.push(...Object.keys(JSON.parse(body).entries)); return say({}); }
        const handles = url.searchParams.get('users').split(',');
        x.asked.push(...handles);
        if (x.list === 'stalls') { r.writeHead(200, { 'content-type': 'application/json' }); return r.write('{"results":{'); }
        return say({ results: Object.fromEntries(handles.map(h => [h, { l: countryOf(h), d: `${countryOf(h)} App Store`, a: true, t: Math.floor(Date.now() / 1000) - 60, id: idOf(h) }])) });
      }
      if (is('HomeTimeline')) return say({ data: { home: { home_timeline_urt: { instructions: [{ type: 'TimelineAddEntries', entries: (url.searchParams.has('from') ? x.posts.slice(Number(url.searchParams.get('from'))).slice(0, 20) : x.posts).map(p => ({ [NEW ? 'entry_id' : 'entryId']: `tweet-${p.id}`, content: { itemContent: { tweet_results: { result: {
        rest_id: p.id, ...(NEW ? { details: { full_text: p.text ?? 'hello' }, counts: { reply_count: p.replies ?? 0, favorite_count: p.likes ?? 0 }, media_entities2: p.media } : { legacy: { ...(p.media && { extended_entities: { media: p.media } }), full_text: p.text ?? 'hello', reply_count: p.replies ?? 0, favorite_count: p.likes ?? 0 } }),
        core: author(p.handle), ...(p.quotes && { [NEW ? 'quoted_tweet_results' : 'quoted_status_result']: { result: { rest_id: '1', core: author(p.quotes), ...(NEW ? { details: { full_text: 'quoted' } } : { legacy: { full_text: 'quoted' } }) } } }),
      } } } } })) }] } } } });
      if (is('AboutAccountQuery')) {
        if (Date.now() >= reset) { used = 0; reset = Date.now() + windowMs; }
        const headers = () => ({ 'x-rate-limit-remaining': String(perWindow - used), 'x-rate-limit-reset': String(reset / 1000) });
        if (used >= perWindow) { x.refused++; return say({}, 429, headers()); }
        used++;
        const { screenName } = JSON.parse(url.searchParams.get('variables'));
        x.lookups.push(screenName);
        return say({ data: { user_result_by_screen_name: { result: { rest_id: idOf(screenName), about_profile: { source: `${countryOf(screenName)} App Store`, account_based_in: countryOf(screenName) } } } } }, 200, headers());
      }
      if (is('friendships/lookup')) { const h = url.searchParams.get('screen_name'); return say([{ id_str: idOf(h), connections: [x.follows.has(h) ? 'following' : 'none'] }]); }
      if (is('mutes/users/create')) { x.mutes.push(new URLSearchParams(body).get('screen_name')); return say({}, q.headers.origin === 'https://x.com' ? 200 : 403); }   // as X does
      if (is('/i/api/')) return say({});
      r.writeHead(200, { 'content-type': 'text/html', 'set-cookie': ['ct0=abc; Path=/; Secure; Max-Age=99999', 'twid=u%3D42; Path=/; Secure; Max-Age=99999'] });
      r.end(PAGE);
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));

  let offline = false;
  const open = new Set(), proxy = http.createServer((q, r) => { r.writeHead(502); r.end(); });
  proxy.on('connect', (q, socket) => {
    socket.on('error', () => {}).on('close', () => open.delete(socket));
    if (offline || !/^((api\.)?x\.com|x-posed-cache\.xaitax\.workers\.dev):443$/.test(q.url)) return socket.destroy();
    open.add(socket);
    const inner = net.connect(server.address().port, '127.0.0.1', () => { socket.write('HTTP/1.1 200 OK\r\n\r\n'); inner.pipe(socket); socket.pipe(inner); });
    inner.on('error', () => socket.destroy());
    socket.on('close', () => inner.destroy());
  });
  await new Promise(r => proxy.listen(0, '127.0.0.1', r));
  x.cut = on => { offline = on; if (on) for (const s of open) s.destroy(); };
  x.firefox = { ca: certs.ca, prefs: {
    'network.proxy.type': 1, 'network.proxy.ssl': '127.0.0.1', 'network.proxy.ssl_port': proxy.address().port,
    'network.stricttransportsecurity.preloadlist': false, 'security.cert_pinning.enforcement_level': 0,
  } };
  return x;
}
module.exports = { pretendX, countryOf };
