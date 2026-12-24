'use strict';
const test = require('node:test'), assert = require('node:assert'), { allowed } = require('../tools/browser');

test("Claude's browser opens public pages of X and nothing else", () => {
  for (const ok of ['https://x.com/home', 'https://x.com/ann/status/1', 'https://twitter.com/ann', 'https://x.com/i/communities/5']) assert.equal(allowed(ok), ok);
  for (const no of ['https://example.com/', 'http://x.com/home', 'https://x.com.example.com/', 'https://evil-x.com/', 'file:///etc/passwd', 'https://x.com/messages', 'https://x.com/messages/1-2', 'https://x.com/i/chat', 'https://x.com/settings/account', 'https://x.com/compose/post', 'https://x.com/logout', 'about:config'])
    assert.throws(() => allowed(no), no);
});
