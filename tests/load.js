'use strict';
// The extension's files are plain scripts sharing one global scope, so tests load them the same way.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');

module.exports = function load(files, names, globals = {}) {
  const ctx = vm.createContext({ console, ...globals });
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(__dirname, '../src', f), 'utf8'), ctx, { filename: f });
  return vm.runInContext(`({${names.join(',')}})`, ctx);
};
