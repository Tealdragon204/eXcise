'use strict';

// ── Feed Optimizer ────────────────────────────────────────────────
// CSS-based DOM hiding, engagement suppression, scroll friction,
// and title badge patch. Reads from the shared _settings global.

const _FO_STYLE_ID    = 'xopt-feed-optimizer';
const _FO_FRICTION_ID = 'xopt-friction';

let _foSettings = {};
let _foTitleInterval  = null;
let _foFrictionActive = false;
// WeakSet so GC'd tweet nodes don't leak memory
const _foFrictionSeen = new WeakSet();

// ── CSS builder ───────────────────────────────────────────────────

function buildStylesheet(settings) {
  const r = [];

  // ── Sidebar widgets ───────────────────────────────────────────
  if (settings.hideWhatsHappening) {
    // "What's happening" / Trending section in the right sidebar
    r.push(
      `[data-testid="sidebarColumn"] [aria-label="Timeline: Trending now"] { display:none!important }`, // VERIFY SELECTOR
      `[data-testid="sidebarColumn"] [data-testid="trend"] { display:none!important }` // VERIFY SELECTOR
    );
  }

  if (settings.hideWhoToFollow) {
    r.push(`[data-testid="sidebarColumn"] [aria-label="Who to follow"] { display:none!important }`); // VERIFY SELECTOR
  }

  if (settings.hidePremiumUpsell) {
    // Premium subscription upsell widgets in sidebar and feed
    r.push(
      `[data-testid="sidebarColumn"] a[href="/i/premium_sign_up"] { display:none!important }`, // VERIFY SELECTOR
      `[data-testid="sidebarColumn"] a[href="/i/verified_get_verified"] { display:none!important }`, // VERIFY SELECTOR
      `[data-testid="subscribeSuperFollowButton"] { display:none!important }` // VERIFY SELECTOR
    );
  }

  // ── Nav bar ───────────────────────────────────────────────────
  if (settings.hideForYouTab) {
    // "For you" is always the first tab in the home timeline tablist
    r.push(`[aria-label="Home timeline"] [role="tablist"] [role="tab"]:first-of-type { display:none!important }`); // VERIFY SELECTOR
  }

  if (settings.hideExploreButton) {
    r.push(`[data-testid="AppTabBar_Explore_Link"] { display:none!important }`); // VERIFY SELECTOR
  }

  if (settings.hideComposeArea) {
    // Floating compose button in the left nav + inline compose box in feed
    r.push(
      `[data-testid="SideNav_NewTweet_Button"] { display:none!important }`, // VERIFY SELECTOR
      `[data-testid="primaryColumn"] [data-testid="tweetTextarea_0"] { display:none!important }` // VERIFY SELECTOR
    );
  }

  if (settings.hideNotificationBadge) {
    r.push(`[data-testid="AppTabBar_Notifications_Link"] [data-testid="badge"] { display:none!important }`); // VERIFY SELECTOR
  }

  // ── Engagement suppression ────────────────────────────────────
  if (settings.disableLikes) {
    r.push(
      `[data-testid="like"]   { pointer-events:none!important; opacity:0.35!important }`,
      `[data-testid="unlike"] { pointer-events:none!important; opacity:0.35!important }`
    );
  }

  if (settings.disableRetweets) {
    r.push(
      `[data-testid="retweet"]   { pointer-events:none!important; opacity:0.35!important }`,
      `[data-testid="unretweet"] { pointer-events:none!important; opacity:0.35!important }`
    );
  }

  if (settings.disableComments) {
    r.push(`[data-testid="reply"] { pointer-events:none!important; opacity:0.35!important }`);
  }

  if (settings.disableBookmarks) {
    r.push(`[data-testid="bookmark"] { pointer-events:none!important; opacity:0.35!important }`);
  }

  if (settings.hideEngagementCounts) {
    // Counts sit inside a nested span inside each action button
    r.push(
      `[data-testid="like"]      span[data-testid="app-text-transition-container"],` + // VERIFY SELECTOR
      `[data-testid="unlike"]    span[data-testid="app-text-transition-container"],` +
      `[data-testid="retweet"]   span[data-testid="app-text-transition-container"],` +
      `[data-testid="unretweet"] span[data-testid="app-text-transition-container"],` +
      `[data-testid="reply"]     span[data-testid="app-text-transition-container"],` +
      `[data-testid="bookmark"]  span[data-testid="app-text-transition-container"]` +
      ` { display:none!important }`
    );
  }

  return r.join('\n');
}

