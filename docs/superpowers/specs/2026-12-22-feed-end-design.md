# eXcise end of the feed: design

## Since 2026-12-24: X simply loads slowly

**The user:** "the loading thing i requested for twitter is supposed to make the load look convincing this looks like an arbitrary wait time, it's also why i'd prefer a load time +/- time […] It should just be a load style that'd match twitter, no info no more info than twitter would offer".

- No wall, no button, no countdown. After the chosen number of posts, X's answer to its own request for more is held back for a while. Everything one sees is X's own.
- The wait is drawn anew each time, most often near the middle: `stopWait` give or take `stopAround` seconds, never under 0.6. It starts when the reader is at the end, or after 5 minutes.
- "Show N posts" adds the new ones on top and keeps the rest, also while it waits. They count for the portion.
- Reloading or a second tab wait too, together with the first. Half an hour without a request starts afresh.
- X's rebuilt site waited 30 seconds without complaint; the old one gives up after 9, which `patient.js` lengthens for the home feed only.

What follows is the first version, kept for its reasons.

**The user's idea (2026-12-22):** the feed "ends just hard stop and forces a button to 'load' more with a delay for the loading". It replaces the old "fade posts in slowly".

## What it does

- The home feed (For You and Following) ends after 10, 20, 30, 50 or 100 posts. A button loads as many again, after 5 seconds to 5 minutes.
- Hidden posts don't count.

## Calls made by Claude

- Off by default; 10 seconds unless changed.
- Reloading, a second tab or "Show new posts" bring nothing new, or the stop would be easy to get around. The count starts again after half an hour without new posts, or when Firefox restarts.
- Only the home feed. Search, profiles and conversations are places the user went to on purpose.
- The wait goes on if the user leaves the page.
- The end never moves above where the user already was: posts they jumped over stay when they scroll back up. New posts on top do wait for the button.
- The user's own posts are never counted or held back.
- A tab in the background uses up nothing; it catches up when the user looks at it.

## Known limits

- X draws a few posts below the screen, and those count as shown.
- Checked on live X with a stop after 3 posts. Several portions in a row were checked on a pretend X whose list works the same way (`rounds` in `tests/firefox/run.js`), because X stops drawing in the hidden test tab.
