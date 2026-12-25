// Sleep: an entry of type 'sleep' (kind 'sleep') from occurred_at to ended_at (null while still asleep).
// No advice about how much a baby should sleep; the app only shows what was logged.

const DAY = 86400000;
const startMs = e => new Date(e.occurred_at).getTime();
const endMs = (e, now) => (e.ended_at ? new Date(e.ended_at).getTime() : now);

// Milliseconds asleep inside [from, to). Overlapping entries (both caregivers logged the same nap) count once.
export function sleepIn(list, from, to, now = Date.now()) {
  const spans = list.map(e => [Math.max(from, startMs(e)), Math.min(to, endMs(e, now))])
    .filter(([s, e]) => e > s).sort((a, b) => a[0] - b[0]);
  let total = 0, until = -Infinity;
  for (const [s, e] of spans) {
    total += Math.max(0, e - Math.max(s, until));
    until = Math.max(until, e);
  }
  return total;
}

// The finished sleep the baby woke up from last.
export function lastSleep(list) {
  return list.filter(e => e.ended_at).reduce((a, b) => (!a || endMs(b) > endMs(a) ? b : a), null);
}

// Milliseconds awake between the sleep before `e` and `e` itself; null when there is none, or it's still running.
export function awakeBefore(e, list) {
  const s = startMs(e);
  const before = list.filter(x => x.id !== e.id && startMs(x) <= s);
  if (!before.length || before.some(x => !x.ended_at)) return null;
  return s - Math.max(...before.map(x => endMs(x)));
}

// Keeps the start within the 24 hours before the end while someone changes one of the two times.
// which: 'start' | 'end', the one just changed; before: its previous value; end: null while still asleep.
// - a typed time: the start moves to the day that fits (23:30 before 06:45 is the evening before);
// - another day: the other time moves along by as many days;
// - a step past the other time: the start stops at the end.
export function alignSleep({ which, via, start, end, before, now }) {
  const shift = (t, days) => { const d = new Date(t); d.setDate(d.getDate() + days); return d.getTime(); };
  if (via === 'day' && before != null && end != null) {
    const days = Math.round(((which === 'start' ? start : end) - before) / DAY);
    if (which === 'start') end = shift(end, days); else start = shift(start, days);
  }
  const ref = end ?? now;
  if (via === 'step') return { start: Math.min(start, ref), end };
  // Compare in whole minutes: the pickers show no seconds.
  while (start - ref >= 60000) start = shift(start, -1);
  while (ref - start >= DAY) start = shift(start, 1);
  return { start, end };
}