// ── Style injection ───────────────────────────────────────────────

function _foInjectStyle() {
  const css = buildStylesheet(_foSettings);
  let el = document.getElementById(_FO_STYLE_ID);

  if (!css) {
    el?.remove();
    return;
  }

  if (!el) {
    el = document.createElement('style');
    el.id = _FO_STYLE_ID;
    document.head.appendChild(el);
  }
  el.textContent = css;
}

// ── Title badge patch ─────────────────────────────────────────────
// Twitter prefixes the page title with "(N)" when there are
// unread notifications. Strip it on a 1s interval.

function _foStartTitlePatch() {
  if (_foTitleInterval) return;
  _foTitleInterval = setInterval(() => {
    if (/^\(\d+\+?\)\s/.test(document.title))
      document.title = document.title.replace(/^\(\d+\+?\)\s*/, '');
  }, 1000);
}

function _foStopTitlePatch() {
  clearInterval(_foTitleInterval);
  _foTitleInterval = null;
}

// ── Scroll friction ───────────────────────────────────────────────
// When new tweet articles are inserted below the viewport, briefly
// fade them in to slow mindless infinite-scroll consumption.
// Watches node *insertion* (childList mutations) via the shared
// MutationObserver; does not create a second observer.

function _foEnsureFrictionStyle() {
  if (document.getElementById(_FO_FRICTION_ID)) return;
  const s = document.createElement('style');
  s.id = _FO_FRICTION_ID;
  // Delay opacity so the item is fully laid out before it becomes visible
  s.textContent = `
    .xopt-fn { opacity:0; transition:opacity 0.65s ease 0.35s }
    .xopt-fv { opacity:1 }
  `;
  document.head.appendChild(s);
}

function _foFrictionCallback() {
  if (!_foSettings.scrollFriction) return;
  _foEnsureFrictionStyle();

  const viewportH = window.innerHeight;
  // article[data-testid="tweet"] is the stable tweet container // VERIFY SELECTOR
  document.querySelectorAll('article[data-testid="tweet"]').forEach(el => {
    if (_foFrictionSeen.has(el)) return;
    _foFrictionSeen.add(el);

    const { top } = el.getBoundingClientRect();
    if (top <= viewportH) return; // already visible, no friction

    el.classList.add('xopt-fn');
    // Double rAF ensures the browser has painted the element before
    // the transition starts (avoids instant snap to visible)
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('xopt-fv')));
    setTimeout(() => el.classList.remove('xopt-fn', 'xopt-fv'), 1100);
  });
}

// ── Public API ────────────────────────────────────────────────────

function foInit(settings) {
  _foSettings = settings;
  _foInjectStyle();

  if (settings.hideNotificationBadge) _foStartTitlePatch();

  if (settings.scrollFriction && !_foFrictionActive) {
    registerObserverCallback(_foFrictionCallback);
    _foFrictionActive = true;
  }
}

function foUpdateSettings(settings) {
  _foSettings = settings;
  _foInjectStyle();

  if (settings.hideNotificationBadge) _foStartTitlePatch();
  else _foStopTitlePatch();

  // If friction was off and is now on, register the callback once
  if (settings.scrollFriction && !_foFrictionActive) {
    registerObserverCallback(_foFrictionCallback);
    _foFrictionActive = true;
  }
}
