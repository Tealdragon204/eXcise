# eXcise feed filter: design

Status: approved by the user on 2026-12-22, with the changes below folded in.
Covers the first slice of the rebuild: region filter, topic filter, auto-mute/block, and the settings page they need.

Items marked **(call)** were decided by Claude, not the user, and are open to veto.

## Why

The user wants an X feed that doesn't make them miserable: less ragebait and political content. Region is one clue, because many content farms are foreign accounts, some posing as Westerners to stir up Western arguments.

They also use X on their phone, where the extension can't run. Muting and blocking accounts on X itself carries over there and has improved their phone feed, at least temporarily.

Today the region filter works but is throttled so hard it is close to useless. The user has to leave X open for hours while it catches up on blocking accounts.

## What we measured on live X (2026-12-22)

- `AboutAccountQuery`, the country lookup, allows **50 requests per 15 minutes**, reported in the `x-rate-limit-*` response headers. That is 200 an hour at most.
- The country is not in the post data behind the home feed, nor in `UserByScreenName`. There is no cheaper source among what we checked.
- Post data does include the author's handle, whether the user follows them, and the full text.
- Current lookup ID used by X: `TzOG2twZEfhr9KmClvVVqA`. The repo has an older one, which the user reports still works.
- Some accounts have an About page with no country (e.g. NASA).
- The answer also carries `location_accurate`, `created_country_accurate`, `source` (how the account connects) and `username_changes`. `location_accurate` was `false` for BBC News (World), so a `false` there does not by itself mean the account is fake. X does not document these fields.

## Starting point

The user has no working copy installed and no saved data; the old one was wiped. Nothing needs migrating. Their muted words list on X is full.

## Goals

1. Posts on the user's topics from blocked regions do not appear in the feed.
2. Lookups go to the accounts that matter most, and no answer is thrown away.
3. Muting/blocking works through its queue reliably while Firefox is open, with no X tab needed.
4. Every filter setting has a visible control.
5. The user can always see what was hidden or muted, why, and undo it.

## Non-goals

- Ragebait detection by tone or AI. Revisit once the "what was hidden" log shows what slips through.
- Chrome support.
- Video saver, tweet cards, combiner, feed cleanup, NSFW. Separate designs, in the user's priority order.
- Beating X's rate limit by any means, such as extra accounts.

## Anti-goals

- Silently hiding or blocking people the user follows or has whitelisted.
- Breaking the X page when X changes its data. On any error, the feed must load unfiltered.
- Acting on X accounts on a guess. An unknown country never leads to a mute or block.

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (recommended)** | Topic first, then country. Look up unknown accounts posting on the user's topics first; spend spare lookups on the rest. | A blocked-region account posting about harmless things stays unlabelled until there is a spare lookup. |
| B | Guess from language, account age and self-written location, then confirm by lookup. | Covers more accounts, but accounts posing as Westerners fake exactly these details. |
| C | Keep today's order and only slow the pace. | Smallest change, but wastes most of the 200 lookups an hour. |

A was recommended to the user, who did not object. Approving this document confirms it.

## Which country an account counts as

Decided by the user, in this order:

1. **Connected via** (`source`). If it names a country, such as "Brazil App Store", that is the account's country, whatever its location says.
2. **Account based in** (`account_based_in`), only when step 1 names no country (e.g. "Web").
3. If step 2 is used and X marks it `location_accurate: false`, the country is *unsure*: the post is let through, and the account is never muted or blocked for it.

"Country" below means the result of these steps. An unsure country counts as not blocked.

## How a post is judged

The author judged is the **original author**; for a repost, not the person who reposted it.

Each **topic** is a named list of words and phrases with a scope: *everyone* or *blocked regions only*.
Each **blocked country or region** has a mode: *hide everything* or *hide my topics only*.

First match wins:

| # | Condition | Result |
|---|---|---|
| 1 | Author is the user, followed, or whitelisted | Show |
| 2 | Matches a topic with scope *everyone* | Hide |
| 3 | Country blocked, mode *hide everything* | Hide |
| 4 | Country blocked, mode *hide my topics only*, and matches any topic | Hide |
| 5 | Matches a topic with scope *blocked regions only*, country not looked up yet | Dim, and look up first |
| 6 | Anything else | Show; look up later if there is budget |

- A dimmed post is re-judged when its country arrives. "No country listed" counts as not blocked, so it is shown.
- Matching is case-insensitive on whole words and phrases. `/slashes/` means a regex, as today. The text of a quoted post counts too. **(call)**
- No import of X's muted words: the user says their list is outdated and lists are tiresome to maintain. The built-in topics must be useful without upkeep.
- Two starter topics ship, *Politics* and *Gender war*, both editable, both with scope *blocked regions only* so nothing broad is hidden before the user opts in. **(call)**
- A blocked country or region starts as *hide everything*; the user can switch it to *hide my topics only*. The user expects to block many places outright.
- Applies to For You, Following, search results, and replies under a post. It never hides the post the user opened, or anything on a profile page. **(call)**

