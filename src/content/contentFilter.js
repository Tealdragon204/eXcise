'use strict';

// ── Content Filter ────────────────────────────────────────────────
// Two independent filters that both read tweet content directly from
// the DOM (no API calls):
//   1. Keyword blocking — substring/regex match on tweet text.
//   2. NSFW detection   — nsfwjs image classification, lazy-loaded
//      only when settings.nsfwDetection === true (model is ~25MB).
//
// Hiding/blurring is applied via a dedicated stylesheet keyed on the
// data-xopt-cf attribute so it composes with — rather than clobbers —
// the inline styles regionFilter sets on the same cellInnerDiv.

let _cfSettings = {};
let _cfKeywordRegexes = [];

const _CF_STYLE_ID = 'xopt-content-filter';

// ── Coordination stylesheet ───────────────────────────────────────

function _cfEnsureStyle() {
  if (document.getElementById(_CF_STYLE_ID)) return;
  const s = document.createElement('style');
  s.id = _CF_STYLE_ID;
  s.textContent = `
    [data-xopt-cf="hide"] { display:none!important }
    [data-xopt-cf="blur"] { opacity:0.18!important; filter:grayscale(1)!important }
    [data-xopt-nsfw] { filter:blur(28px)!important; transition:filter 0.15s }
    [data-xopt-nsfw]:hover { filter:blur(28px)!important }
    [data-xopt-nsfw-revealed] { filter:none!important }
  `;
  document.head.appendChild(s);
}

// ── Keyword compilation ───────────────────────────────────────────
// A keyword wrapped in /slashes/ is treated as a regex; otherwise it's
// a case-insensitive substring match.

function _escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compileKeywords(list) {
  return (list || []).map(k => {
    const m = k.match(/^\/(.+)\/([a-z]*)$/);
    if (m) {
      try { return new RegExp(m[1], m[2].includes('i') ? m[2] : m[2] + 'i'); }
      catch { return null; }
    }
    return new RegExp(_escapeRegExp(k), 'i');
  }).filter(Boolean);
}

// ── Keyword filtering ─────────────────────────────────────────────

function _cfTweetText(article) {
  // All tweetText nodes inside the article (main + quoted). // VERIFY SELECTOR
  return [...article.querySelectorAll('[data-testid="tweetText"]')]
    .map(n => n.textContent)
    .join(' ');
}

function _cfMatchesKeyword(text) {
  if (!text) return false;
  return _cfKeywordRegexes.some(re => re.test(text));
}

function _cfApply(article, mode) {
  // mode: 'hide' | 'blur' | null (clear)
  const cell = article.closest('[data-testid="cellInnerDiv"]') || article;
  if (mode) cell.setAttribute('data-xopt-cf', mode);
  else cell.removeAttribute('data-xopt-cf');
}

function _cfScanKeywords() {
  if (!_cfKeywordRegexes.length) return;
  document.querySelectorAll('article[data-testid="tweet"]:not([data-xopt-cf-done])').forEach(article => {
    article.dataset.xoptCfDone = '1';
    if (_cfMatchesKeyword(_cfTweetText(article))) {
      _cfApply(article, _cfSettings.keywordAction === 'blur' ? 'blur' : 'hide');
    }
  });
}

// ── NSFW detection (lazy) ─────────────────────────────────────────

let _nsfwModel = null;
let _nsfwLoading = null;   // in-flight load promise (de-dupes concurrent loads)
let _nsfwUnavailable = false; // bundled assets missing — stop trying

const NSFW_CLASSES = ['Porn', 'Hentai', 'Sexy'];

// Evaluate a bundled UMD library in the content-script world. Fetching
// an extension-packaged resource is a local read, not a network fetch,
// so it satisfies the "no external runtime fetches" rule. The UMD
// wrapper attaches its export (tf / nsfwjs) to the window global.
async function _loadBundledLib(path) {
  const code = await (await fetch(browser.runtime.getURL(path))).text();
  new Function(code).call(window);
}

