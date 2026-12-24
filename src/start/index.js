'use strict';

// One question, after installing. Also where the settings page explains the list.

function answered(text) {
  $('answers').hidden = $('then').hidden = true;
  $('said').textContent = text;
  $('done').hidden = false;
}
$('yes').onclick = async () => answered(await useCommunity(true) ? 'The list is on.' : 'Firefox was told no, so the list is off and nothing is sent.');
$('no').onclick = async () => { await useCommunity(false); answered('The list stays off. X is asked instead, a little at a time.'); };
ask({ type: 'settings' }).then(s => { if (s.community) { $('yes').textContent = 'Keep using the list'; $('no').textContent = 'Stop using it'; } $('next').hidden = Object.keys(s.blocked).length > 0; });
