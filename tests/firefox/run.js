'use strict';
// XOpt in a real Firefox against a pretend X. Takes a minute and needs Firefox and openssl, so it is not part of `node --test`:
//   node tests/firefox/run.js
const assert = require('node:assert'), { startFirefox, wait } = require('./firefox'), { pretendX, countryOf } = require('./pretend-x');
const people = (n, from) => Array.from({ length: n }, (_, i) => ({ id: String(1000 + from + i), handle: `u${from + i}` }));
const load = f => f.page(() => (window.wrappedJSObject ?? window).load());

async function consent() {
  const f = await startFirefox();
  try {
    const checked = async () => { await wait(300); return f.page(() => document.querySelector('#community').checked); };
    await f.openSettings();
    await f.click('#community');
    assert.match(await f.answerPrompt(false), /website content/i);
    assert.equal(await checked(), false, 'stays off after "no"');
    await f.click('#community'); await f.answerPrompt(true);
    assert.equal(await checked(), true);
    await f.openSettings();
    assert.equal(await checked(), true, 'is remembered');
    assert.deepEqual(await f.page(() => [document.documentElement.scrollWidth <= innerWidth, document.querySelector('#status').innerText.includes('Accounts known')]), [true, true]);
  } finally { await f.stop(); }
}

async function list() {
  const x = await pretendX({ windowMs: 900_000, perWindow: 50 }), f = await startFirefox(x.firefox);
  try {
    await f.ask({ type: 'set', changes: { blocked: { India: 'all' }, community: true } });
    x.posts = [...people(99, 1), { id: '5000', handle: 'u500' }];
    x.follows.add('u3');
    await f.open('https://x.com/home');
    const first = await load(f);
    assert.deepEqual(first.handles.filter(h => countryOf(h) === 'India'), ['u3'], 'only the followed one is left');
    assert.equal(first.handles.length, 68);
    assert.ok(!x.asked.includes('u3'));
    assert.ok(!x.leaked, 'no cookies and no add-on address sent');
    x.posts = people(100, 1000); x.list = 'stalls';
    const stalled = await load(f);
    assert.equal(stalled.handles.length, 100);
    assert.ok(stalled.took < 2500, `${stalled.took} ms with a stalling list`);
    x.posts = people(100, 1);
    const known = await load(f);
    console.log(`  feed of 100 posts: ${known.took} ms once known, ${first.took} ms with the list, ${stalled.took} ms while it stalls`);
  } finally { await f.stop(); }
}

// X closed, the connection lost, Firefox restarted: it goes on, and does nothing twice.
async function unattended() {
  const x = await pretendX({ windowMs: 10_000, perWindow: 20 });
  let f = await startFirefox(x.firefox);
  try {
    await f.ask({ type: 'set', changes: { blocked: { India: 'all' }, autoAction: 'mute' } });
    x.follows.add('u9');
    x.posts = [...people(18, 1), { id: '7777', handle: 'u7000', text: 'White people, are you offended?', replies: 500, likes: 100 }];
    await f.open('https://x.com/home');
    assert.ok(!(await load(f)).handles.includes('u7000'), 'ragebait is gone');
    await wait(4000);
    assert.equal(await f.page(() => document.querySelectorAll('.xopt-label').length), 18);
    assert.ok(await f.page(() => document.querySelectorAll('[data-xopt=hide]').length > 0), 'hidden once the country is known');
    await f.open('about:blank');
    await wait(5000);
    x.cut(true); await wait(4000); x.cut(false);
    await f.stop();
    f = await startFirefox({ ...x.firefox, profile: f.profile });
    for (let i = 0; i < 45 && x.mutes.length < 5; i++) await wait(1000);
    await wait(9000);
    assert.deepEqual([...x.mutes].sort(), ['u12', 'u15', 'u18', 'u3', 'u6'], 'each once, and not the followed u9');
    assert.equal(new Set(x.lookups).size, x.lookups.length, 'nobody looked up twice');
    assert.equal(x.refused, 0);
  } finally { await f.stop(); }
}

(async () => {
  let failed = false;
  await Promise.all(Object.entries({ consent, list, unattended }).map(async ([name, test]) => {
    const start = Date.now();
    try { await test(); console.log(`ok      ${name} (${Math.round((Date.now() - start) / 1000)} s)`); }
    catch (e) { failed = true; console.log(`FAILED  ${name}: ${e.message}`); }
  }));
  process.exit(failed ? 1 : 0);
})();
