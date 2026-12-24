'use strict';
const test = require('node:test'), assert = require('node:assert'), { addUpdate, newer } = require('../tools/release');

test('a release is added to the list that installed copies read, once', () => {
  assert.deepEqual([newer('2.8.0', '2.7.9'), newer('2.7.10', '2.7.9'), newer('2.7.9', '2.7.9'), newer('2.7', '2.7.1')], [true, true, false, false]);
  let list = { addons: { a: { updates: [] } } };
  list = addUpdate(list, 'a', '1.0.1', Buffer.from('one'), '142.0'); list = addUpdate(list, 'a', '1.0.2', Buffer.from('two'), '142.0'); list = addUpdate(list, 'a', '1.0.2', Buffer.from('two again'), '142.0');
  assert.deepEqual(list.addons.a.updates.map(u => u.version), ['1.0.1', '1.0.2']);
  assert.match(list.addons.a.updates[1].update_hash, /^sha256:[0-9a-f]{64}$/);
  assert.match(list.addons.a.updates[1].update_link, /^https:.*excise-1\.0\.2\.xpi$/);
});
