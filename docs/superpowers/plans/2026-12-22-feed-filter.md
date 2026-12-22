# Feed Filter Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Hide posts from blocked places and on chosen topics before X draws them, and mute/block those accounts on X so the phone feed improves too.

**Architecture:** The background page reads X's feed data in flight, judges each post with pure rules, and removes hidden ones. It owns the lookup queue, the mute/block queue and all storage. The content script only labels, dims and hides what is on screen, by asking the background about post IDs.

**Tech Stack:** Firefox WebExtension, Manifest V2, plain scripts. Tests: `node --test`, no packages.

**Spec:** `docs/superpowers/specs/2026-12-22-feed-filter-design.md`

## Global Constraints

- Firefox only, MV2, persistent background, no build step, no runtime dependencies.
- Extension ID `excise@tealdragon204`. Permissions: `storage`, `unlimitedStorage`, `cookies`, `webRequest`, `webRequestBlocking`, `https://x.com/*`, `https://twitter.com/*`.
- On any error the original feed bytes are passed through unchanged.
- Login tokens are never stored or logged.
- An unknown or unsure country never leads to a mute or block. Followed, whitelisted and own accounts are never touched.
- 50 lookups per 15 minutes; keep 5 unspent. Mute/block calls 8 seconds apart.
- In development, auto-action stays `off`; no mute, block, like or post on live X.

## Review Focus

- X answers a lookup with 200 but no user (suspended or renamed): saved as "no country", not retried forever. (Task 3)
- Handles differing only in case are the same account. (Tasks 1, 3)
- Every post in a batch is hidden: the page cursor stays, so the feed keeps loading. (Task 2)
- "Niger" must not match "Nigeria App Store". (Task 1)
- A broken user regex in a topic is skipped, and the other words still work. (Task 1)

## Files

| File | Responsibility |
|---|---|
| `src/shared/countries.js` | `COUNTRY_DATA` (moved from `constants.js`) |
| `src/shared/rules.js` | Defaults, country resolution, topic matching, `judge()`; pure |
| `src/background/feed.js` | Reading posts from X's data and removing them; pure |
| `src/background/store.js` | Settings, accounts, activity; all storage access |
| `src/background/lookups.js` | Lookup order and pacing |
| `src/background/actions.js` | Mute/block queue, log, undo |
| `src/background/index.js` | Stream filter, X requests, messages |
| `src/content/feed.js`, `cleanup.js` | Labels, click menu, dim/hide; sidebar and engagement CSS |
| `src/options/*` | Settings and Activity page |
| `tests/load.js`, `tests/*.test.js` | Loads plain scripts into a `vm` context; tests |

All old files under `src/` not listed are deleted.

### Task 1: Rules

**Interfaces, produces:**
- `resolveCountry(about) -> {country, region, via: 'store'|'location'|null, sure: boolean}`
- `compileTopics(topics) -> [{name, scope, test(text)}]`, scope `'everyone'|'blocked'`
- `judge(post, about, settings, topics) -> {verdict: 'show'|'hide'|'dim', reason, act: boolean, lookup: 0|1|2|3}`; `about` is `undefined` when never looked up; lookup 1 is most urgent, 0 is none
- `post = {id, handle, userId, following, self, text}`
- `DEFAULT_SETTINGS = {enabled, action:'hide'|'dim', label:'both'|'country'|'region', blocked:{[name]:'all'|'topics'}, topics, whitelist:[], autoAction:'off'|'mute'|'block', cleanup:{}}`

- [ ] Tests: store beats location; "Web" falls back to location; unsure location is not blocked; `Nigeria App Store` is Nigeria; region name as location counts as that region; country mode beats region mode; each row of the spec's table; whitelist ignores case; `act` is true when an *everyone* topic hid a post from a blocked country; bad regex skipped; whole words only.
- [ ] Run `node --test tests/`, see failures, implement, see passes, commit.

### Task 2: Feed data

**Interfaces, produces:**
- `readPosts(json) -> post[]` for any timeline (original author for reposts, quoted text and long text included)
- `filterFeed(json, op, keep: post => boolean) -> number` removes in place, returns the number removed
- `FILTERED_OPS`: `HomeTimeline`, `HomeLatestTimeline`, `SearchTimeline`, `TweetDetail`

- [ ] Tests with small hand-made data in the shapes seen live: repost judged by original author; `TweetWithVisibilityResults` unwrapped; `note_tweet` text used; cursors kept when all posts go; `tweet-*` in `TweetDetail` never removed; empty reply threads dropped; unrelated entries untouched.
- [ ] Red, green, commit.

### Task 3: Lookups

**Interfaces, produces:** `createLookups({fetchAbout, save, now, sleep, onChange})` with `add(handle, priority)`, `run()`, `status()`, `pending()`, `restore(list)`. `fetchAbout(handle) -> {status, about, remaining, reset}`.

- [ ] Tests: urgent first, then most seen; never spends the last 5; priority 3 waits while 20 or fewer remain unless the window ends within 2 minutes; 429 waits for reset and keeps the account queued; 404/400 stops with `status().broken`; network failure is not saved; 200 without a user is saved as no country; case-insensitive duplicates merge; two `run()` calls never overlap.
- [ ] Red, green, commit.

### Task 4: Mute/block queue

**Interfaces, produces:** `createActions({send, allowed, now, sleep, onChange})` with `add(handle, action, country)`, `run()`, `undo(handle)`, `resume()`, `state()`, `restore(state)`. `send(handle, action) -> {status, reset}`, actions `mute|block|unmute|unblock`.

- [ ] Tests: five queued at once are each sent exactly once (old bug); `allowed(handle)` is asked right before sending; 429 waits; 401/403 pauses all; other failures tried 3 times then `failed`; undo sends the opposite; done accounts are not queued again.
- [ ] Red, green, commit.

### Task 5: Background, content script, options page

- [ ] `store.js`, `index.js`, manifest: wire the above; learn the lookup ID from page traffic; save answers from About pages the user opens.
- [ ] `content/feed.js`, `cleanup.js`; delete the old files.
- [ ] Options page: places by region with modes, topics, whitelist, auto-action, cleanup switches, status, Activity with Undo.
- [ ] Check live: labels appear, a blocked country disappears, an unknown topic post dims, lookups respect the limit, settings apply without reload, "Hide For You" leaves Following.

### Task 6: Finish

- [ ] Rewrite `CLAUDE.md` to match, add a short `README.md`, run all tests, get an independent review of the whole branch, fix what it finds.
