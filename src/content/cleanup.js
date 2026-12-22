'use strict';

// Optional tidying of X's page. The sidebar is a stack of cards under [aria-label="Trending"].
// Labels are X's English ones; checked on live X 2026-12-22.

const CARD = '[data-testid="sidebarColumn"] [aria-label="Trending"] > div > div';
const off = t => `[data-testid="${t}"]`;

const CLEANUP_CSS = {
  hideWhatsHappening:    `${CARD}:has(h1, h2):not(:has(form, nav, aside))`,
  hideWhoToFollow:       `${CARD}:has(aside[aria-label="Who to follow"])`,
  hidePremiumUpsell:     `${CARD}:has(aside[aria-label="Subscribe to Premium"])`,
  hideForYouTab:         `[aria-label="Home timeline"] [role="tablist"] > :first-child:has([role="tab"])`,
  hideExploreButton:     off('AppTabBar_Explore_Link'),
  hideComposeArea:       `${off('SideNav_NewTweet_Button')}, [data-testid="primaryColumn"] [aria-label="Home timeline"] div:has(> div ${off('tweetTextarea_0')}):has(${off('toolBar')})`,
  hideNotificationBadge: `${off('AppTabBar_Notifications_Link')} [aria-live]`,
  hideEngagementCounts:  ['like', 'unlike', 'retweet', 'unretweet', 'reply', 'bookmark', 'removeBookmark'].map(t => `${off(t)} ${off('app-text-transition-container')}`).join(', '),
};
const DISABLE = {
  disableLikes: ['like', 'unlike'], disableRetweets: ['retweet', 'unretweet'],
  disableComments: ['reply'], disableBookmarks: ['bookmark', 'removeBookmark'],
};

function cleanupCss(c) {
  const hide = Object.keys(CLEANUP_CSS).filter(k => c[k]).map(k => `${CLEANUP_CSS[k]} { display: none !important; }`);
  const dead = Object.keys(DISABLE).filter(k => c[k]).map(k => `${DISABLE[k].map(off).join(', ')} { pointer-events: none !important; opacity: .35 !important; }`);
  // Posts fade in slowly, so endless scrolling is less rewarding.
  const slow = c.scrollFriction ? ['@keyframes xopt-fade { from, 35% { opacity: 0; } }', 'article[data-testid="tweet"] { animation: xopt-fade 1s; }'] : [];
  return [...hide, ...dead, ...slow].join('\n');
}

let cleanupStyle = null;
function cleanUp({ enabled, cleanup }) {
  if (!cleanupStyle) { cleanupStyle = document.createElement('style'); document.head.append(cleanupStyle); }
  const css = enabled ? cleanupCss(cleanup) : '';
  if (cleanupStyle.textContent !== css) cleanupStyle.textContent = css;
  if (!enabled) return;
  if (cleanup.hideNotificationBadge && /^\(\d+\+?\)\s/.test(document.title)) document.title = document.title.replace(/^\(\d+\+?\)\s*/, '');
  if (cleanup.hideForYouTab && location.pathname === '/home') {
    const [forYou, followingTab] = document.querySelectorAll('[aria-label="Home timeline"] [role="tablist"] [role="tab"]');
    if (followingTab && forYou.getAttribute('aria-selected') === 'true') followingTab.click();
  }
}
