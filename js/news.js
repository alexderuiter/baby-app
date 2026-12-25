// What's new, shown to users in the app: a card on top of Vandaag and the full list under Samen.
// Add an item with every new feature users will notice (not for small fixes), newest first.
//   id    never change it: it is how a phone remembers that the item was seen
//   at    when it goes live; people whose account is newer than this don't get the item on the card
//   title what you can do now, short enough for one line on a small phone
//   text  one sentence of explanation, for the list
//   go    optional: key in NEWS_ACTIONS (js/app.js) that opens the feature, with `button` as its label
// The card shows the first three unseen items, so put the most useful ones of a release on top.
import { safeGet, safeSet } from './space.js';

export const NEWS = [
  { id: 'sleep', at: '2026-12-25T05:06:00Z', icon: 'moon', tone: 'sleep', title: 'Slaapjes bijhouden',
    text: 'Zie hoe lang je baby slaapt of al wakker is.', go: 'sleep', button: 'Slaapje loggen' },
  { id: 'home-blocks', at: '2026-12-25T05:06:00Z', icon: 'sliders', tone: '', title: 'Kies zelf wat op Vandaag staat',
    text: 'Zet blokken aan of uit. Dat geldt voor iedereen die meelogt.', go: 'home', button: 'Blokken kiezen' },
  { id: 'diaper-temp', at: '2026-12-25T05:06:00Z', icon: 'thermometer', tone: 'temp', title: 'Temperatuur bij een luier',
    text: 'Vul bij het aanpassen van een luier meteen de temperatuur in.', go: 'diaper', button: 'Open laatste luier' },
  { id: 'feed-end', at: '2026-12-25T05:06:00Z', icon: 'bottle', tone: 'feed', title: 'Betere eindtijd bij borstvoeding',
    text: 'Rond je later af? Dan stelt de app het moment voor waarop je de timer stopte.' },
  { id: 'install', at: '2026-12-25T05:06:00Z', icon: 'phone-plus', tone: 'note', title: 'Hello You op je beginscherm',
    text: 'Open het als een gewone app, met uitleg per telefoon.', go: 'install', button: 'Laat zien hoe' },
];

const SEEN_KEY = 'babylog.newsSeen'; // ids, so items from two releases that cross each other both show
function seenIds() {
  try { return new Set(JSON.parse(safeGet(SEEN_KEY)) || []); } catch { return new Set(); }
}

// since: when this person started using the app (ISO time), or null if unknown.
export function unseenNews(since) {
  const seen = seenIds();
  const from = since ? new Date(since) : 0;
  return NEWS.filter(n => !seen.has(n.id) && new Date(n.at) > from);
}

export function markNewsSeen() {
  safeSet(SEEN_KEY, JSON.stringify(NEWS.map(n => n.id)));
}
