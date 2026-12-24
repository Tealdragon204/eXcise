'use strict';

// "Something is wrong here", from the right-click menu or by key: tells the background what is under the mouse, and shows a box for one
// sentence, typed or dictated. The file is saved before that; the sentence is added as it comes, so there is nothing to confirm.

let mouse = { x: 0, y: 0 }, box = null;
for (const t of ['mousemove', 'contextmenu']) addEventListener(t, e => { mouse = { x: e.clientX, y: e.clientY }; }, { capture: true, passive: true });

// The page around the post as bare structure: which boxes there are, with X's own marks, no words, names or addresses in it.
// The signed-in site cannot be seen any other way by whoever repairs eXcise.
function outline(root, max = 60_000) {
  const PLACES = /^\/(home|explore|notifications|messages|i|compose|settings|jobs|search)(?=\/|$)/, lines = [];
  let size = 0;
  (function walk(e, depth) {
    if (size > max || /^(script|style|svg|noscript|link)$/i.test(e.tagName) || (e.localName === 'article' && depth)) return;
    const marks = [...e.attributes].map(({ name, value }) => name === 'href' ? `href=${value.match(PLACES)?.[0] ?? '…'}` : /^(class|role|data-(testid|slot|index|pinned-timeline|engagement-action))$/.test(name) ? `${name}=${value.slice(0, 80)}` : null).filter(Boolean);
    const line = ' '.repeat(depth) + [e.localName, ...marks].join(' ');
    lines.push(line); size += line.length;
    for (const c of e.children) walk(c, depth + 1);
  })(root, 0);
  return lines.join('\n');
}

// X's markup of one post, without anything that runs.
function markupOf(row) {
  const copy = row.cloneNode(true);
  for (const e of copy.querySelectorAll('script, style, iframe, input, textarea')) e.remove();
  for (const e of [copy, ...copy.querySelectorAll('*')]) for (const { name } of [...e.attributes]) if (/^on|^nonce$/i.test(name)) e.removeAttribute(name);
  return copy.outerHTML.slice(0, 300_000);
}

function whatIsHere() {
  const at = document.elementFromPoint(mouse.x, mouse.y), on = at && allPosts().find(a => rowOf(a).contains(at)), id = on && postId(on), row = on && rowOf(on), r = (row ?? document.documentElement).getBoundingClientRect();
  const edge = row ? { left: Math.max(0, r.left - 8), top: Math.max(0, r.top - 8), right: Math.min(innerWidth, r.right + 8), bottom: Math.min(innerHeight, r.bottom + 8) } : { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
  return {
    id: id ?? null, handle: on ? handleOn(on) ?? null : null,
    part: { x: edge.left + scrollX, y: edge.top + scrollY, width: edge.right - edge.left, height: edge.bottom - edge.top },   // what to photograph
    page: {
      site: on ? isNew(on) ? 'new' : 'old' : document.querySelector('[data-testid="primaryColumn"]') ? 'old' : 'new',
      place: here().replace(/^\/(?!home|search|explore|notifications|i\/)\w+/, '/…'), dark: isDark(), width: innerWidth, height: innerHeight, zoom: devicePixelRatio,
      mark: row?.dataset.excise ?? null, labels: on ? [...on.querySelectorAll('.excise-label, .excise-quoted')].map(l => l.textContent) : [], saveButton: !!on?.querySelector('.excise-save'),
      ...(row && { markup: markupOf(row) }), outline: outline(document.body),
    },
  };
}

function closeBox() { box?.host.remove(); box = null; }

function askWhat(name) {
  closeBox();
  const host = document.createElement('div'), root = host.attachShadow({ mode: 'closed' }), dark = isDark();   // closed: X's scripts cannot read what is typed
  const make = (tag, text, more = {}) => Object.assign(document.createElement(tag), { textContent: text, ...more });
  const style = make('style', `
    :host { all: initial; position: fixed; z-index: 100001; left: ${Math.max(8, Math.min(mouse.x, innerWidth - 348))}px; top: ${Math.max(8, Math.min(mouse.y + 12, innerHeight - 150))}px; color-scheme: ${dark ? 'dark' : 'light'}; }
    form { width: min(340px, calc(100vw - 16px)); box-sizing: border-box; padding: 12px 14px; border-radius: 12px; border: 1px solid rgba(128,128,128,.35); background: Canvas; color: CanvasText; box-shadow: 0 2px 16px rgba(0,0,0,.25); font: 14px/1.4 system-ui, sans-serif; }
    input { box-sizing: border-box; width: 100%; margin: 8px 0; padding: 9px 10px; border: 1px solid GrayText; border-radius: 8px; font: inherit; background: Field; color: FieldText; }
    button { padding: 7px 12px; border: 1px solid GrayText; border-radius: 99px; background: none; color: inherit; font: inherit; cursor: pointer; margin-right: 6px; }
    :focus-visible { outline: 2px solid rgb(29,155,240); }`);
  const form = make('form', ''), state = make('div', 'Saved on this computer.', { role: 'status' }), said = make('input', '', { placeholder: 'What is wrong? Say or type it, if you like', ariaLabel: 'What is wrong?', maxLength: 1000 });
  const done = make('button', 'Done', { type: 'submit' }), away = make('button', 'Throw away', { type: 'button' });
  let timer = 0;
  const keep = async () => { clearTimeout(timer); timer = 0; if (await ask({ type: 'said', name, said: said.value }).then(() => true, () => false)) state.textContent = 'Saved, with what you said.'; };
  said.oninput = () => { clearTimeout(timer); timer = setTimeout(keep, 600); };
  form.onsubmit = e => { e.preventDefault(); if (timer) keep(); closeBox(); };
  away.onclick = () => { clearTimeout(timer); ask({ type: 'throwAway', name }); closeBox(); };
  form.append(state, said, done, away);
  root.append(style, form);
  document.body.append(host);
  box = { host, end: () => { if (timer) keep(); closeBox(); }, enter: () => form.requestSubmit() };
  said.focus();
}
// X takes letters typed in here for its keyboard shortcuts, as it cannot see that this is a text field.
for (const t of ['keydown', 'keypress', 'keyup']) addEventListener(t, e => {
  if (!box || e.target !== box.host) return;
  e.stopImmediatePropagation();
  if (t === 'keydown' && e.key === 'Escape') box.end();
}, true);
addEventListener('mousedown', e => { if (box && e.isTrusted && e.target !== box.host) box.end(); }, true);

browser.runtime.onMessage.addListener(m => m.type === 'whatIsHere' ? Promise.resolve(whatIsHere()) : m.type === 'askWhat' ? Promise.resolve(askWhat(m.name)) : undefined);