## Lookups

- Order: accounts from rule 5 first, then unknown accounts hidden by rule 2 (they may qualify for auto-mute/block), then the most often seen unknown accounts.
- Never look up followed or whitelisted accounts, or any account with a saved answer that is still fresh.
- Pace from X's `x-rate-limit-remaining` and `-reset` headers instead of a fixed timer. Leave 5 per window unspent, so the user can still open About pages. **(call)**
- Answers are kept with no size limit. Recheck after 90 days, including "no country" answers, and only with spare budget; the old answer applies meanwhile. **(call)** A failed request is not an answer and is not saved as one.
- Save the whole About answer, not just the country, so nothing needs a second lookup later.
- If X gives a broad area instead of a country, it counts as that region when the name matches one of ours. For a wider area (Africa, Europe, Asia) it is hidden only if the user hid that area, or every region in it with no country excepted. **(call, changed while building)**
- The waiting list survives a browser restart.
- If X retires the lookup ID, learn the new one from X's own traffic the next time the user opens any "About this account" page. Until then, show "Lookups stopped working: open any account's About page to fix" in the settings page.

## Auto-mute / auto-block

- Setting: *off*, *mute*, or *block*. Default *off*.
- Applies when the author's country is blocked **and** either its mode is *hide everything* or the post matches any topic. This is checked separately from which rule hid the post, so setting a topic to *everyone* does not stop foreign accounts from being muted. **(call)**
- An unsure country never leads to a mute or block.
- Re-check followed and whitelisted immediately before acting, by asking X. Also skip accounts the user already muted or blocked themselves.
- One at a time, 8 seconds apart as today. The queue is saved, survives restarts, and runs in the background without an X tab, including straight after a restart. The login token is read from Firefox's cookies for x.com when needed.
- Rate-limited: wait until the time X gives. Other failure: retry up to 3 times, then list as failed. Refused (403) three times in a row: rest an hour and say so. Logged out (401) or other trouble: rest 5 minutes. Either way it then goes on by itself.
- Each entry in the log has **Undo**, which unmutes or unblocks on X and whitelists the account.

## Settings page and in-page controls

- One full settings page, opened from a toolbar button: blocked countries and regions with modes, topics with scopes, whitelist, auto-action, and status (lookups left, accounts known, waiting, mute/block queue).
- An **Activity** list: what was hidden and why, with a link to the post, and what was muted or blocked, with Undo. Keep the latest 1,000 hidden posts. **(call)**
- The in-page country label stays, with its click menu (whitelist, block country, block region).
- Also kept: master on/off, hide or dim, label format, and the whitelist button on profiles.
- Sidebar cleanup and engagement limits keep their current code and get simple switches here, since they already match live X. Fix "Hide For You", which also hides Following. Their full redesign stays separate. **(call)**
- Removed: the floating in-page panel and its once-a-second polling, toasts (Activity replaces them), "whitelist all visible accounts" (it can whitelist ragebait by accident), the unfinished NSFW code, and the old userscript import. **(call)**
- Changes apply to open X tabs right away: newly blocked posts on screen are hidden. Posts already hidden come back after reloading X.

## Constraints

- Firefox-based browsers only; Manifest V2; persistent background page.
- Plain scripts, no build step, no runtime dependencies.
- Give the extension a fixed ID in the manifest, so its saved data has a stable home.
- Cut permissions to what is used: `storage`, `unlimitedStorage`, `cookies`, `webRequest`, `webRequestBlocking`, and access to `x.com` and `twitter.com` only.
- The user's login tokens stay in the background page and are never written to storage or logs.
- Installed temporarily while developing. For daily use it needs Mozilla's private (unlisted) signing, which the user does with their own Mozilla account.
- Keep and reuse: `COUNTRY_DATA`, the label placement code, and the keyword compiler.

## Reading and editing the feed

Tested on live X on 2026-12-22 with a throwaway extension, and it works: `webRequest.filterResponseData` removed one post from each of three home feed batches, the post never appeared, its neighbour did, and later batches kept loading. Editing took 5-9 ms per batch of 35 posts.

- X's requests first fail with `ServiceWorker fallback redirection` and are then sent again. The first failure is normal and must be ignored.
- Home and search: `TimelineAddEntries` with `tweet-*` entries. Replies (`TweetDetail`): the opened post and its parents are `tweet-*` entries, replies are `conversationthread-*` entries holding several posts.
- Whether the user follows the author: `relationship_perspectives.following`. Handle: `core.screen_name` on the user.

## Testing

- The judging rules, keyword matching, lookup ordering and queue are plain functions with Node's built-in test runner, no added packages. Include the queue bug reproduced on 2026-12-22, where several accounts queued at once were dropped.
- On live X in the separate `firefox-mcp` profile: read and scroll only. Claude never mutes, blocks, likes or posts. The user tests mute/block and Undo themselves on an account they choose.

## Left to the builder

File layout, storage format, page styling, starter word lists, and message format between background and page.
