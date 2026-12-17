// Display units. Data is always stored metric (ml, grams); this only changes what you see and type.
// A per-device choice (localStorage), so one caregiver can use ounces while another keeps ml.
//   volume: 'ml' | 'us' (US fl oz, 29,57 ml) | 'uk' (UK/imperial fl oz, 28,41 ml)
//   weight: 'kg' (kilo en gram) | 'lb' (pound en ounce, 1 lb = 16 oz)

const KEY = 'babylog.units';
export const ML_PER_OZ = { us: 29.5735, uk: 28.4131 };
export const G_PER_LB = 453.59237;
export const G_PER_OZ = G_PER_LB / 16;

let prefs = load();
function load() {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { volume: ['ml', 'us', 'uk'].includes(p.volume) ? p.volume : 'ml', weight: p.weight === 'lb' ? 'lb' : 'kg' };
  } catch { return { volume: 'ml', weight: 'kg' }; }
}
export const units = () => ({ ...prefs });
export function setUnits(next) {
  prefs = { ...prefs, ...next };
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* private mode */ }
}

const num = (n, max = 1) => new Intl.NumberFormat('nl-NL', { maximumFractionDigits: max }).format(n);
// "4,5" / "4.5" -> 4.5
export const parseNum = t => Number(String(t).trim().replace(',', '.'));

// ---------- volume ----------
export const isOz = () => prefs.volume !== 'ml';
export const volUnit = () => (isOz() ? 'fl oz' : 'ml');
// ml -> number in the chosen unit (ounces to one decimal).
export const toVol = ml => (isOz() ? Math.round((ml / ML_PER_OZ[prefs.volume]) * 10) / 10 : Math.round(ml));
export const fromVol = v => Math.round(isOz() ? v * ML_PER_OZ[prefs.volume] : v);
export const vol = ml => `${num(toVol(ml))} ${volUnit()}`;
export const volNum = ml => num(toVol(ml));

// ---------- weight ----------
export const isLb = () => prefs.weight === 'lb';
const gramFmt = new Intl.NumberFormat('nl-NL');
function lbOz(g) {
  let lb = Math.floor(g / G_PER_LB);
  let oz = Math.round((g - lb * G_PER_LB) / G_PER_OZ);
  if (oz === 16) { lb++; oz = 0; }
  return { lb, oz };
}
// 3850 -> "3.850 g" or "8 lb 8 oz".
export function weight(g) {
  if (!isLb()) return `${gramFmt.format(g)} g`;
  const { lb, oz } = lbOz(g);
  return lb ? `${lb} lb ${oz} oz` : `${oz} oz`;
}
// Differences: "+150 g" / "+5,3 oz" / "+1 lb 2 oz".
export function weightDiff(g) {
  const sign = g > 0 ? '+' : g < 0 ? '−' : '±';
  const a = Math.abs(g);
  if (!isLb()) return `${sign}${gramFmt.format(a)} g`;
  if (a < G_PER_LB) return `${sign}${num(a / G_PER_OZ)} oz`;
  return `${sign}${weight(a)}`;
}
// Per-day gain: "+30 g" / "+1,1 oz".
export const weightPerDay = g => (isLb() ? `${g >= 0 ? '+' : '−'}${num(Math.abs(g) / G_PER_OZ)} oz` : `${g >= 0 ? '+' : '−'}${gramFmt.format(Math.round(Math.abs(g)))} g`);
// For charts: grams -> number on the axis, and the axis label.
export const chartWeight = g => (isLb() ? g / G_PER_LB : g / 1000);
export const chartUnit = () => (isLb() ? 'lb' : 'kg');
// What goes in the weight field when editing.
export const weightInputValue = g => (isLb() ? weight(g) : String(g));

// Typed weight -> grams, or null when it can't be a baby's weight.
// Metric: "3850", "3.850", "3850 g" -> 3850; "3,85", "3.85", "3,85 kg" -> 3850.
// Pounds: "8 lb 8 oz", "8lb8", "8 8", "8,5" (pound), "8,5 lb", "136 oz". An explicit "g" or "kg" still works.
export function parseWeight(text) {
  const raw = String(text || '').trim().toLowerCase();
  if (!raw) return null;
  const ok = n => (n >= 300 && n <= 30000 ? Math.round(n) : null);
  if (isLb() && !/k?g\s*$/.test(raw)) {
    const N = '(\\d+(?:[.,]\\d+)?)';
    let m = raw.match(new RegExp(`^${N}(?:\\s*(?:lbs?|pond)\\s*|\\s+)${N}\\s*(?:oz|ons)?$`));
    if (m) {
      const lb = parseNum(m[1]); const oz = parseNum(m[2]);
      return oz < 16 ? ok(lb * G_PER_LB + oz * G_PER_OZ) : null;
    }
    m = raw.match(new RegExp(`^${N}\\s*(lbs?|pond|oz|ons)?$`));
    if (!m) return null;
    const n = parseNum(m[1]);
    return /oz|ons/.test(m[2] || '') ? ok(n * G_PER_OZ) : ok(n * G_PER_LB);
  }
  let t = raw.replace(/\s+/g, '');
  const kg = t.endsWith('kg');
  t = t.replace(/kg$|g$/, '');
  if (!/^\d+([.,]\d+)?$/.test(t)) return null;
  // "3.850" (Dutch thousands dot, three digits after it) means grams, "3.85" means kilos.
  if (!kg && /^\d{1,2}\.\d{3}$/.test(t)) t = t.replace('.', '');
  let n = Number(t.replace(',', '.'));
  if (kg || n < 30) n *= 1000;
  return ok(n);
}
