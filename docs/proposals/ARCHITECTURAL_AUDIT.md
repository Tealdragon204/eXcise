# XOpt Architectural Audit

## 1. Goal Alignment & Approach Viability

### Is the stated goal of this project being tackled correctly?
The stated goal in `manifest.json` is "Twitter/X feed optimization and media tools". The current approach relies heavily on intercepting internal, undocumented Twitter GraphQL endpoints (like `AboutAccountQuery` and `TweetResultByRestId`) and making raw `fetch` calls, impersonating the user session using captured `Bearer` and `X-Csrf-Token` tokens. It also injects a single `MutationObserver` on the page body to perform CSS and DOM manipulations.

While this works, it is intrinsically fighting the platform. The biggest issue is that Twitter aggressively obfuscates its APIs. The project currently hardcodes GraphQL query IDs (e.g., `ABOUT_QUERY_ID = 'XRqGa7EeokUU5kppkh13EA'` at `src/shared/constants.js:9`, `TWEET_RESULT_QUERY_ID = '9nPtCwFjH8u-i_fT0_lQpQ'` at `src/shared/constants.js:10`) and features payloads. As noted in `CLAUDE.md`, these "rotate on Twitter deploys". This architecture requires constant maintenance to update query IDs and schema changes, meaning it can break at any time without warning.

### Are there modern libraries, platform APIs, or architectural paradigms that solve this problem with 50% less code?
Instead of scraping the DOM and making external duplicate API calls, an intercept-based approach using `browser.webRequest.onBeforeRequest` (or the modern `declarativeNetRequest`) could intercept the incoming JSON responses from the original Twitter API calls and modify them *in-flight* or read them directly for state. This would eliminate the need for `src/background/apiClient.js` (260 lines) entirely and reduce duplicate network traffic and rate limit issues.

For the DOM manipulation, a generic script-injection approach replacing XHR/fetch globally (as done in many advanced extensions) could expose the raw application state directly to the content scripts.

### What is the single biggest architectural assumption currently being made that could fail in production?
The assumption that hardcoded GraphQL Query IDs (`ABOUT_QUERY_ID`, `TWEET_RESULT_QUERY_ID` in `src/shared/constants.js`) will remain stable long enough for an extension release cycle. When Twitter rotates these, the entire API client (`src/background/apiClient.js:28`) and location resolution/fetching will return 400 Bad Request, effectively breaking core features.

## 2. Convoluted Logic & Failure Points

### Where is the codebase doing something convoluted, fragile, or over-engineered?
The `MutationObserver` setup in `src/content/observer.js:15` combined with `src/content/regionFilter.js` and `feedOptimizer.js` is extremely fragile. The single observer triggers debounced callbacks every 250ms when any change happens in `document.body`. This blindly fires `rfScanAll()` (`src/content/index.js:77`) which iterates over the entire DOM looking for un-processed account names. It is highly inefficient on a dynamic SPA like Twitter.

The rate limiting queue in `src/background/apiClient.js:132` is convoluted. It manually manages an array `queue`, uses `setTimeout` to drain it, and has variables like `activeCount` and `lastReqTime`. This custom event loop for fetching data is prone to edge-case bugs and race conditions.

### Which components are tightly coupled that should be isolated?
The content scripts share a single global scope (by virtue of being loaded sequentially without modules), leading to tight coupling via shared variables like `_settings` and `_rfSettings`. For instance, `src/content/index.js:52` assigns `_settings = s; rfUpdateSettings(s); foUpdateSettings(s); cfUpdateSettings(s);`, meaning the entry point has hardcoded knowledge of every module.

### What will break first when edge cases scale?
Memory leaks are the most imminent threat. `src/background/locationCache.js:46` manually implements an LRU cache but keeps stringified JSON representations in `browser.storage.local`. In `src/content/feedOptimizer.js:11`, a `WeakSet` (`_foFrictionSeen`) is used to supposedly avoid memory leaks for DOM nodes, but if the nodes are re-used (Twitter uses React virtualization), the friction logic might incorrectly assume nodes are already processed or leak if references aren't garbage collected properly by the browser.

## 3. The "Wrong Way" Critique

