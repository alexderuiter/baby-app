// Body temperature: an entry of type 'temp' with the reading in temp_c (°C, one decimal) and the way it
// was measured as kind. Advice is kept to what medical sources agree on, nothing more:
// - Thuisarts.nl (NHG), "Mijn kind heeft koorts": fever is 38 °C or higher; a baby under 3 months with
//   fever: contact the GP straight away. Measure in the ear or in the bottom (rectal).
// - NHS, "How to take your baby's temperature": normal is about 36.4 °C; under 3 months and 38 °C or
//   higher, or 3 to 6 months and 39 °C or higher: urgent GP appointment. Ear thermometers can be less
//   accurate in babies; forehead strips measure the skin, not the body.
// - American Academy of Pediatrics (healthychildren.org): oral readings only from about 4 years old.

export const TEMP_SOURCES = [
  { label: 'Thuisarts: koorts bij kinderen', url: 'https://www.thuisarts.nl/kind-met-koorts/mijn-kind-heeft-koorts' },
  { label: 'NHS: temperatuur meten bij een baby', url: 'https://www.nhs.uk/baby/health/how-to-take-your-babys-temperature/' },
  { label: 'American Academy of Pediatrics', url: 'https://www.healthychildren.org/English/health-issues/conditions/fever/Pages/How-to-Take-a-Childs-Temperature.aspx' },
];

// Ways to measure, most common for babies in the Netherlands first. note: shown under the reading.
export const TEMP_METHODS = [
  { key: 'rectal', label: 'Anaal', note: '' },
  { key: 'ear', label: 'Oor', note: 'Een oorthermometer is bij jonge baby’s minder precies, zeker als hij niet goed in het oor zit. Twijfel je, meet dan anaal.' },
  { key: 'armpit', label: 'Oksel', note: 'In de oksel meet je vaak iets lager dan anaal. Twijfel je, meet dan anaal.' },
  { key: 'forehead', label: 'Voorhoofd', note: 'Op het voorhoofd meet je de huid, niet de lichaamstemperatuur. Dat is minder betrouwbaar: twijfel je, meet dan anaal.' },
  { key: 'mouth', label: 'Mond', note: 'In de mond meten is niet geschikt voor baby’s: de waarde klopt vaak niet. Meet liever anaal.' },
];
const BY_KEY = Object.fromEntries(TEMP_METHODS.map(m => [m.key, m]));
export const tempMethod = key => BY_KEY[key] || null;

const fmt = new Intl.NumberFormat('nl-NL', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const tempText = c => `${fmt.format(c)} °C`;

// Typed reading -> °C with one decimal, or null when it can't be a body temperature.
// "37,4", "37.4" and "374" (no comma) all read as 37,4 °C.
export function parseTemp(text) {
  const raw = String(text || '').trim().replace(',', '.').replace(/\s*°?\s*c?$/i, '');
  if (!/^\d+(\.\d+)?$/.test(raw)) return null;
  let n = Number(raw);
  if (!raw.includes('.') && n >= 300 && n <= 450) n /= 10;
  n = Math.round(n * 10) / 10;
  return n >= 30 && n <= 45 ? n : null;
}

// What a reading means. ageDays: baby's age at the measurement (null when the birth date is unknown).
// level: 'ok', 'watch' (keep an eye on it), 'call' (call the GP), 'urgent' (call the GP now);
// short: a few words for Vandaag and the logbook.
export function tempAdvice(c, ageDays) {
  if (c == null) return null;
  if (c < 36) {
    return { level: 'watch', short: 'Laag', text: 'Lager dan normaal. Meet nog een keer en kleed je baby warmer aan. Blijft het onder 36 °C, of is je baby slap of suf, bel dan de huisarts.' };
  }
  if (c < 37.5) return { level: 'ok', short: 'Normaal', text: 'Normaal. Een gezonde baby zit meestal tussen 36,5 en 37,5 °C, en dat schommelt over de dag.' };
  if (c < 38) return { level: 'watch', short: 'Verhoging', text: 'Verhoging, nog geen koorts (koorts is 38 °C of hoger). Meet later nog eens, op dezelfde manier.' };
  const young = ageDays != null && ageDays < 91;
  if (young) {
    return { level: 'urgent', short: 'Koorts: bel direct de huisarts', text: 'Koorts bij een baby jonger dan 3 maanden: bel direct de huisarts, buiten kantoortijd de huisartsenpost. Ook als je baby verder niet erg ziek lijkt.' };
  }
  if (ageDays == null) {
    return { level: 'call', short: 'Koorts', text: 'Koorts (38 °C of hoger). Is je baby jonger dan 3 maanden, bel dan direct de huisarts, buiten kantoortijd de huisartsenpost. Vul de geboortedatum in bij Instellingen, dan rekent de app dit zelf uit.' };
  }
  if (ageDays < 183 && c >= 39) {
    return { level: 'urgent', short: 'Koorts: bel vandaag de huisarts', text: 'Koorts van 39 °C of hoger bij een baby tussen 3 en 6 maanden: bel vandaag nog de huisarts, buiten kantoortijd de huisartsenpost.' };
  }
  return { level: 'call', short: 'Koorts', text: 'Koorts (38 °C of hoger). Let goed op hoe je baby is: drinkt en plast je baby genoeg, is je baby goed wakker te krijgen? Twijfel je of maak je je zorgen, bel dan de huisarts.' };
}
