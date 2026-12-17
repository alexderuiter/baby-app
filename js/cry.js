// Huilbuien: heavy crying spells only (not every little cry or hunger crying).
// Each one is an entry of type 'cry' (kind 'cry') from occurred_at to ended_at (null while still crying).
// What was seen and what helped are stored as tags with a prefix: 'cs_<key>' and 'ch_<key>'.
//
// No diagnosis in the app. The "when to call" advice sticks to what these sources say:
// - JGZ-richtlijn Excessief huilen (2024), summary for parents: excessive crying is about babies under
//   5 months; crying peaks around 4 weeks and usually lessens from about 8 weeks; contact the
//   consultatiebureau sooner with fever or poor drinking; never shake (even once can cause brain damage);
//   seek help right away when it gets too much for you. The guideline starts from how parents experience
//   the crying, not from a fixed number of hours.
// - Thuisarts.nl (NHG), Mijn kind heeft koorts: under 3 months with a fever (38 °C or higher), call the
//   huisarts or huisartsenpost right away.
// - NHS, Colic: signs during crying (red face, clenched fists, knees pulled up or arched back, very windy,
//   hard to soothe); urgent when the cry is weak, high-pitched or doesn't sound like their normal cry;
//   see a doctor when you're worried, nothing works, you can't cope, the baby isn't growing as expected,
//   or there are still symptoms after 4 months.

export const CRY_SOURCES = [
  { label: 'JGZ-richtlijn Excessief huilen', url: 'https://www.jgzrichtlijnen.nl/wp-content/uploads/2025/11/20250915-Samenvatting-voor-ouders-JGZ-richtlijn-Excessief-huilen.pdf' },
  { label: 'Thuisarts: koorts', url: 'https://www.thuisarts.nl/koorts-bij-kinderen/mijn-kind-heeft-koorts' },
  { label: 'NHS: colic', url: 'https://www.nhs.uk/conditions/colic/' },
];

// What you saw during the crying spell.
export const CRY_SIGNS = {
  inconsolable: 'Ontroostbaar',
  red_face: 'Rood aangelopen',
  legs: 'Beentjes optrekken',
  arched: 'Holle rug',
  fists: 'Vuistjes gebald',
  windy: 'Veel windjes',
  odd: 'Huilt anders dan anders',
};
// What helped (or "Niets hielp").
export const CRY_HELP = {
  feed: 'Voeding',
  carry: 'Dragen',
  rock: 'Wiegen',
  burp: 'Boertje',
  pacifier: 'Speen',
  calm: 'Rust, prikkels weg',
  skin: 'Huid op huid',
  walk: 'Wandelen',
  nothing: 'Niets hielp',
};

export const signsOf = e => (e?.tags || []).filter(t => t.startsWith('cs_')).map(t => t.slice(3)).filter(k => k in CRY_SIGNS);
export const helpOf = e => (e?.tags || []).filter(t => t.startsWith('ch_')).map(t => t.slice(3)).filter(k => k in CRY_HELP);
export const cryTags = (tags, signs, help) => [
  ...(tags || []).filter(t => !t.startsWith('cs_') && !t.startsWith('ch_')),
  ...signs.map(k => `cs_${k}`),
  ...help.map(k => `ch_${k}`),
];

// Milliseconds of crying of one entry inside [from, to) (a running spell counts up to now).
export function cryOverlap(e, from, to, now = Date.now()) {
  const s = new Date(e.occurred_at).getTime();
  const end = e.ended_at ? new Date(e.ended_at).getTime() : now;
  return Math.max(0, Math.min(end, to) - Math.max(s, from));
}

// Per day, oldest first: { from, ms, count } for `days` days ending today.
export function cryDays(cries, days, now = Date.now()) {
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - i);
    const from = d.getTime();
    const next = new Date(d); next.setDate(next.getDate() + 1);
    const to = next.getTime();
    let ms = 0, count = 0;
    for (const e of cries) {
      const o = cryOverlap(e, from, to, now);
      if (o > 0) ms += o;
      const s = new Date(e.occurred_at).getTime();
      if (s >= from && s < to) count++;
    }
    out.push({ from, ms, count });
  }
  return out;
}

// Most often ticked keys of a list of key arrays, most first: [[key, n], ...].
export function topKeys(lists, n = 3) {
  const counts = new Map();
  for (const l of lists) for (const k of l) counts.set(k, (counts.get(k) || 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, n);
}
