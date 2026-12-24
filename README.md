# eXcise

A Firefox extension for a calmer X feed.

- Hides posts by where the account really connects from, by country or region. Where X names only a wide area such as “Africa”, that is a choice of its own.
- Checks quoted and reposted accounts too, not only who shares them.
- Hides posts on topics you choose, from everyone or only from places you blocked.
- Keeps checking and muting on its own while Firefox is open, also with X closed, and goes on after a restart.
- Can ask the [X-Posed](https://github.com/xaitax/x-account-location-device) community list, which knows millions of accounts. eXcise also adds what X tells it about strangers in your feed. eXcise asks once, at the start, whether you want that, because the list learns which accounts turn up there. Muting and blocking still wait for X's own answer.
- Remembers every answer, and can save them to a file for friends to load, so nobody checks the same account twice.
- Hides ragebait: posts about groups of people, or your topics, that get many replies for their likes. No word list to keep up.
- Can hide posts X marks as sensitive.
- Hides a video, GIF or photo you are tired of, in every post that shares it. Copies uploaded anew are not recognized.
- Can mute or block accounts from the places you choose, so your phone feed improves too. Off by default, with a log and Undo. A whitelist keeps the accounts you name out of it.
- Can slow the home feed down: after 10 to 100 posts, loading more takes as long as you choose, give or take a few seconds.
- Puts a save button on every video, also in quoted posts: one click saves it in the best quality X has, GIFs as real `.gif` files, to share with people who don't have X.
- Saves a post or a whole thread as a picture, photos whole, or a video together with its post, readable on a phone: as one MP4, or, if the post has photos of its own or much text, as a picture and a video whose names stand next to each other. Articles, link previews and polls are part of the picture. Live broadcasts can't be saved as video: X has no file for them.
- Hides trends, Who to follow, Premium ads and other parts of the page.

People you follow are never hidden, muted or blocked.

## Try it

1. Open `about:debugging#/runtime/this-firefox`.
2. Choose **Load Temporary Add-on** and pick `manifest.json`.
3. A page asks whether to use the X-Posed list. After that, the eXcise toolbar button shows what was hidden on the page and lets you hide the places in front of you; **All settings** has the rest, with one search over everything.

Firefox removes temporary add-ons when it closes. To keep eXcise installed, Mozilla has to sign it.

## Keep it in LibreWolf without signing

1. Pack it: `zip -r excise.xpi manifest.json src LICENSE`
2. Open `about:config` and set `xpinstall.signatures.required` to `false`. LibreWolf then accepts unsigned add-ons from anyone, so only install files you trust.
3. Open `about:addons`, click the gear, choose **Install Add-on From File** and pick `excise.xpi`.

Install a newer file the same way; settings and known accounts are kept. LibreWolf logs you out of X whenever it closes, unless you turn off deleting cookies under Settings, Privacy & Security. Muting needs you to be logged in.

## Report a problem

On X, press **Alt+W** with the mouse on what is wrong, or right-click it and choose **Something is wrong here**. A small box takes a sentence about it. The file goes to `Downloads/eXcise` on your computer and nowhere else. It holds the post with its picture, what X said about it, and why eXcise decided as it did, but no login.

For anything that is not about one post, open the settings and choose **Save a report** under More, “Something wrong?”. Send it with a link to the post and what you expected. It holds no login and no post texts, but it does name accounts from your feed, so read it before posting it in public.

## Install for good

This needs Firefox 142 or newer and a free Mozilla account. "On your own" keeps eXcise out of Mozilla's public store.

1. Pack it: `zip -r excise.zip manifest.json src LICENSE`
2. On [addons.mozilla.org/developers](https://addons.mozilla.org/developers/) choose **Submit a New Add-on**, then **On your own**, and upload `excise.zip`.
3. When asked about source code, answer **No**: eXcise uses no build tools and nothing is minified.
4. Download the signed `.xpi` once Mozilla's e-mail arrives, and open it in Firefox. Friends can install the same file.

For an update, run `node tools/release.js 2.8.0`. It tests, has Mozilla sign the file through a key, and adds it to `updates.json`; after a push, every installed copy updates itself within a day, once X is closed. The script says where the key goes. Known accounts and settings are kept.

## Privacy

eXcise talks to X with the login already in your browser, and never stores or shows it. Nothing goes anywhere else unless you turn on the community list; Firefox asks you first. That list then gets the handles of strangers in your feed, the countries X gives for them, and your IP address. It never gets your cookies, your own handle, or people eXcise knows you follow or whitelisted. You can take it back in `about:addons`.

X allows about 200 country lookups an hour, so it learns accounts gradually and remembers every answer. “Country not known yet” under a name means that account's turn has not come.

## Tests

`node --test`, and `node tests/firefox/run.js` for a real Firefox against a pretend X (two minutes; needs Firefox and openssl). `docs/functions.md` lists what is tested how. `node tools/pictures.js` takes pictures of everything eXcise draws.

## License

AGPL-3.0
