'use strict';

// One question, after installing. Also where the settings page explains the list.

function answered(text) {
  $('question').hidden = true;
  $('said').textContent = text;
  $('done').hidden = false;
}
$('yes').onclick = async () => answered(await useCommunity(true) ? 'The list is on.' : 'The list is off, and nothing is sent.');
$('no').onclick = async () => { await useCommunity(false); answered('The list is off, and nothing is sent.'); };
ask({ type: 'settings' }).then(s => { if (s.community) { $('yes').textContent = 'Keep using it'; $('no').textContent = 'Stop using it'; } if (Object.keys(s.blocked).length) $('next').textContent = 'All settings'; });
