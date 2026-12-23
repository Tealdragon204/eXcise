'use strict';

// Optional tidying of X's page. The sidebar is a stack of cards under [aria-label="Trending"].
// Labels are X's English ones; checked on live X 2026-12-22.
// After each: the same on X's rebuilt site, taken from its public pages and scripts, never seen logged in.

const CARD = '[data-testid="sidebarColumn"] [aria-label="Trending"] > div > div';
const off = t => `[data-testid="${t}"]`;

const CLEANUP_CSS = {
  hideWhatsHappening:    `${CARD}:has(h1, h2):not(:has(form, nav, aside)), aside section:has(a[href="/explore"])`,
  hideWhoToFollow:       `${CARD}:has(aside[aria-label="Who to follow"]), aside section:has(a[href^="/i/connect_people"])`,
  hidePremiumUpsell:     `${CARD}:has(aside[aria-label="Subscribe to Premium"]), aside section:has(a[href*="premium_sign_up"])`,
  hideForYouTab:         `[aria-label="Home timeline"] [role="tablist"] > :first-child:has([role="tab"]), [data-pinned-timeline="for-you"]`,
  hideExploreButton:     `${off('AppTabBar_Explore_Link')}, a[href="/explore"]:not(main a, aside a)`,
  hideComposeArea:       `${off('SideNav_NewTweet_Button')}, a[href="/compose/post"]:not(main a), [data-testid="primaryColumn"] [aria-label="Home timeline"] div:has(> div ${off('tweetTextarea_0')}):has(${off('toolBar')})`,
  hideNotificationBadge: `${off('AppTabBar_Notifications_Link')} [aria-live]`,
  hideEngagementCounts:  ['like', 'unlike', 'retweet', 'unretweet', 'reply', 'bookmark', 'removeBookmark'].map(t => `${off(t)} ${off('app-text-transition-container')}`).join(', ') + ', [data-engagement-action] .x-animated-count-visual',
};
const act = a => `[data-engagement-action="${a}"]`;   // the new site
const DISABLE = {
  disableLikes: [off('like'), off('unlike'), act('like')], disableRetweets: [off('retweet'), off('unretweet'), act('retweet')],
  disableComments: [off('reply'), act('reply')], disableBookmarks: [off('bookmark'), off('removeBookmark'), act('bookmark')],
};

function cleanupCss(c) {
  const hide = Object.keys(CLEANUP_CSS).filter(k => c[k]).map(k => `${CLEANUP_CSS[k]} { display: none !important; }`);
  const dead = Object.keys(DISABLE).filter(k => c[k]).map(k => `${DISABLE[k].join(', ')} { pointer-events: none !important; opacity: .35 !important; }`);
  return [...hide, ...dead].join('\n');
}

let cleanupStyle = null;
function cleanUp({ enabled, cleanup }) {
  if (!cleanupStyle) { cleanupStyle = document.createElement('style'); document.head.append(cleanupStyle); }
  const css = enabled ? cleanupCss(cleanup) : '';
  if (cleanupStyle.textContent !== css) cleanupStyle.textContent = css;
  if (!enabled) return;
  if (cleanup.hideNotificationBadge && /^\(\d+\+?\)\s/.test(document.title)) document.title = document.title.replace(/^\(\d+\+?\)\s*/, '');
  if (cleanup.hideForYouTab && location.pathname === '/home') {
    const [forYou, followingTab] = document.querySelectorAll('[aria-label="Home timeline"] [role="tablist"] [role="tab"], [data-pinned-timeline="for-you"], [data-pinned-timeline="following"]');
    if (followingTab && forYou.getAttribute('aria-selected') === 'true') followingTab.click();
  }
}
