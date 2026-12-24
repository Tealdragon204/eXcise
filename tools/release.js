'use strict';
// A new version for everybody who has eXcise, signed by Mozilla without anyone at its website:
//   node tools/release.js 2.8.0        tests in LibreWolf and Firefox on both sites, Mozilla's checker, signing, beta/ and updates.json, a commit
//   node tools/release.js 2.8.0 --dry  the same up to the checker; changes nothing
// Afterwards push. Every copy asks updates.json in this repository once a day and updates itself.
// Needs, once: a key from addons.mozilla.org (Tools, Manage API Keys) in ~/.config/excise/mozilla-key.json, as { "key": "user:…", "secret": "…" },
// readable only by the user, and npm (or WEB_EXT, the path of web-ext). The key can publish under the user's name: never print it, never put it here.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto'), { spawnSync } = require('node:child_process'), { BROWSERS } = require('./home');
const ROOT = path.join(__dirname, '..'), at = (...p) => path.join(ROOT, ...p), KEY = process.env.EXCISE_KEY ?? path.join(os.homedir(), '.config/excise/mozilla-key.json'), NOT_PACKED = ['tests', 'docs', 'tools', 'beta', 'CLAUDE.md', 'README.md', 'updates.json', 'web-ext-artifacts'];

function run(what, command, args, env = {}) {
  console.log(what);
  const r = spawnSync(command, args, { cwd: ROOT, encoding: 'utf8', env: { ...process.env, ...env }, maxBuffer: 1e8 });
  if (r.status !== 0) throw new Error(`${what}: did not work\n${`${r.stdout}\n${r.stderr}`.trim().split('\n').slice(-25).join('\n')}`);
  return r.stdout;
}
const newer = (a, b) => { const [x, y] = [a, b].map(v => v.split('.').map(Number)); for (let i = 0; i < 4; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0); return false; };

// The list that installed copies read: the newest version last, each with its hash.
function addUpdate(list, id, version, file, min) {
  const updates = (list.addons[id] ??= { updates: [] }).updates.filter(u => u.version !== version);
  updates.push({ version, update_link: `https://raw.githubusercontent.com/Tealdragon204/eXcise/main/beta/excise-${version}.xpi`, update_hash: `sha256:${crypto.createHash('sha256').update(file).digest('hex')}`, applications: { gecko: { strict_min_version: min } } });
  list.addons[id].updates = updates;
  return list;
}

function release(version, dry) {
  const manifest = JSON.parse(fs.readFileSync(at('manifest.json'), 'utf8')), { id, strict_min_version: min } = manifest.browser_specific_settings.gecko;
  if (!/^\d+\.\d+\.\d+$/.test(version ?? '') || !newer(version, manifest.version)) throw new Error(`A version above ${manifest.version}, please. Mozilla signs each number once.`);
  if (run('Looking for changes that are not committed', 'git', ['status', '--porcelain']).trim()) throw new Error('Commit first: what is signed must be what is in the repository.');
  if (!dry && !fs.existsSync(KEY)) throw new Error(`Mozilla's key is missing: ${KEY}`);
  if (!dry && fs.statSync(KEY).mode & 0o077) throw new Error(`Others can read ${KEY}. chmod 600 it.`);
  const webExt = (...args) => process.env.WEB_EXT ? [process.env.WEB_EXT, args] : ['npx', ['--yes', 'web-ext@10.10.0', ...args]], ignore = ['--ignore-files', ...NOT_PACKED];
  if (!process.env.EXCISE_SKIP_TESTS) {
    run('Tests', process.execPath, ['--test']);
    for (const browser of ['librewolf', 'firefox']) for (const SITE of ['new', 'old']) run(`Tests in ${browser}, ${SITE} X`, process.execPath, ['tests/firefox/run.js'], { SITE, FIREFOX: BROWSERS[browser].find(fs.existsSync) ?? browser });
  }
  run("Mozilla's checker", ...webExt('lint', '--self-hosted', '--warnings-as-errors', ...ignore));
  if (dry) return console.log('All good. Nothing was signed or changed.');

  const before = fs.readFileSync(at('manifest.json'), 'utf8'), out = fs.mkdtempSync(path.join(os.tmpdir(), 'excise-signed-'));
  fs.writeFileSync(at('manifest.json'), before.replace(/("version": ")[^"]+/, `$1${version}`));
  try {
    const { key, secret } = JSON.parse(fs.readFileSync(KEY, 'utf8'));
    run('Signing (Mozilla takes a few minutes)', ...webExt('sign', '--channel', 'unlisted', '--artifacts-dir', out, '--no-input', ...(process.env.EXCISE_AMO ? ['--amo-base-url', process.env.EXCISE_AMO] : []), ...ignore), { WEB_EXT_API_KEY: key, WEB_EXT_API_SECRET: secret });
    const signed = fs.readdirSync(out).find(n => n.endsWith('.xpi'));
    if (!signed) throw new Error('Mozilla sent no file. It may want to look at it by hand; see addons.mozilla.org/developers.');
    const file = fs.readFileSync(path.join(out, signed));
    fs.mkdirSync(at('beta'), { recursive: true });
    fs.writeFileSync(at('beta', `excise-${version}.xpi`), file);
    fs.writeFileSync(at('updates.json'), JSON.stringify(addUpdate(JSON.parse(fs.readFileSync(at('updates.json'), 'utf8')), id, version, file, min), null, 2) + '\n');
  } catch (e) { fs.writeFileSync(at('manifest.json'), before); throw e; }
  finally { fs.rmSync(at('.amo-upload-uuid'), { force: true }); fs.rmSync(out, { recursive: true, force: true }); }
  run('Commit', 'git', ['add', 'manifest.json', 'updates.json', 'beta']); run('Commit', 'git', ['commit', '-m', `release: ${version}`]);
  console.log(`${version} is signed and committed. Push, and every copy has it within a day.`);
}
module.exports = { addUpdate, newer };
if (require.main === module) try { release(process.argv[2], process.argv.includes('--dry')); } catch (e) { console.error(e.message); process.exit(1); }
