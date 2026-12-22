# eXcise end of the feed: design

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
