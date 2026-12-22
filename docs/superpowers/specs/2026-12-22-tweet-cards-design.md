# eXcise tweet cards: design

Status: written by Claude on 2026-12-22 while the user was away ("just keep working without me"). Every choice here is a **call** the user can overrule.

## Why

Friends without X can't open a link to a post or read a chain of replies. A picture works in any chat.

## What it does

- The save button now shows on every post. Besides videos it offers:
  - **Save post as picture**: name, handle, date, text, photos, and the quoted post if there is one.
  - **Save thread as picture, N posts**: the posts it replies to, the post itself, and the author's own follow-ups, top to bottom. Shown only when there is more than one.
- Videos and GIFs show as their still image with a play mark.
- Light or dark, matching the user's X.
- Saved in Downloads as `handle-postid.png` or `handle-postid-thread.png`; as JPEG if there are photos, because those PNGs came to several MB.

## How

- The background keeps the few fields a card needs for every post it reads. A thread is found among those, so it holds what X has loaded: open the post first to get the whole chain. At most 20 posts up and 20 down.
- The card is HTML, drawn by Firefox through an SVG `foreignObject` onto a canvas. Text only ever enters as text nodes.
- Images are loaded by the background without the user's cookies. One that fails twice leaves a grey box that says so; the card is still saved.
- Articles, link previews, polls and live videos are drawn below the text. A post longer than a page is spread over several.

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | HTML drawn through SVG | Firefox handles wrapping, emoji and right-to-left text. |
| B | Draw text on a canvas by hand | All of that by hand. |
| C | Screenshot the page | Includes buttons and the user's own data, and only what fits on screen. |

## Not included

- Replies by other people below the post, link preview cards, polls, like counts.
- The video + tweet combiner, next on the user's list.
