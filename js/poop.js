// Poop colour of a dirty diaper, stored as one tag 'poo_<key>' in entries.tags (no migration needed).
//
// Advice is kept to what medical sources agree on, nothing more:
// - American Academy of Pediatrics, "The many colors of poop" (healthychildren.org): all shades of
//   yellow, green and brown are normal; black is normal only for the first poops (meconium); red may be
//   blood and should be checked; white or very pale poop can mean a liver problem, see a doctor soon.
// - Dutch guideline "Vroegdetectie en diagnose van galgangatresie" (richtlijnendatabase.nl) and the
//   JGZ-richtlijn Neonatale cholestase: discoloured (pale) stool needs urgent testing, because
//   biliary atresia is rare but treatment works best early.

export const POO_SOURCES = [
  { label: 'American Academy of Pediatrics', url: 'https://www.healthychildren.org/English/ages-stages/baby/Pages/The-Many-Colors-of-Poop.aspx' },
  { label: 'Richtlijn galgangatresie', url: 'https://richtlijnendatabase.nl/richtlijn/vroegdetectie_en_diagnose_van_galgangatresie/startpagina_-_vroegdetectie_en_diagnose_van_galgangatresie.html' },
];

// Most common first.
export const POO_COLORS = [
  { key: 'yellow', label: 'Geel', hex: '#D9AB2E' },
  { key: 'green', label: 'Groen', hex: '#748A3A' },
  { key: 'brown', label: 'Bruin', hex: '#8B5A2B' },
  { key: 'black', label: 'Zwart', hex: '#2B2522' },
  { key: 'red', label: 'Rood', hex: '#B8352B' },
  { key: 'pale', label: 'Wit/grijs', hex: '#E7E2D6' },
];
const BY_KEY = Object.fromEntries(POO_COLORS.map(c => [c.key, c]));

export const pooOf = e => {
  const t = (e?.tags || []).find(x => x.startsWith('poo_'));
  return t && BY_KEY[t.slice(4)] ? t.slice(4) : null;
};
export const pooColor = key => BY_KEY[key] || null;
export const withPoo = (tags, key) => [...(tags || []).filter(t => !t.startsWith('poo_')), ...(key ? [`poo_${key}`] : [])];

// What a colour means. ageDays: baby's age at the diaper (null when the birth date is unknown).
// level: 'ok' (normal), 'call' (call the GP), 'urgent' (call the GP today); short: a few words for Vandaag.
export function pooAdvice(key, ageDays) {
  switch (key) {
    case 'yellow':
      return { level: 'ok', short: 'Normaal', text: 'Normaal. Mosterdgeel, soms met korreltjes, zie je veel bij borstvoeding.' };
    case 'green':
      return { level: 'ok', short: 'Normaal', text: 'Normaal. Alle tinten geel, groen en bruin zijn gewone babypoep.' };
    case 'brown':
      return { level: 'ok', short: 'Normaal', text: 'Normaal. Geelbruin tot bruin zie je vaak bij flesvoeding en later bij vast eten.' };
    case 'black':
      if (ageDays != null && ageDays < 4) {
        return { level: 'ok', short: 'Normaal', text: 'Normaal in de eerste dagen: dit is meconium, de eerste poep. Daarna wordt het groener en geler.' };
      }
      return {
        level: 'call',
        short: ageDays == null ? 'Zwart na de eerste dagen? Bel de huisarts' : 'Bel de huisarts',
        text: ageDays == null
          ? 'In de eerste dagen normaal (meconium, de eerste poep). Is de poep daarna nog zwart, bel dan de huisarts: het kan oud bloed zijn.'
          : 'Bel de huisarts. Na de eerste dagen kan zwarte poep oud bloed zijn, dat moet een arts bekijken.',
      };
    case 'red':
      return { level: 'call', short: 'Bel de huisarts', text: 'Bel de huisarts. Rood kan bloed zijn, en bloed in de poep moet een arts altijd bekijken. Vaak is de oorzaak onschuldig, zoals ingeslikt bloed van een kloofje in de tepel. Bewaar de luier of maak een foto.' };
    case 'pale':
      return { level: 'urgent', short: 'Bel vandaag nog de huisarts', text: 'Bel vandaag nog de huisarts (buiten kantoortijd de huisartsenpost). Witte, grijze of heel bleke poep kan wijzen op een probleem met de lever of galwegen. Dat is zeldzaam, maar dan is snel onderzoek belangrijk. Neem de luier of een foto mee.' };
    default:
      return null;
  }
}
