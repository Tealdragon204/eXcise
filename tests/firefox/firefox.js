'use strict';
// Starts an invisible Firefox with an empty profile of its own and controls it over Marionette, Firefox's test protocol.
const { spawn } = require('node:child_process'), net = require('node:net'), fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const wait = ms => new Promise(r => setTimeout(r, ms));
const FIREFOX = process.env.FIREFOX ?? ['/usr/lib64/firefox/firefox', '/usr/lib/firefox/firefox', '/Applications/Firefox.app/Contents/MacOS/firefox'].find(fs.existsSync) ?? 'firefox';
const ID = require('../../manifest.json').browser_specific_settings.gecko.id;

// A folder that is gone when the tests end: each profile takes some 40 MB.
const temporary = [];
process.on('exit', () => temporary.forEach(dir => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 })));
function tempDir(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `excise-${name}-`));
  temporary.push(dir);
  return dir;
}

function writePrefs(profile, prefs) {
  const all = {
    'browser.shell.checkDefaultBrowser': false, 'browser.aboutwelcome.enabled': false, 'browser.startup.page': 0,
    'datareporting.policy.dataSubmissionEnabled': false, 'toolkit.telemetry.enabled': false, 'app.update.enabled': false,
    // LibreWolf logs out of every site when it closes, and asks where to save each file, which an invisible browser cannot.
    'privacy.sanitize.sanitizeOnShutdown': false, 'browser.download.useDownloadDir': true,
    // Temporary add-ons go when Firefox closes; this keeps their data, as it would be with an installed one.
    'extensions.webextensions.keepStorageOnUninstall': true, 'extensions.webextensions.keepUuidOnUninstall': true, ...prefs,
  };
  fs.writeFileSync(path.join(profile, 'user.js'), Object.entries(all).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('\n'));
}

