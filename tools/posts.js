'use strict';
// The feed that the tools show: every kind of post eXcise has to cope with, the odd ones above all. Nobody here is real.
const LONG = 'This is a long post. '.repeat(8) + 'It goes on for more than 280 letters, so X cuts it and shows a button to read the rest of it. ' + 'And here it still goes on. '.repeat(20);
const POSTS = [
  { id: '1001', handle: 'maple_ann', name: 'Ann', verified: true, text: 'Good morning! A short post from a known place.', replies: 3, likes: 41, reposts: 2 },
  { id: '1002', handle: 'follow_me', name: 'A friend', following: true, text: 'Somebody the user follows. Their country is only for the label.', replies: 1, likes: 9 },
  { id: '1003', handle: 'a_very_long_nam', name: 'Somebody With A Really Very Long Name 🌸 That Never Seems To End At All', verified: true, text: 'Long names must not push the label or the menu away.', media: ['photo'], likes: 1200, replies: 80 },
  { id: '1004', handle: 'quoter', name: 'Quoter', text: 'Look at this:', quotes: { id: '2004', handle: 'quoted_person', name: 'Quoted Person', verified: true, text: 'The post inside the post, with a picture of its own.', media: ['photo'] } },
  { id: '1005', handle: 'video_maker', name: 'Video maker', text: 'A video and its sizes', media: ['video'], likes: 23_400, replies: 310, reposts: 1500 },
  { id: '1006', handle: 'four_photos', name: 'Four photos', text: 'Four at once', media: ['photo', 'photo', 'photo', 'photo'] },
  { id: '1007', handle: 'mixed', name: 'Mixed', text: 'A GIF, a video and a photo in one post', media: ['gif', 'video', 'photo'] },
  { id: '1008', handle: 'arabic_name', name: 'اسم عربي طويل', text: 'هذا منشور مكتوب من اليمين إلى اليسار، ويجب أن يبقى كل شيء في مكانه.', likes: 77 },
  { id: '1009', handle: 'poll_person', name: 'Poll person', text: 'What do you think?', poll: ['Yes, of course', 'No', 'A much longer answer that needs its room'] },
  { id: '1010', handle: 'writer', name: 'Writer', text: '', article: 'How to write an article on X' },
  { id: '1011', handle: 'linker', name: 'Linker', text: 'Worth a read https://t.co/abc', link: 'A page somewhere else, with a title that is long enough for two lines of text' },
  { id: '1012', handle: 'long_writer', name: 'Long writer', text: LONG },
  { id: '1013', handle: 'shared_one', name: 'Shared', text: 'This came as a repost.', repostedBy: 'sharer', repostedByName: 'Sharer' },
  { id: '1014', handle: 'nowhere', name: 'No country', text: 'X lists no country for this account.' },
  { id: '1015', handle: 'unsure', name: 'Unsure', text: 'X itself is not sure where this account is.' },
  { id: '1016', handle: 'broad', name: 'Broad area', text: 'X names only "West Asia".' },
  { id: '1017', handle: 'whitelisted', name: 'On the whitelist', text: 'Always shown.' },
  { id: '1018', handle: 'gif_person', name: '🦊🦊🦊', text: '😂😂😂', media: ['gif'] },
];
// These are hidden: by place, topic, ragebait, sensitive, a hidden video, and for quoting somebody hidden.
const HIDDEN = [
  { id: '3001', handle: 'from_place', name: 'From a hidden place', text: 'Hidden for its country.' },
  { id: '3002', handle: 'topic_one', name: 'Topic', text: 'Something about the election again.' },
  { id: '3003', handle: 'bait', name: 'Bait', text: 'Men are all the same, are they not?', replies: 900, likes: 400 },
  { id: '3004', handle: 'sensitive', name: 'Sensitive', text: 'X marks this one.', sensitive: true, media: ['photo'] },
  { id: '3005', handle: 'quotes_hidden', name: 'Quotes', text: 'So true', quotes: { id: '3006', handle: 'from_place', name: 'From a hidden place', text: 'Said there.' } },
];
const app = (place, more) => ({ source: `${place} App Store`, account_based_in: place, ...more });
const ABOUT = {
  maple_ann: app('Canada'), follow_me: app('Germany'), a_very_long_nam: app('United States', { username_changes: { count: '4' } }), quoter: app('France'), quoted_person: app('United Kingdom'), video_maker: app('Japan'),
  four_photos: app('Brazil'), mixed: app('Netherlands'), arabic_name: app('Egypt'), poll_person: app('Australia'), writer: app('Ireland'), linker: app('Spain'), long_writer: app('Poland'), shared_one: app('Norway'), sharer: app('Sweden'),
  nowhere: {}, unsure: { source: 'Web', account_based_in: 'Kenya', location_accurate: false }, broad: { source: 'West Asia App Store', account_based_in: 'West Asia' }, whitelisted: app('Mexico'), gif_person: app('Bosnia and Herzegovina'),
  from_place: app('Turkey'), topic_one: app('Italy'), bait: app('Portugal'), sensitive: app('Austria'), quotes_hidden: app('Finland'),
};
const SETTINGS = { whitelist: ['whitelisted'], blocked: { Turkey: 'all', Italy: 'topics' }, hideSensitive: true };
// All of them as a saved accounts file, for eXcise to load: asking X takes a second for each.
const known = () => ({ type: 'importAccounts', accounts: Object.fromEntries(Object.entries(ABOUT).map(([h, a]) => [h, { ...a, at: Date.now() - 60_000 }])) });
module.exports = { known, POSTS, HIDDEN, ABOUT, SETTINGS };