### What are we currently approaching from the wrong angle?
1. **API Integration (Duplicate Requests):** The extension captures auth tokens (`src/background/tokenStore.js:20`) to manually replay API requests (`src/background/apiClient.js`).
   * *Why it's flawed:* It wastes bandwidth, triggers rate limits (hence the complex queue in `apiClient.js`), and depends on hardcoded GraphQL IDs.
   * *Robust Alternative:* Intercept responses on the network layer or patch the global `fetch`/`XMLHttpRequest` in the page context to listen to the organic API responses Twitter is already making.

2. **State Management (Global Variables):** Global variables (`_settings`, `_rfSettings`) are passed around manually across different script files (`src/content/index.js:7`, `src/content/regionFilter.js:7`).
   * *Why it's flawed:* It causes race conditions, hard-to-trace bugs, and tight coupling. Updating settings requires calling explicit update functions for every module (`rfUpdateSettings`, `foUpdateSettings`, etc).
   * *Robust Alternative:* Use a modern state management approach (like Redux, Zustand, or simple PubSub events) where modules subscribe to a state store, and use ES Modules (ESM) to encapsulate variables.

3. **Background Script Architecture:** Using a persistent background script (`persistent: true` in `manifest.json:23`) just to maintain the request queue and ffmpeg lifecycle.
   * *Why it's flawed:* It consumes memory constantly. MV2 is being deprecated by Google in favor of MV3, which mandates Service Workers (ephemeral).
   * *Robust Alternative:* Migrate to MV3 Service Workers, use `chrome.alarms` or persistent storage for queues, and handle ffmpeg via Offscreen Documents (an MV3 feature specifically for this).

## 4. Verdict: Tweak vs. Overhaul

- [ ] Minor Additions / Polish
- [ ] Strategic Refactor
- [x] Major Overhaul

**Defending the Verdict:**
The fundamental architectural mismatch is relying on duplicating GraphQL requests using hardcoded query IDs, combined with an MV2 persistent background script and non-modular global-scope content scripts. The extension is built on a precarious foundation that will break on any minor Twitter update (Query ID rotation, DOM change) and relies on MV2, which is being deprecated across Chromium browsers. To make this robust, it requires a redesign: moving to MV3, adopting ES Modules, and intercepting network traffic instead of duplicating API calls.

## 5. Clean-Slate Blueprint

### If building from scratch today:
- **Tech Stack:** MV3 Extension (Service Worker, Offscreen Documents for ffmpeg), ES Modules, TypeScript, Vite/Rollup for bundling.
- **Component Map:**
  - **Background (Service Worker):** Handles message passing, alarms, declarativeNetRequest rules.
  - **Page Injector:** Injects a script into the `main` world to patch `window.fetch` and intercept GraphQL responses.
  - **Content Script:** Communicates with Page Injector, updates DOM based on state, manages UI overlays (using Preact or native Web Components).
  - **Offscreen Document:** Dedicated context for running `ffmpeg.wasm` safely and concurrently.
- **What NOT to build:** Do not build a custom API client with manual queues. Do not hardcode GraphQL query IDs. Do not build a custom LRU cache in memory when IndexedDB or `chrome.storage.session` exists.
- **Data Flow:** Twitter makes API call -> Page script intercepts response -> Dispatches CustomEvent to Content Script -> Content Script updates internal state (Zustand/Redux) -> UI updates reactively.

## 6. Phased Real-World Migration Plan

1. **Phase 1: Module System Migration (PR 1)**
   - Convert all `.js` files to ES Modules (ESM).
   - Use a bundler (Webpack/Rollup/Vite) to bundle content scripts and background scripts, eliminating global scope pollution.

2. **Phase 2: Network Interception Redesign (PR 2)**
   - Remove `src/background/apiClient.js` and `tokenStore.js`.
   - Implement a main-world script injection to patch `window.fetch`.
   - Update content scripts to listen to intercepted data rather than requesting it from the background.

3. **Phase 3: State Management Overhaul (PR 3)**
   - Introduce a lightweight state store (e.g., Zustand) for settings and cache.
   - Remove explicit `xxUpdateSettings` calls and have modules react to state changes automatically.

4. **Phase 4: MV3 & Service Worker Upgrade (PR 4)**
   - Update `manifest.json` to MV3.
   - Convert background scripts to an ephemeral Service Worker.
   - Migrate ffmpeg functionality to an MV3 Offscreen Document.
