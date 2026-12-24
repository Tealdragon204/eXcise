# Every function, and how it is tested

Keep this current: a new function gets a line, and a line without a test is a gap.
**Real** = real clicks in LibreWolf and Firefox, against the pretend X (`tests/firefox/`, both versions of X). **Rules** = in Node, without a browser. **Live** = also seen on x.com, logged out. **Open** = only the signed-in X can show it.

| Function | Real | Rules | Live | Open |
|---|---|---|---|---|
| Hide by country, region | list, settings | rules, feed, background | – | real answers of X in the signed-in feed |
| Hide accounts X names only a wide area for (“Africa”) | wide, menus | rules, background | – | all 17 names: 5 were seen on X, the others come from X-Posed's public code |
| Hide my topics; words and patterns | settings, kept | rules | – | – |
| Ragebait, sensitive posts | list, settings | rules | – | whether the numbers fit real feeds (taste) |
| Hide a video, GIF or photo everywhere | menus | rules, background | – | – |
| Quoted and reposted accounts | list, menus | background | – | – |
| Faint instead of gone | settings, pictures | content | – | – |
| Label under the name, seven kinds | badAnswers, odd, pictures | background | feed, community, post | home feed |
| Menu under the label, mouse and keyboard | menus | – | opened | home feed |
| Whitelist: add, several at once, remove | settings, menus, consent | background | – | – |
| Country lookups: queue, limits, errors, outage | badAnswers, unattended | lookups, catchup | – | X changing the lookup ID; opening the About tab for a new one |
| Community list (X-Posed) | consent (Firefox's question) | community | – | the real list is never asked in tests |
| Mute, block, undo, go on after a restart | acting, unattended | actions, catchup | – | **one real mute, block and undo with the test account** |
| Save a video or GIF with the button on it | savesAll, saves | mp4, gif | – | real files of X in LibreWolf, signed in |
| Save a post, thread, video with its post | savesAll, odd, saves | cards, combine | – | as above |
| Stop making a video | saves | combine | – | – |
| Copy a photo with the right button | photos | – | – | – |
| End of the feed: X's own loading takes longer | end, rounds | portions | – | old X signed in: three rounds. X's rebuilt code with made-up pages. **The user's own feed on the rebuilt site** |
| Twelve switches for X's page | tidy | content | trends card | **sidebar, tabs, post box, menu of the signed-in new X** |
| Settings page: every control | settings (fails if a control has no test), fits | – | – | – |
| Search over all settings, places, words, accounts | settings, fits (18 words a stranger would try) | – | – | – |
| Panel under the toolbar button | panel (opens the real one; clicks in a tab) | background | – | the signed-in feed |
| First page: one question about the X-Posed list, asked once | start, consent | background | – | – |
| Hidden so far: reasons, Undo, Report | acting, wrong | rules, background | – | – |
| Accounts saved to and loaded from a file | settings | background | – | – |
| Save a report (settings) | settings | background | – | – |
| "Something is wrong here", Alt+W | wrong, kept | background, report | – | – |
| Report played back and kept as a test | kept | report | – | – |
| Update by itself | updated; once by hand in LibreWolf with a pretend server | background | – | the first version signed with the key |
| On and off | settings | rules | – | – |
| Odd posts (18 kinds), broken, slow, empty answers | odd, badAnswers | feed | – | kinds nobody has met yet: that is what Alt+W is for |
