'use strict';
// Where the tools keep what does not belong in the public repository: Claude's own browser profile, pictures, X's stylesheet.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const HOME = process.env.EXCISE_HOME ?? path.join(os.homedir(), '.local/share/excise-browser');
const folder = (...parts) => { const dir = path.join(HOME, ...parts); fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); return dir; };

const BROWSERS = {
  librewolf: ['/usr/lib/librewolf/librewolf', '/usr/lib64/librewolf/librewolf', '/opt/librewolf/librewolf'],
  firefox: ['/usr/lib/firefox/firefox', '/usr/lib64/firefox/firefox', '/Applications/Firefox.app/Contents/MacOS/firefox'],
};
const program = name => BROWSERS[name].find(fs.existsSync) ?? name;

// X's public stylesheet and fonts, as { address: Buffer }, so that the pretend X looks like the real one. Fetched once, without cookies;
// fresh: again, to see whether X changed its looks. null without a connection the first time: then only the structure is right.
async function xStyle(fresh = false) {
  const dir = folder('x-look'), list = path.join(dir, 'list.json');
  if (fresh || !fs.existsSync(list)) {
    try {
      const get = async url => { const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(20_000) }); if (!r.ok) throw new Error(`${url}: ${r.status}`); return Buffer.from(await r.arrayBuffer()); };
      const css = (await get('https://x.com/X')).toString().match(/https:\/\/abs\.twimg\.com\/x-web\/[^"' ]+\.css/)[0], sheet = await get(css);
      const fonts = [...new Set([...sheet.toString().matchAll(/url\((https:\/\/abs\.twimg\.com\/[^)]+\.woff2)\)/g)].map(m => m[1]))];
      const files = {};
      for (const url of [css, ...fonts]) { files[url] = path.basename(url); fs.writeFileSync(path.join(dir, files[url]), url === css ? sheet : await get(url)); }
      fs.writeFileSync(list, JSON.stringify({ from: new Date().toISOString(), files }, null, 1));
    } catch (e) { console.error(`X's stylesheet could not be fetched (${e.message}).`); if (!fs.existsSync(list)) return null; }
  }
  return Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(list, 'utf8')).files).map(([url, name]) => [url, fs.readFileSync(path.join(dir, name))]));
}
module.exports = { HOME, folder, BROWSERS, program, xStyle };
