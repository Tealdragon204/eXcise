# XOpt

A Firefox extension for a calmer X feed.

- Hides posts by where the account really connects from, by country, region or broad area.
- Hides posts on topics you choose, from everyone or only from places you blocked.
- Keeps checking and muting on its own while Firefox is open, also with X closed, and goes on after a restart.
- Can ask the [X-Posed](https://github.com/xaitax/x-account-location-device) community list, which knows millions of accounts. XOpt also adds what X tells it about strangers in your feed. Off by default, because the list learns which accounts turn up there. Muting and blocking still wait for X's own answer.
- Remembers every answer, and can save them to a file for friends to load, so nobody checks the same account twice.
- Hides ragebait: posts about groups of people, or your topics, that get many replies for their likes. No word list to keep up.
- Can hide posts X marks as sensitive.
- Can mute or block those accounts on X, so your phone feed improves too. Off by default, with a log and Undo.
- Saves videos and GIFs as MP4 files, in the quality you pick, to share with people who don't have X.
- Saves a post or a whole thread as a picture, or a video together with its post as one MP4.
- Hides trends, Who to follow, Premium ads and other parts of the page.

People you follow are never hidden, muted or blocked.

## Try it

1. Open `about:debugging#/runtime/this-firefox`.
2. Choose **Load Temporary Add-on** and pick `manifest.json`.
3. Click the XOpt toolbar button to choose places and topics.

Firefox removes temporary add-ons when it closes. To keep it installed, it has to be signed by Mozilla.

X allows about 200 country lookups an hour, so it learns accounts gradually and remembers every answer. `?` next to a name means that account has not been checked yet.

## Tests

`node --test`

## License

AGPL-3.0