async function _ensureNsfwModel() {
  if (_nsfwModel) return _nsfwModel;
  if (_nsfwUnavailable) return null;
  if (_nsfwLoading) return _nsfwLoading;

  _nsfwLoading = (async () => {
    try {
      if (!window.tf)     await _loadBundledLib('src/assets/tfjs/tf.min.js');
      if (!window.nsfwjs) await _loadBundledLib('src/assets/nsfwjs.js');
      _nsfwModel = await window.nsfwjs.load(browser.runtime.getURL('src/assets/models/nsfw/'));
      dbg('nsfwjs model loaded');
      return _nsfwModel;
    } catch (e) {
      _nsfwUnavailable = true;
      dbg('nsfwjs unavailable — bundle tfjs/nsfwjs/model into src/assets to enable:', e);
      return null;
    } finally {
      _nsfwLoading = null;
    }
  })();
  return _nsfwLoading;
}

function _nsfwScore(predictions) {
  // Highest probability across the NSFW-relevant classes.
  return predictions
    .filter(p => NSFW_CLASSES.includes(p.className))
    .reduce((max, p) => Math.max(max, p.probability), 0);
}

function _revealOnClick(el) {
  el.style.cursor = 'pointer';
  el.title = 'Hidden by NSFW filter — click to reveal';
  el.addEventListener('click', function reveal(e) {
    e.stopPropagation();
    e.preventDefault();
    el.removeAttribute('data-xopt-nsfw');
    el.setAttribute('data-xopt-nsfw-revealed', '1');
    el.removeEventListener('click', reveal, true);
  }, true);
}

async function _cfClassifyImage(img) {
  const model = await _ensureNsfwModel();
  if (!model) return;
  try {
    const score = _nsfwScore(await model.classify(img));
    if (score < _cfSettings.nsfwThreshold) return;

    const container = img.closest('[data-testid="tweetPhoto"]') || img; // VERIFY SELECTOR
    if (_cfSettings.nsfwAction === 'hide') {
      const article = img.closest('article[data-testid="tweet"]');
      if (article) _cfApply(article, 'hide');
    } else {
      container.setAttribute('data-xopt-nsfw', '1');
      _revealOnClick(container);
    }
  } catch (e) {
    // Cross-origin/tainted canvas or transient TF error — skip this image.
    dbg('NSFW classify skipped:', e);
  }
}

function _cfScanNsfw() {
  if (!_cfSettings.nsfwDetection) return;
  // Only photos inside tweets; mark each img so it's classified once. // VERIFY SELECTOR
  document.querySelectorAll('[data-testid="tweetPhoto"] img:not([data-xopt-nsfw-done])').forEach(img => {
    img.dataset.xoptNsfwDone = '1';
    if (img.complete && img.naturalWidth) _cfClassifyImage(img);
    else img.addEventListener('load', () => _cfClassifyImage(img), { once: true });
  });
}

// ── Observer callback + lifecycle ─────────────────────────────────

function _cfCallback() {
  _cfScanKeywords();
  _cfScanNsfw();
}

function _cfClearState() {
  document.querySelectorAll('[data-xopt-cf-done]').forEach(a => delete a.dataset.xoptCfDone);
  document.querySelectorAll('[data-xopt-cf]').forEach(c => c.removeAttribute('data-xopt-cf'));
}

function cfInit(settings) {
  _cfSettings = settings;
  _cfKeywordRegexes = compileKeywords(settings.blockedKeywords);
  _cfEnsureStyle();
  registerObserverCallback(_cfCallback);
  _cfCallback();
}

function cfUpdateSettings(settings) {
  _cfSettings = settings;
  _cfKeywordRegexes = compileKeywords(settings.blockedKeywords);
  // Keyword set or action may have changed — re-evaluate every tweet.
  _cfClearState();
  _cfCallback();
}