// profile: a folder from an earlier start, to continue with it. ca: a certificate to trust, PEM. start: leave the page open that eXcise shows after installing.
async function startFirefox({ profile = tempDir('firefox'), prefs = {}, ca, browser = FIREFOX, start = false } = {}) {
  const isNew = !fs.existsSync(path.join(profile, 'prefs.js'));
  const port = 20_000 + Math.floor(Math.random() * 9000);
  writePrefs(profile, { 'marionette.port': port, ...prefs });
  const firefox = spawn(browser, ['--headless', '--no-remote', '--marionette', '--remote-allow-system-access', '--profile', profile], { stdio: 'ignore', env: { ...process.env, HOME: profile, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' } });

  let socket;
  for (let i = 0; i < 100 && !socket; i++) {
    await wait(200);
    socket = await new Promise(r => { const s = net.connect(port, '127.0.0.1', () => r(s)); s.on('error', () => r(null)); });
  }
  if (!socket) { firefox.kill('SIGKILL'); throw new Error('Firefox did not start. Set FIREFOX to its path.'); }
  let received = Buffer.alloc(0), last = 0;
  const waiting = new Map();
  socket.on('data', d => {   // messages look like 12:[1,3,null,{}]
    received = Buffer.concat([received, d]);
    for (let colon; (colon = received.indexOf(':')) > 0;) {
      const end = colon + 1 + Number(received.subarray(0, colon));
      if (received.length < end) return;
      const [, id, error, result] = [].concat(JSON.parse(received.subarray(colon + 1, end)));
      received = received.subarray(end);
      const [done, failed] = waiting.get(id) ?? [];
      waiting.delete(id);
      if (error) failed?.(new Error(error.message)); else done?.(result);
    }
  });
  const send = (name, params = {}) => new Promise((done, failed) => {
    waiting.set(++last, [done, failed]);
    const message = JSON.stringify([0, last, name, params]);
    socket.write(`${Buffer.byteLength(message)}:${message}`);
  });
  const run = context => async (f, ...args) => {
    await send('Marionette:SetContext', { value: context });
    const { value } = await send('WebDriver:ExecuteAsyncScript', {
      script: `const done = arguments[arguments.length - 1]; (async () => (${f})(...[...arguments].slice(0, -1)))().then(ok => done({ ok }), e => done({ error: String(e) }));`,
      args, sandbox: context === 'chrome' ? 'system' : null,
    });
    if (value.error) throw new Error(value.error);
    return value.ok;
  };
  await send('WebDriver:NewSession', { capabilities: {} });
  await send('WebDriver:SetTimeouts', { script: 60_000, pageLoad: 30_000 });

  const f = {
    profile, page: run('content'), browser: run('chrome'),
    async open(url) { await send('Marionette:SetContext', { value: 'content' }); await send('WebDriver:Navigate', { url }); },
    async click(selector) {
      await send('Marionette:SetContext', { value: 'content' });
      const { value } = await send('WebDriver:FindElement', { using: 'css selector', value: selector });
      await send('WebDriver:ElementClick', { id: Object.values(value)[0] });
    },
    // The mouse rests in the middle of it, as a person's would. It comes from elsewhere: a move to where the last one ended would not be sent, though a click has moved the mouse since.
    async hover(selector) {
      await send('Marionette:SetContext', { value: 'content' });
      const { value } = await send('WebDriver:FindElement', { using: 'css selector', value: selector });
      await send('WebDriver:PerformActions', { actions: [{ type: 'pointer', id: 'mouse', actions: [{ type: 'pointerMove', x: 1, y: 1 }, { type: 'pointerMove', origin: value, x: 0, y: 0 }] }] });
    },
    // Real key presses, wherever the focus is: 'Tab', 'Enter', 'Alt+w', or text to type.
    async keys(...keys) {
      const CODES = { Tab: '\uE004', Enter: '\uE007', Escape: '\uE00C', Space: ' ', Backspace: '\uE003', PageDown: '\uE00F', End: '\uE010', Home: '\uE011', Left: '\uE012', Up: '\uE013', Right: '\uE014', Down: '\uE015', Shift: '\uE008', Ctrl: '\uE009', Alt: '\uE00A' };
      await send('Marionette:SetContext', { value: 'content' });
      const press = key => { const all = /^\w+(\+\w+)+$/.test(key) ? key.split('+') : CODES[key] ? [key] : null; const one = k => CODES[k] ?? k; return all ? [...all.map(k => ({ type: 'keyDown', value: one(k) })), ...all.toReversed().map(k => ({ type: 'keyUp', value: one(k) }))] : [...key].flatMap(c => [{ type: 'keyDown', value: c }, { type: 'keyUp', value: c }]); };
      await send('WebDriver:PerformActions', { actions: [{ type: 'key', id: 'keys', actions: keys.flatMap(press) }] });
    },
    // A shortcut of Firefox or an add-on, pressed in the browser's window: keys() reaches only the page.
    shortcut: (modifier, letter) => f.browser((modifier, letter) => {
      const w = Services.wm.getMostRecentWindow('navigator:browser'), tip = Cc['@mozilla.org/text-input-processor;1'].createInstance(Ci.nsITextInputProcessor);
      if (!tip.beginInputTransactionForTests(w)) throw new Error('no keyboard');
      const mod = new w.KeyboardEvent('', { key: modifier, code: modifier + 'Left', keyCode: w.KeyboardEvent['DOM_VK_' + modifier.toUpperCase()] }), key = new w.KeyboardEvent('', { key: letter, code: 'Key' + letter.toUpperCase(), keyCode: letter.toUpperCase().charCodeAt(0) });
      tip.keydown(mod); tip.keydown(key); tip.keyup(key); tip.keyup(mod);
    }, modifier, letter),
    // The size of the page's part of the window. A phone is about 390 wide, narrower than Firefox lets a window be, so the page gets a strip of it.
    async size(width, height = 900) {
      await f.browser((width, height) => {
        const w = Services.wm.getMostRecentWindow('navigator:browser'), box = w.document.getElementById('tabbrowser-tabbox');
        w.resizeTo(Math.max(width, 700), height + 200);
        w.document.documentElement.style.setProperty('--page-width', width + 'px');
        for (const b of w.gBrowser.browsers) { b.style.maxWidth = b.style.minWidth = width + 'px'; b.style.maxHeight = b.style.minHeight = height + 'px'; }
      }, width, height);
      await wait(200);
    },
    // Dark or light, for pages that follow the system's choice. LibreWolf tells pages "light" whatever it is (resistFingerprinting).
    dark: on => f.browser(on => { Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override', on ? 0 : 1); }, on),
    // Loads the add-on again from the folder, as after a change.
    async reload() { await send('Marionette:SetContext', { value: 'chrome' }); await send('Addon:Install', { path: path.join(__dirname, '../..'), temporary: true }); },
    // A picture as PNG, base64: of one thing, or of what the window shows.
    async shot(selector, full = false) {
      await send('Marionette:SetContext', { value: 'content' });
      const id = selector && Object.values((await send('WebDriver:FindElement', { using: 'css selector', value: selector })).value)[0];
      return (await send('WebDriver:TakeScreenshot', { ...(id && { id }), full, hash: false })).value;
    },
    // Right-clicks the middle of it like a person, and tells what Firefox's own menu is about, or null if that stayed closed.
    async rightClick(selector) {
      await send('Marionette:SetContext', { value: 'content' });
      const { value } = await send('WebDriver:FindElement', { using: 'css selector', value: selector });
      await send('WebDriver:PerformActions', { actions: [{ type: 'pointer', id: 'mouse', actions: [{ type: 'pointerMove', origin: value, x: 0, y: 0 }, { type: 'pointerDown', button: 2 }, { type: 'pointerUp', button: 2 }] }] });
      await wait(500);
      return f.browser(() => {
        const w = Services.wm.getMostRecentWindow('navigator:browser'), menu = w.document.getElementById('contentAreaContextMenu'), about = w.gContextMenu && { image: w.gContextMenu.onImage, link: w.gContextMenu.onLink, url: w.gContextMenu.mediaURL };
        menu.hidePopup();
        return about ?? null;
      });
    },
    // Right-clicks and chooses an entry of Firefox's own menu by its text.
    async chooseInMenu(selector, text) {
      await send('Marionette:SetContext', { value: 'content' });
      const { value } = await send('WebDriver:FindElement', { using: 'css selector', value: selector });
      await send('WebDriver:PerformActions', { actions: [{ type: 'pointer', id: 'mouse', actions: [{ type: 'pointerMove', origin: value, x: 0, y: 0 }, { type: 'pointerDown', button: 2 }, { type: 'pointerUp', button: 2 }] }] });
      await wait(500);
      await f.browser(text => {
        const menu = Services.wm.getMostRecentWindow('navigator:browser').document.getElementById('contentAreaContextMenu'), all = [...menu.querySelectorAll('menuitem')].filter(i => !i.hidden), item = all.find(i => i.getAttribute('label') === text);
        if (!item) { menu.hidePopup(); throw new Error(`not in the menu (${menu.state}): ${all.map(i => i.getAttribute('label'))}`); }
        menu.activateItem(item);
      }, text);
    },
    // Goes to another tab, or a new one, and returns the one it left.
    async tab(handle) {
      await send('Marionette:SetContext', { value: 'content' });
      const left = (await send('WebDriver:GetWindowHandle')).value;
      await send('WebDriver:SwitchToWindow', { handle: handle ?? (await send('WebDriver:NewWindow', { type: 'tab' })).handle, focus: true });
      return left;
    },
    async openSettings() {
      const host = await f.browser(id => WebExtensionPolicy.getByID(id).mozExtensionHostname, ID);
      await f.open(`moz-extension://${host}/src/options/index.html`);
      for (let i = 0; i < 100 && !await f.page(() => !!document.querySelector('#status dd')); i++) await wait(100);   // drawn last
    },
    // Sends the background a message from the settings page, which this opens.
    async ask(message) {
      await f.openSettings();
      return JSON.parse(await f.page(async m => { const w = window.wrappedJSObject ?? window; return JSON.stringify(await w.browser.runtime.sendMessage(w.JSON.parse(m))) ?? 'null'; }, JSON.stringify(message)));
    },
    // Answers Firefox's own question about permissions. Returns its text.
    answerPrompt: yes => f.browser(async yes => {
      const w = Services.wm.getMostRecentWindow('navigator:browser');
      for (let i = 0; i < 40; i++) {
        const box = w.document.querySelector('#notification-popup popupnotification');
        if (box && w.PopupNotifications.panel.state === 'open') { const text = box.textContent; box[yes ? 'button' : 'secondaryButton'].click(); return text; }
        await new Promise(r => w.setTimeout(r, 50));
      }
      throw new Error('Firefox did not ask');
    }, yes),
    async stop() {
      await send('Marionette:SetContext', { value: 'chrome' });
      await Promise.race([send('Marionette:Quit', { flags: ['eForceQuit'] }), wait(4000)]);
      await wait(300);
      firefox.kill('SIGKILL');
    },
  };
  if (ca) await f.browser(b64 => { Cc['@mozilla.org/security/x509certdb;1'].getService(Ci.nsIX509CertDB).addCertFromBase64(b64, 'C,,'); }, ca.replace(/-----.*-----|\s/g, ''));
  await send('Marionette:SetContext', { value: 'chrome' });
  await send('Addon:Install', { path: path.join(__dirname, '../..'), temporary: true });
  if (isNew && !start) await f.browser(async () => {
    const w = Services.wm.getMostRecentWindow('navigator:browser');
    for (let i = 0; i < 100; i++) {
      const tab = w.gBrowser.tabs.find(t => t.linkedBrowser.currentURI.spec.endsWith('/src/start/index.html'));
      if (tab) return w.gBrowser.removeTab(tab);
      await new Promise(r => w.setTimeout(r, 100));
    }
    throw new Error('eXcise did not open its first page');
  });
  return f;
}
module.exports = { startFirefox, writePrefs, tempDir, wait };
