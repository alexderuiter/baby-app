import { openStore, isShared } from './store.js';
import { localSpaceId, safeGet, safeSet, safeRemove } from './space.js';
import { TimePicker, AmountStepper } from './pickers.js';
import * as growth from './growth.js';
import * as U from './units.js';
import { POO_COLORS, POO_SOURCES, pooOf, pooColor, withPoo, pooAdvice } from './poop.js';
import { TEMP_METHODS, TEMP_SOURCES, tempMethod, tempText, parseTemp, tempAdvice } from './temp.js';
import { sleepIn, lastSleep, awakeBefore, alignSleep } from './sleep.js';
import { CRY_SIGNS, CRY_HELP, CRY_SOURCES, signsOf, helpOf, cryTags, cryDays, topKeys } from './cry.js';
import { HOME_BLOCKS, blockShown } from './home.js';
import { NEWS, unseenNews, markNewsSeen } from './news.js';

const $ = sel => document.querySelector(sel);
const NAME_KEY = 'babylog.name';
const BOTTLE_KEY = 'babylog.lastBottle';
const INTERVAL_KEY = 'babylog.intervalHours';
const MILK_KEY = 'babylog.lastMilk';
const BIRTH_KEY = 'babylog.birth';
const SEX_KEY = 'babylog.sex';
const HOME_KEY = 'babylog.home';
const MIN = 60000;
const HOUR = 60 * MIN;

const LABELS = {
  feed: { session: 'Voeding', left: 'Borst · links', right: 'Borst · rechts', bottle: 'Fles' },
  diaper: { wet: 'Natte luier', dirty: 'Poepluier', both: 'Natte luier + poep' },
  alcohol: { beer: 'Glas bier', wine: 'Glas wijn', spirits: 'Glas sterke drank' },
  cry: { cry: 'Huilbui' },
  sleep: { sleep: 'Slaap' },
};
// Standard end-of-feed options. Stored as these keys in entries.tags.
const TAGS_HOW = {
  good: 'Goed gedronken',
  bottle_empty: 'Fles leeg',
  bottle_left: 'Fles niet leeg',
  wanted_more: 'Wilde nog meer',
  satisfied: 'Tevreden',
  spit_up: 'Gespuugd',
  latch: 'Moeite met aanhappen',
};
const TAGS_BABY = {
  sleepy: 'Slaperig',
  alert: 'Actief / alert',
  fussy: 'Onrustig',
  crying: 'Huilerig',
};
const TAG_LABELS = { ...TAGS_HOW, ...TAGS_BABY };
// What is in the bottle. Stored as one of these keys in entries.tags (no extra column needed).
const MILK = { milk_breast: 'Moedermelk', milk_formula: 'Kunstvoeding' };
const milkOf = e => (e?.tags || []).find(t => t in MILK) || null;
const lastMilk = () => (safeGet(MILK_KEY) in MILK ? safeGet(MILK_KEY) : 'milk_breast');
// Tags with the milk type replaced (or removed when there is no bottle).
const withMilk = (tags, milk) => [...(tags || []).filter(t => !(t in MILK)), ...(milk ? [milk] : [])];
function milkButtons(selected) {
  return Object.entries(MILK).map(([key, label]) =>
    `<button type="button" data-milk="${key}" aria-pressed="${selected === key}">${label}</button>`).join('');
}

// Daily vitamin drops: one entry (type 'vitamin', kind 'k' | 'd') per day that it was given.
const VITAMINS = { k: 'Vitamine K', d: 'Vitamine D' };
// Washing: one entry (type 'bath', kind 'bath' | 'shower') per day the baby was washed that way.
const WASH = { bath: 'Bad', shower: 'Douche' };
const VIT_REMIND_HOUR = 18; // from this hour on, remind if one isn't ticked off yet today

let store;
let entries = [];
let weights = [];     // every weighing, newest first (loaded separately: they are rare but needed in full)
let lengths = [];     // every length measurement, newest first (loaded separately, like weights)
let notes = [];       // every daily note, newest first (loaded separately, like weights)
let baths = [];       // latest baths/showers (loaded separately: the last one may be older than `entries`)
let cries = [];       // crying spells of the last 5 weeks (loaded separately, for the overview)
let undoTimer;
let cloud;            // js/cloud.js, loaded in shared mode only
let me = null;        // shared mode: { user, space: { id, name, myName, role }, spaces: [...] }
let members = new Map(); // user_id -> { display_name, role }
let membersLoadedAt = 0;

// Your name: per space in shared mode, per device in local mode.
const myName = () => (me ? me.space.myName : safeGet(NAME_KEY)) || null;

// Who logged an entry: their current name if they're still a caregiver, else the name saved with it.
function nameFor(e) {
  return members.get(e.created_by_user)?.display_name || e.created_by || '';
}
let dayOffset = 0; // 0 = today, -1 = yesterday, ...

// ---------- formatting ----------
const timeFmt = new Intl.DateTimeFormat('nl-NL', { hour: '2-digit', minute: '2-digit' });
const dayFmt = new Intl.DateTimeFormat('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' });
const fmtTime = iso => timeFmt.format(new Date(iso));

function duration(ms) {
  const min = Math.max(0, Math.floor(ms / MIN));
  if (min < 1) return 'zojuist';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h < 24) return m ? `${h}u ${m}m` : `${h}u`;
  const d = Math.floor(h / 24);
  return `${d}d ${h % 24}u`;
}
const spanText = ms => duration(ms).replace('zojuist', '<1 min'); // how long something took
const ago = iso => {
  const d = duration(Date.now() - new Date(iso));
  return d === 'zojuist' ? d : `${d} geleden`;
};
const clock = sec => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
const minutes = sec => Math.round((sec || 0) / 60);

function intervalHours() {
  const v = Number(safeGet(INTERVAL_KEY));
  return v >= 1 && v <= 8 ? v : 3;
}

const isVitamin = e => e.type === 'vitamin';
const isBath = e => e.type === 'bath';
const isWeight = e => e.type === 'weight';
const isLength = e => e.type === 'length';
const isGrowth = e => isWeight(e) || isLength(e); // measurements: no part of the day's care
const isNote = e => e.type === 'note';
const isAlcohol = e => e.type === 'alcohol';
const isCry = e => e.type === 'cry';
const isSleep = e => e.type === 'sleep';
const isTemp = e => e.type === 'temp';
const isSession = e => e.type === 'feed' && e.kind === 'session';
const isRunning = e => isSession(e) && !e.ended_at;

// Seconds on one breast, including a timer that is still running.
function sideSeconds(e, side) {
  let sec = e[`${side}_sec`] || 0;
  if (e.timer_side === side && e.timer_started_at) {
    sec += Math.max(0, (Date.now() - new Date(e.timer_started_at)) / 1000);
  }
  return sec;
}

// Inline SVG icon from the sprite in index.html.
const icon = name => `<svg class="i" aria-hidden="true"><use href="#i-${name}"/></svg>`;

// Superluier: a diaper change where the baby peed or pooped again while being changed.
const isSuper = e => e.type === 'diaper' && !!e.super_diaper;

function describe(e) {
  if (isWeight(e)) return `Gewicht · ${grams(e.weight_g)}`;
  if (isLength(e)) return `Lengte · ${cm(e.length_mm)}`;
  if (isTemp(e)) return `Temperatuur · ${tempText(e.temp_c)}${tempMethod(e.kind) ? ` ${tempMethod(e.kind).label.toLowerCase()}` : ''}`;
  if (isCry(e)) return e.ended_at ? `Huilbui · ${cryDur(new Date(e.ended_at) - new Date(e.occurred_at))}` : 'Huilbui';
  if (isSleep(e)) return e.ended_at ? `Slaap · ${spanText(new Date(e.ended_at) - new Date(e.occurred_at))}` : 'Slaap';
  if (isSession(e)) {
    const parts = [];
    // Breast minutes in the order they were given: the side the feed began with comes first.
    const mins = { left: minutes(sideSeconds(e, 'left')), right: minutes(sideSeconds(e, 'right')) };
    const first = firstSideOf(e);
    const order = first === 'right' ? ['right', 'left'] : ['left', 'right'];
    const given = order.filter(side => mins[side]);
    given.forEach((side, i) => parts.push(`${first && given.length > 1 ? (i === 0 ? 'eerst ' : 'dan ') : ''}${side === 'left' ? 'L' : 'R'} ${mins[side]} min`));
    if (e.amount_ml) {
      const milk = milkOf(e);
      parts.push(`fles ${U.vol(e.amount_ml)}${milk ? ` ${MILK[milk].toLowerCase()}` : ''}`);
    }
    return parts.length ? `Voeding · ${parts.join(' · ')}` : 'Voeding';
  }
  let text = (LABELS[e.type] ?? DAILY[e.type]?.labels)?.[e.kind] ?? e.kind;
  if (e.amount_ml) text += ` · ${U.vol(e.amount_ml)}`;
  const poo = e.type === 'diaper' && pooOf(e);
  if (poo) text += ` · ${pooColor(poo).label.toLowerCase()}`;
  return text;
}

function startOfDay(offset = 0) {
  const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + offset);
  return d;
}

function dayLabel(date) {
  const diff = Math.round((startOfDay() - new Date(new Date(date).setHours(0, 0, 0, 0))) / 86400000);
  if (diff === 0) return 'Vandaag';
  if (diff === 1) return 'Gisteren';
  const s = dayFmt.format(date);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// Time pickers and millilitre steppers in the sheets (js/pickers.js).
const startPicker = new TimePicker($('#s-start'), { label: 'Begin' });
const endPicker = new TimePicker($('#s-end'), { label: 'Einde', nullable: true });
const editPicker = new TimePicker($('#edit-time'), { label: 'Tijd' });
const weightPicker = new TimePicker($('#weight-time'), { label: 'Gewogen op', steps: [-60, -15, -5, 5] });
const lengthPicker = new TimePicker($('#length-time'), { label: 'Gemeten op', steps: [-60, -15, -5, 5] });
const tempPicker = new TimePicker($('#temp-time'), { label: 'Gemeten om', steps: [-60, -15, -5, 5] });
const sheetMl = new AmountStepper($('#s-ml'));
const activeMl = new AmountStepper($('#session-bottle'));

// Show ml or fluid ounces in the bottle steppers and fields (Instellingen > Fles in).
function applyUnits() {
  const unit = U.isOz() ? { name: 'fl oz', ml: U.ML_PER_OZ[U.units().volume] } : { name: 'ml', ml: 1 };
  sheetMl.setUnit(unit);
  activeMl.setUnit(unit);
  document.querySelectorAll('[data-vol-unit]').forEach(el => { el.textContent = unit.name; });
}
applyUnits();

const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- age ----------
const DAY = 24 * HOUR;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const countFmt = new Intl.NumberFormat('nl-NL');

// { date: 'YYYY-MM-DD', time: 'HH:MM' | null } or null when not set.
function birth() {
  if (isShared) return me?.space.birthDate ? { date: me.space.birthDate, time: me.space.birthTime } : null;
  try {
    const b = JSON.parse(safeGet(BIRTH_KEY) || 'null');
    return b?.date ? b : null;
  } catch { return null; }
}

// "12 dagen oud", "3 weken en 2 dagen oud · 23 dagen", "4 maanden en 5 dagen oud · 130 dagen".
// Calendar based: the birth day is day 0, every midnight after it adds a day.
export function ageText(b, now = new Date()) {
  if (!b?.date) return null;
  const [y, m, d] = b.date.split('-').map(Number);
  const [hh, mm] = (b.time || '').split(':').map(Number);
  const born = b.time ? new Date(y, m - 1, d, hh, mm) : new Date(y, m - 1, d);
  if (born > now) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((today - new Date(y, m - 1, d)) / DAY);

  if (b.time && now - born < 2 * DAY) {
    const hours = Math.floor((now - born) / HOUR);
    return hours < 1 ? 'Net geboren' : `${plural(hours, 'uur', 'uur')} oud`;
  }
  if (days === 0) return 'Vandaag geboren';
  if (days < 14) return `${plural(days, 'dag', 'dagen')} oud`;

  const total = `${countFmt.format(days)} dagen`;
  const and = (a, b2) => (b2 ? `${a} en ${b2}` : a);
  if (days < 91) {
    const w = Math.floor(days / 7), r = days % 7;
    return `${and(plural(w, 'week', 'weken'), r && plural(r, 'dag', 'dagen'))} oud · ${total}`;
  }
  // Whole calendar months, then the days since the last "month birthday".
  let months = (today.getFullYear() - y) * 12 + today.getMonth() - (m - 1);
  if (today.getDate() < d) months -= 1;
  const monthDay = new Date(y, m - 1 + months, 1);
  monthDay.setDate(Math.min(d, new Date(monthDay.getFullYear(), monthDay.getMonth() + 1, 0).getDate()));
  const rest = Math.round((today - monthDay) / DAY);
  if (months < 12) {
    return `${and(plural(months, 'maand', 'maanden'), rest && plural(rest, 'dag', 'dagen'))} oud · ${total}`;
  }
  const years = Math.floor(months / 12), mo = months % 12;
  return `${and(plural(years, 'jaar', 'jaar'), mo && plural(mo, 'maand', 'maanden'))} oud · ${total}`;
}

function renderAge() {
  const text = ageText(birth());
  const el = $('#baby-age');
  el.textContent = text || 'Geboortedatum toevoegen';
  el.classList.toggle('add', !text);
  el.hidden = !store; // not before the log is open
  $('#samen-baby-age').textContent = text || 'Geboortedatum toevoegen';
  $('#samen-baby-name').textContent = me?.space?.name || 'Hello You';
}

// ---------- rendering ----------
const activeSession = () => entries.find(isRunning);
const lastFeed = () => entries.find(e => e.type === 'feed');

// Reopening a finished feed (baby wanted more a bit later): the session runs again and the
// breast timers continue from their totals. The old end and times are kept in a tag
// "reopen|<end>|<left>|<right>" so "Toch klaar" can put them back, also on the other phone.
const RESUME_WINDOW = 60 * MIN; // the shortcut on the feed card shows this long after the end
const REOPEN = 'reopen|';
const reopenInfo = e => {
  const t = (e?.tags || []).find(x => x.startsWith(REOPEN));
  if (!t) return null;
  const [, ended_at, l, r] = t.split('|');
  return { tag: t, ended_at, left_sec: Number(l) || 0, right_sec: Number(r) || 0 };
};
const withoutReopen = tags => (tags || []).filter(t => !t.startsWith(REOPEN));
// Every stretch the breast timer ran is kept as a tag "bout|<side>|<start>|<seconds>",
// so you can see afterwards how often and how long each side was given within one feed.
const BOUT = 'bout|';
const boutTag = (side, startIso, sec) => `${BOUT}${side}|${startIso}|${Math.round(sec)}`;
const boutsOf = e => (e?.tags || []).filter(t => t.startsWith(BOUT)).map(t => {
  const [, side, at, sec] = t.split('|');
  return { side, at, sec: Number(sec) || 0 };
}).sort((a, b) => new Date(a.at) - new Date(b.at));
// The breast a feed began with: chosen by hand in the feed sheet (tag "first_left"/"first_right"),
// else the side of the first timed stretch, else the side whose timer is running now.
// Null for feeds without timer history (entered afterwards, or logged before the stretches were kept).
const FIRST_TAGS = ['first_left', 'first_right'];
function firstSideOf(e) {
  const t = (e?.tags || []).find(x => FIRST_TAGS.includes(x));
  if (t) return t.slice(6);
  const b = boutsOf(e)[0];
  if (b) return b.side;
  return e?.timer_side || null;
}
const withFirst = (tags, side) => [...(tags || []).filter(t => !FIRST_TAGS.includes(t)), ...(side ? [`first_${side}`] : [])];
// The running stretch as a bout tag, or nothing when no timer runs (or it ran under 5 s, a mis-tap).
function runningBout(s) {
  if (!s.timer_side || !s.timer_started_at) return [];
  const sec = (Date.now() - new Date(s.timer_started_at)) / 1000;
  return sec >= 5 ? [boutTag(s.timer_side, s.timer_started_at, sec)] : [];
}
// When a running feed really ended, if we can tell: breast only and the timer is stopped, so the
// moment it last stopped (or the old end of a reopened feed that wasn't timed further).
// Null when a timer still runs, a bottle was given, or nothing was timed: then "now" is the best guess.
function lastPause(s, ml = s?.amount_ml) {
  if (!s || ml || s.timer_side) return null;
  const ends = boutsOf(s).map(b => +new Date(b.at) + b.sec * 1000);
  const reopened = reopenInfo(s);
  if (reopened) ends.push(+new Date(reopened.ended_at));
  const end = Math.max(...ends);
  return end >= +new Date(s.occurred_at) && end <= Date.now() ? new Date(end).toISOString() : null;
}
// The feed that can still be continued: the latest feed, a finished session, nothing running.
function resumable() {
  const f = lastFeed();
  return f && isSession(f) && f.ended_at && !activeSession() ? f : null;
}

function render() {
  renderAge();
  renderNews();
  renderStatus();
  renderToday();
  renderSamen();
  renderAlcohol();
  renderActive();
  renderSleep();
  renderCry();
  renderTemp();
  renderCryOverview();
  renderVitamins();
  renderWash();
  renderHome();
  renderWeight();
  renderLength();
  renderGrowth();
  renderDay();
}

function renderStatus() {
  const feed = lastFeed();
  const running = feed && isRunning(feed);
  const card = $('#feed-card');
  if (!feed) {
    $('#last-feed-ago').textContent = '–';
    $('#last-feed-detail').textContent = 'Nog niets gelogd';
    $('#next-feed').textContent = '';
  } else if (running) {
    $('#last-feed-ago').textContent = 'Nu bezig';
    $('#last-feed-detail').textContent = `Gestart om ${fmtTime(feed.occurred_at)} (${duration(Date.now() - new Date(feed.occurred_at))})${reopenInfo(feed) ? ', hervat' : ''}`;
    $('#next-feed').textContent = '';
  } else {
    $('#last-feed-ago').textContent = ago(feed.occurred_at);
    const span = feed.ended_at ? `${fmtTime(feed.occurred_at)}–${fmtTime(feed.ended_at)}` : fmtTime(feed.occurred_at);
    $('#last-feed-detail').textContent = `${span} · ${describe(feed).replace(/^Voeding · /, '')}`;
    const next = new Date(new Date(feed.occurred_at).getTime() + intervalHours() * HOUR);
    $('#next-feed').textContent = `Volgende rond ${timeFmt.format(next)}`;
  }
  const due = feed && !running && Date.now() - new Date(feed.occurred_at) >= intervalHours() * HOUR;
  card.classList.toggle('due', Boolean(due));
  renderRing(feed && !running ? feed : null);
  const r = resumable();
  const showResume = Boolean(r) && Date.now() - new Date(r.ended_at) < RESUME_WINDOW;
  $('#resume-feed').hidden = !showResume;
  if (showResume) $('#resume-feed-text').textContent = `Verder met voeding van ${fmtTime(r.occurred_at)}`;
  $('#next-feed').hidden = !due; // the ring shows the next time; the text only once it's due
  $('#due-banner').hidden = !due || !shown('feed');
  if (due) {
    $('#due-text').textContent =
      `De laatste voeding begon ${duration(Date.now() - new Date(feed.occurred_at))} geleden. Misschien tijd voor een voeding, als de baby eraan toe is.`;
  }

  renderVitaminBanner();

  const diaper = entries.find(e => e.type === 'diaper');
  $('#last-diaper-ago').textContent = diaper ? ago(diaper.occurred_at) : '–';
  $('#last-diaper-detail').textContent = diaper
    ? `${describe(diaper)}${isSuper(diaper) ? ' · superluier' : ''} om ${fmtTime(diaper.occurred_at)}`
    : 'Nog niets gelogd';
  renderPooRow(diaper);
  renderDiaperTemp(diaper);
}

// ---------- poop colour ----------
const isPoo = e => e?.type === 'diaper' && (e.kind === 'dirty' || e.kind === 'both');
const POO_ASK = 2 * HOUR;   // ask for the colour this long after a poop diaper
const POO_WARN = DAY;       // keep advice for a worrying colour on Vandaag this long
const swatch = c => `<span class="poo-sw poo-${c.key}" style="--sw:${c.hex}"></span>`;
const adviceFor = e => pooAdvice(pooOf(e), ageDays(e.occurred_at));

// Below the diaper buttons: "Kleur?" swatches right after a poop diaper, or the advice for a worrying colour.
function renderPooRow(diaper) {
  const row = $('#poo-row');
  const age = diaper ? Date.now() - new Date(diaper.occurred_at) : Infinity;
  const key = isPoo(diaper) ? pooOf(diaper) : null;
  const advice = key ? adviceFor(diaper) : null;
  let html = '';
  if (isPoo(diaper) && !key && age < POO_ASK) {
    html = `<span class="poo-ask">Kleur?</span><span class="poo-swatches">${POO_COLORS.map(c =>
      `<button type="button" class="poo-btn" data-poo="${c.key}" aria-label="${c.label}" title="${c.label}">${swatch(c)}</button>`).join('')}</span>`;
  } else if (advice && advice.level !== 'ok' && age < POO_WARN) {
    html = `<button type="button" class="poo-alert ${advice.level}" data-poo-open>${swatch(pooColor(key))}<span>${escapeHtml(advice.short)}</span>${icon('chevron-right')}</button>`;
  }
  row.hidden = !html;
  row.dataset.id = diaper?.id || '';
  if (row.dataset.html !== html) { row.dataset.html = html; row.innerHTML = html; }
}
$('#poo-row').addEventListener('click', async ev => {
  const id = $('#poo-row').dataset.id;
  const e = entries.find(x => x.id === id);
  if (!e) return;
  if (ev.target.closest('[data-poo-open]')) { openEntry(id); return; }
  const btn = ev.target.closest('[data-poo]');
  if (!btn) return;
  try {
    await patchEntry(id, { tags: withPoo(e.tags, btn.dataset.poo) });
    const advice = adviceFor({ ...e, tags: withPoo(e.tags, btn.dataset.poo) });
    // A worrying colour: open the sheet so the advice is read in full.
    if (advice && advice.level !== 'ok') openEntry(id);
    else toast(`Opgeslagen: ${pooColor(btn.dataset.poo).label.toLowerCase()} · ${advice.short.toLowerCase()}`);
  } catch (err) { fail(err); }
});

// Colour choice in the diaper edit sheet.
let editPoo = null;
function renderEditPoo() {
  const kind = $('#edit-kind [aria-pressed="true"]')?.dataset.kind;
  const show = !!editing && editing.type === 'diaper' && (kind === 'dirty' || kind === 'both');
  $('#edit-poo').hidden = !show;
  if (!show) return;
  $('#edit-poo-grid').innerHTML = POO_COLORS.map(c =>
    `<button type="button" data-poo="${c.key}" aria-pressed="${c.key === editPoo}">${swatch(c)}<span>${c.label}</span></button>`).join('');
  const advice = editPoo ? pooAdvice(editPoo, ageDays(editing.occurred_at)) : null;
  const el = $('#edit-poo-advice');
  el.hidden = !advice;
  if (advice) {
    el.className = `poo-advice ${advice.level}`;
    el.innerHTML = `${escapeHtml(advice.text)}<small>Bron: ${POO_SOURCES.filter((s, i) => i === 0 || editPoo === 'pale').map(s =>
      `<a href="${s.url}" target="_blank" rel="noopener">${escapeHtml(s.label)}</a>`).join(' en ')}. Twijfel je, bel dan altijd de huisarts.</small>`;
  }
}
$('#edit-poo-grid').addEventListener('click', ev => {
  const btn = ev.target.closest('[data-poo]');
  if (!btn) return;
  // Tap the chosen colour again to clear it.
  editPoo = editPoo === btn.dataset.poo ? null : btn.dataset.poo;
  renderEditPoo();
});

// Ring next to the last feed: fills up from the start of the last feed to the expected next one.
function renderRing(feed) {
  const el = $('#feed-ring');
  el.hidden = !feed;
  if (!feed) { el.dataset.html = ''; el.innerHTML = ''; return; }
  const total = intervalHours() * HOUR;
  const frac = Math.min(1, Math.max(0, (Date.now() - new Date(feed.occurred_at)) / total));
  const next = new Date(new Date(feed.occurred_at).getTime() + total);
  const c = 2 * Math.PI * 36;
  const html = `<svg viewBox="0 0 84 84" aria-hidden="true"><circle class="track" cx="42" cy="42" r="36"/>
    <circle class="fill" cx="42" cy="42" r="36" stroke-dasharray="${(frac * c).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 42 42)"/></svg>
    <span><small>${frac >= 1 ? 'was' : 'volgende'}</small><b>${timeFmt.format(next)}</b></span>`;
  if (el.dataset.html !== html) { el.dataset.html = html; el.innerHTML = html; }
}

// Small "Vandaag" widget: today's totals, tap to open the day in the log.
function renderToday() {
  const from = startOfDay(0);
  const today = entries.filter(e => new Date(e.occurred_at) >= from);
  const feeds = today.filter(e => e.type === 'feed').length;
  const diapers = today.filter(e => e.type === 'diaper').length;
  const html = `<span><b>${feeds}</b><small>${feeds === 1 ? 'voeding' : 'voedingen'}</small></span>
    <span><b>${diapers}</b><small>${diapers === 1 ? 'luier' : 'luiers'}</small></span>`;
  const el = $('#today-nums');
  if (el.dataset.html !== html) { el.dataset.html = html; el.innerHTML = html; }
}

const initial = name => escapeHtml((name || '?').trim().charAt(0).toUpperCase() || '?');
const LAST_WORD = { feed: 'voeding', diaper: 'luier', vitamin: 'vitamine', bath: 'wassen', weight: 'weging', length: 'lengte', temp: 'temperatuur', note: 'notitie', alcohol: 'glas', cry: 'huilbui', sleep: 'slaapje' };
const AVATAR_TONES = ['ink', 'teal', 'coral', 'indigo', 'amber'];

// Samen tab: the baby, the caregivers and a few settings at a glance.
function renderSamen() {
  $('#samen-interval').textContent = `na ${String(intervalHours()).replace('.', ',')} uur`;
  $('#samen-myname').textContent = myName() || 'nog niet ingevuld';
  let people;
  if (isShared && me) {
    people = [...members.values()].map((m, i) => ({
      name: m.display_name, me: m.user_id === me.user.id, owner: m.role === 'owner', tone: AVATAR_TONES[i % AVATAR_TONES.length],
      last: entries.find(e => e.created_by_user === m.user_id),
    }));
  } else {
    people = [{ name: myName() || 'Jij', me: true, tone: 'ink', last: entries[0] }];
  }
  const html = people.map(p => `<li><span class="avatar ${p.tone}" aria-hidden="true">${initial(p.name)}</span>
    <span class="who"><b>${escapeHtml(p.name)}</b>${p.me ? ' (jij)' : ''}${p.owner ? ' · beheerder' : ''}
    <small>${p.last ? `Laatst: ${LAST_WORD[p.last.type] || 'iets'} om ${fmtTime(p.last.occurred_at)}` : 'Nog niets gelogd'}</small></span></li>`).join('');
  const list = $('#samen-people');
  if (list.dataset.html !== html) { list.dataset.html = html; list.innerHTML = html; }
  $('#samen-invite-text').textContent = isShared ? 'Iemand uitnodigen' : 'Delen met anderen';
  const avatars = isShared && people.length > 1
    ? people.slice(0, 3).map(p => `<span class="avatar ${p.tone}">${initial(p.name)}</span>`).join('') : '';
  const av = $('#header-avatars');
  if (av.dataset.html !== avatars) { av.dataset.html = avatars; av.innerHTML = avatars; }
}

// ---------- tabs ----------
const TABS = ['vandaag', 'logboek', 'groei', 'samen'];
const TAB_KEY = 'babylog.tab';
function showTab(name) {
  if (!TABS.includes(name)) name = 'vandaag';
  for (const p of document.querySelectorAll('.panel')) p.hidden = p.dataset.panel !== name;
  for (const t of document.querySelectorAll('.tab')) {
    if (t.dataset.tab === name) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
  }
  try { sessionStorage.setItem(TAB_KEY, name); } catch { /* private mode */ }
  $('#scroller')?.scrollTo({ top: 0 });
}

// ---------- vitamins ----------
// All entries of one type and kind on a day (offset 0 = today, -1 = yesterday, ...).
function dailyOn(type, kind, offset) {
  const from = startOfDay(offset), to = startOfDay(offset + 1);
  return entries.filter(e => e.type === type && e.kind === kind &&
    new Date(e.occurred_at) >= from && new Date(e.occurred_at) < to);
}
const vitaminsOn = (kind, offset) => dailyOn('vitamin', kind, offset);

function vitaminButtons(offset) {
  return Object.entries(VITAMINS).map(([kind, label]) => {
    const done = vitaminsOn(kind, offset).at(-1); // the first one given that day
    const sub = done
      ? [offset === 0 ? fmtTime(done.occurred_at) : 'Gegeven', nameFor(done)].filter(Boolean).join(' · ')
      : 'Nog niet gegeven';
    return `<button type="button" class="vit-btn" data-kind="${kind}" data-offset="${offset}" aria-pressed="${Boolean(done)}">
      ${icon(done ? 'circle-check' : 'circle')}<span><b>${label}</b><small>${escapeHtml(sub)}</small></span>
    </button>`;
  }).join('');
}

function renderVitamins() {
  const el = $('#vit-today');
  const html = vitaminButtons(0);
  if (el.dataset.html !== html) { el.dataset.html = html; el.innerHTML = html; }
}

function renderVitaminBanner() {
  const missing = Object.keys(VITAMINS).filter(k => !vitaminsOn(k, 0).length);
  const show = shown('vitamin') && new Date().getHours() >= VIT_REMIND_HOUR && missing.length > 0;
  $('#vit-banner').hidden = !show;
  if (!show) return;
  const text = missing.length === 2
    ? 'Vitamine K en D zijn vandaag nog niet gegeven.'
    : `${VITAMINS[missing[0]]} is vandaag nog niet gegeven.`;
  const btns = missing.map(k => `<button type="button" class="banner-btn" data-kind="${k}" data-offset="0">${
    missing.length === 2 ? `${k.toUpperCase()} afvinken` : 'Afvinken'}</button>`).join('');
  const html = `${icon('bell')}<div><span>${text}</span><div class="banner-actions">${btns}</div></div>`;
  const el = $('#vit-banner');
  if (el.dataset.html !== html) { el.dataset.html = html; el.innerHTML = html; }
}

// Tick off (or undo) a daily item (vitamin, bath) for a day. Past days are stored at noon of that day.
const DAILY = {
  vitamin: { labels: VITAMINS, on: 'afgevinkt', off: 'weggehaald', db: 'vitamines' },
  bath: { labels: WASH, on: 'gelogd', off: 'weggehaald', db: 'wassen' },
};
async function toggleDaily(type, kind, offset, btn) {
  flash(btn);
  const given = dailyOn(type, kind, offset);
  const { labels, on, off, db } = DAILY[type];
  const label = labels[kind];
  try {
    if (given.length) {
      for (const e of given) await store.remove(e.id);
      entries = entries.filter(e => !given.includes(e));
      baths = baths.filter(b => !given.some(e => e.id === b.id));
      render();
      toast(`${label} ${off}`, async () => {
        for (const e of given) { const { id, created_at, space_id, ...rest } = e; await store.add(rest); }
        await refresh();
      });
    } else {
      let at = new Date();
      if (offset !== 0) { at = startOfDay(offset); at.setHours(12); }
      const row = await addEntry({ type, kind, occurred_at: at.toISOString() });
      loggedToast(row, `${label} ${on}`);
    }
  } catch (err) {
    console.error(err);
    toast(/check constraint|violates/i.test(err.message)
      ? `Niet opgeslagen: de database moet nog bijgewerkt worden voor ${db}.`
      : `Niet opgeslagen: ${err.message}`);
  }
}

// ---------- washing (bath or shower) ----------
function washButtons(offset) {
  return Object.entries(WASH).map(([kind, label]) => {
    const done = dailyOn('bath', kind, offset).at(-1);
    const sub = done
      ? [offset === 0 ? fmtTime(done.occurred_at) : 'Gedaan', nameFor(done)].filter(Boolean).join(' · ')
      : 'Nog niet';
    return `<button type="button" class="vit-btn wash-btn" data-type="bath" data-kind="${kind}" data-offset="${offset}" aria-pressed="${Boolean(done)}">
      ${icon(kind === 'bath' ? 'bath' : 'shower-head')}<span><b>${label}</b><small>${escapeHtml(sub)}</small></span>
    </button>`;
  }).join('');
}

// How many days ago the baby was last washed (bath or shower), counted in calendar days.
function washSince() {
  const ids = new Set();
  const all = [...entries.filter(isBath), ...baths].filter(e => !ids.has(e.id) && ids.add(e.id));
  const last = all.sort((a, b) => b.occurred_at.localeCompare(a.occurred_at))[0];
  if (!last) return 'Nog niet bijgehouden';
  const t = new Date(last.occurred_at); t.setHours(0, 0, 0, 0);
  const days = Math.round((startOfDay(0) - t) / DAY);
  const when = days <= 0 ? 'vandaag' : days === 1 ? 'gisteren' : `${days} dagen geleden`;
  return `Laatst gewassen: ${when} (${WASH[last.kind]?.toLowerCase() || 'wassen'})`;
}

function renderWash() {
  const el = $('#wash-today');
  const html = washButtons(0);
  if (el.dataset.html !== html) { el.dataset.html = html; el.innerHTML = html; }
  $('#wash-last').textContent = washSince();
}

function renderActive() {
  const s = activeSession();
  $('#feed-card').hidden = Boolean(s) || !shown('feed'); // the session card takes its place
  $('#feed-active').hidden = !s;
  if (!s) return;
  const reopened = reopenInfo(s);
  $('#session-state').textContent = reopened ? 'Voeding hervat' : 'Voeding bezig';
  $('#session-cancel').textContent = reopened ? 'Toch klaar' : 'Annuleren';
  const forgotten = Date.now() - new Date(s.occurred_at) > 3 * HOUR;
  $('#session-since').textContent = forgotten
    ? ` · sinds ${fmtTime(s.occurred_at)}. Vergeten af te ronden? Pas de tijden aan bij het afronden.`
    : ` · sinds ${fmtTime(s.occurred_at)} (${duration(Date.now() - new Date(s.occurred_at))})`;
  for (const side of ['left', 'right']) {
    const on = s.timer_side === side;
    $(`#clock-${side}`).textContent = clock(sideSeconds(s, side));
    const stateEl = $(`#state-${side}`);
    if (stateEl.dataset.on !== String(on)) {
      stateEl.dataset.on = String(on);
      stateEl.innerHTML = on ? `${icon('pause')}Pauze` : `${icon('play')}Start`;
    }
    const btn = document.querySelector(`.timer[data-side="${side}"]`);
    btn.classList.toggle('running', on);
    btn.classList.toggle('first', firstSideOf(s) === side);
  }
  // Don't overwrite the stepper while someone is tapping it (the save waits a moment).
  if (!bottleSave && document.activeElement !== activeMl.input) activeMl.set(s.amount_ml || 0);
  const seg = $('#session-milk');
  const milkHtml = milkButtons(milkOf(s) || lastMilk());
  if (seg.innerHTML !== milkHtml) seg.innerHTML = milkHtml;
}


function renderDay() {
  const from = startOfDay(dayOffset);
  const to = startOfDay(dayOffset + 1);
  const inDay = e => { const t = new Date(e.occurred_at); return t >= from && t < to; };
  // A night belongs to both days: the one it began on and the one the baby woke up on.
  const sleptInto = e => isSleep(e) && new Date(e.occurred_at) < from && (!e.ended_at || new Date(e.ended_at) > from) && from <= new Date();
  const list = entries.filter(e => (inDay(e) || sleptInto(e)) && !isVitamin(e) && !isBath(e) && !isNote(e));
  renderNotes();
  $('#day-title').textContent = dayLabel(from);
  $('#day-next').disabled = dayOffset >= 0;

  // Vitamins and washing for earlier days (today's are on Vandaag), so they can be filled in afterwards.
  // With the block off Vandaag, only days where something was ticked off show it, today included.
  const dailyRow = (block, type, wrap, el, buttons) => {
    const show = shown(block) ? dayOffset !== 0 : entries.some(e => e.type === type && inDay(e));
    $(wrap).hidden = !show;
    if (show) $(el).innerHTML = buttons(dayOffset);
  };
  dailyRow('vitamin', 'vitamin', '#vit-day-wrap', '#vit-day', vitaminButtons);
  dailyRow('wash', 'bath', '#wash-day-wrap', '#wash-day', washButtons);

  // Stats
  const feeds = list.filter(e => e.type === 'feed');
  const sessions = feeds.filter(isSession);
  const leftMin = minutes(sessions.reduce((t, e) => t + sideSeconds(e, 'left'), 0));
  const rightMin = minutes(sessions.reduce((t, e) => t + sideSeconds(e, 'right'), 0));
  const ml = feeds.reduce((t, e) => t + (e.amount_ml || 0), 0);
  const mlOf = milk => feeds.filter(e => milkOf(e) === milk).reduce((t, e) => t + (e.amount_ml || 0), 0);
  const mlBreast = mlOf('milk_breast');
  const mlFormula = mlOf('milk_formula');
  const wet = list.filter(e => e.type === 'diaper' && e.kind !== 'dirty').length;
  const dirty = list.filter(e => e.type === 'diaper' && e.kind !== 'wet').length;
  const starts = feeds.map(e => new Date(e.occurred_at).getTime()).sort((a, b) => a - b);
  const gaps = starts.slice(1).map((t, i) => t - starts[i]);
  const avgGap = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : 0;
  const stat = (value, label) => `<div class="stat"><b>${value}</b><span>${label}</span></div>`;
  // Split the bottle total per milk type once both were given that day.
  const vu = U.volUnit();
  const mlLabel = mlBreast && !mlFormula && mlBreast === ml ? `${vu} moedermelk`
    : mlFormula && !mlBreast && mlFormula === ml ? `${vu} kunstvoeding` : `${vu} fles`;
  const mlSplit = mlBreast && mlFormula
    ? `<div class="stat wide"><span>Fles: <b>${U.vol(mlBreast)}</b> moedermelk · <b>${U.vol(mlFormula)}</b> kunstvoeding</span></div>` : '';
  $('#day-stats').innerHTML = list.some(e => !isGrowth(e) && !isTemp(e)) ? [
    stat(feeds.length, feeds.length === 1 ? 'voeding' : 'voedingen'),
    stat(`${leftMin}<small>/</small>${rightMin}`, 'min links/rechts'),
    stat(U.volNum(ml), mlLabel),
    stat(avgGap ? duration(avgGap) : '–', 'gem. tussen voedingen'),
    stat(wet, 'nat'),
    stat(dirty, 'poep'),
    mlSplit,
    sleepStat(list, from, to),
    cryStat(list, from, to),
    tempStat(list),
    superStat(list),
  ].join('') : '';

  // 24-hour bar: blocks for feeds, ticks for diapers, a band behind them for sleep.
  const pct = t => Math.min(100, Math.max(0, ((new Date(t) - from) / (to - from)) * 100));
  const now = new Date();
  let bar = '';
  for (const e of list.filter(isSleep)) {
    const s = pct(e.occurred_at);
    bar += `<span class="blk sleep" style="left:${s}%;width:${Math.max(0.8, pct(e.ended_at || now) - s)}%"></span>`;
  }
  for (const e of list) {
    if (e.type === 'feed') {
      const end = e.ended_at || (isRunning(e) ? now.toISOString() : new Date(new Date(e.occurred_at).getTime() + 15 * MIN).toISOString());
      const left = pct(e.occurred_at);
      bar += `<span class="blk" style="left:${left}%;width:${Math.max(0.8, pct(end) - left)}%"></span>`;
    } else if (isCry(e)) {
      const s = Math.max(+from, +new Date(e.occurred_at));
      const end = Math.min(+to, +(e.ended_at ? new Date(e.ended_at) : now));
      bar += `<span class="blk cry" style="left:${pct(s)}%;width:${Math.max(0.8, pct(end) - pct(s))}%"></span>`;
    } else if (e.type === 'diaper') {
      bar += `<span class="tick ${e.kind}${isSuper(e) ? ' super' : ''}" style="left:${pct(e.occurred_at)}%"></span>`;
    }
  }
  if (dayOffset === 0) bar += `<span class="now" style="left:${pct(now)}%"></span>`;
  bar += ['0', '6', '12', '18'].map(h => `<span class="hour" style="left:${(h / 24) * 100}%">${h}</span>`).join('');
  const barred = list.some(e => !isGrowth(e) && !isTemp(e));
  $('#day-bar').innerHTML = barred ? bar : '';
  $('#day-bar').hidden = !barred;

  // List
  $('#timeline-empty').hidden = list.length > 0;
  $('#timeline').innerHTML = list.map(e => {
    const same = isWeight(e) ? weights : isLength(e) ? lengths : entries.filter(x => x.type === e.type);
    const prev = same[same.findIndex(x => x.id === e.id) + 1];
    const gapMs = prev ? new Date(e.occurred_at) - new Date(prev.occurred_at) : 0;
    const gap = isCry(e) || isTemp(e) || isSleep(e) ? '' : isWeight(e) ? (prev ? signedGrams(e.weight_g - prev.weight_g) : '')
      : isLength(e) ? (prev ? signedCm(e.length_mm - prev.length_mm) : '')
      : gapMs >= MIN ? `+${duration(gapMs)}` : '';
    const time = (isSession(e) || isCry(e) || isSleep(e)) && e.ended_at
      ? `${fmtTime(e.occurred_at)}<small>${fmtTime(e.ended_at)}</small>`
      : fmtTime(e.occurred_at);
    const tags = isCry(e)
      ? [signsOf(e).map(k => CRY_SIGNS[k].toLowerCase()).join(', '),
        helpOf(e).length ? (helpOf(e).includes('nothing') ? 'niets hielp' : `hielp: ${helpOf(e).map(k => CRY_HELP[k].toLowerCase()).join(', ')}`) : ''].filter(Boolean)
      : (e.tags || []).map(t => TAG_LABELS[t]).filter(Boolean);
    const sub = [
      isRunning(e) || (isCry(e) && !e.ended_at) ? 'bezig' : '',
      isSession(e) && boutsOf(e).length > 1 ? `${boutsOf(e).length}× getimed` : '',
      isTemp(e) ? tempAdviceFor(e)?.short || '' : '',
      isSleep(e) ? sleepSub(e, from) : '',
      tags.join(', '),
      e.note,
      nameFor(e) ? `door ${nameFor(e)}` : '',
    ].filter(Boolean).join(' · ');
    const pill = isSuper(e) ? `<span class="super-pill">${icon('zap')}Superluier</span> ` : '';
    return `<li><button class="entry ${e.type}${isSuper(e) ? ' super' : ''}${isTemp(e) ? ` lvl-${tempAdviceFor(e)?.level}` : ''}" data-id="${escapeHtml(e.id)}">
      <span class="time">${time}</span>
      <span class="dot">${icon(e.type === 'feed' ? 'bottle' : isWeight(e) ? 'weight' : isLength(e) ? 'ruler' : isTemp(e) ? 'thermometer' : isAlcohol(e) ? ALC_ICONS[e.kind] || 'wine' : isCry(e) ? 'cry' : isSleep(e) ? 'moon' : e.kind === 'wet' ? 'droplet' : 'poop')}</span>
      <span class="what">${escapeHtml(describe(e))}${sub || pill ? `<small>${pill}${escapeHtml(sub)}</small>` : ''}</span>
      <span class="gap" title="Sinds vorige ${e.type === 'feed' ? 'voeding' : isWeight(e) ? 'weging' : isLength(e) || isTemp(e) ? 'meting' : isAlcohol(e) ? 'glas' : isCry(e) ? 'huilbui' : 'luier'}">${gap}</span>
    </button></li>`;
  }).join('');
}

function banner(text, isError = false) {
  const el = $('#mode-banner');
  el.textContent = text || '';
  el.hidden = !text;
  el.classList.toggle('error', isError);
}

// Crying that day in the day overview, only on days with a huilbui.
function cryStat(list, from, to) {
  const day = list.filter(isCry);
  if (!day.length) return '';
  const ms = day.reduce((t, e) => t + Math.max(0, Math.min(+to, +(e.ended_at ? new Date(e.ended_at) : new Date())) - Math.max(+from, +new Date(e.occurred_at))), 0);
  return `<div class="stat wide cry-stat">${icon('cry')}<span><b>${hoursText(ms)} huilen</b> · ${plural(day.length, 'huilbui', 'huilbuien')}</span></div>`;
}

// "2 superluiers vandaag" in the day overview, only on days that had one.
function superStat(list) {
  const n = list.filter(isSuper).length;
  if (!n) return '';
  const day = dayOffset === 0 ? 'vandaag' : 'deze dag';
  return `<div class="stat wide super-stat">${icon('zap')}<span><b>${n} ${n === 1 ? 'superluier' : 'superluiers'}</b> ${day}</span></div>`;
}

// sticky: stays until replaced (used while a save is still on its way).
// onSuper: shows a "Superluier" button (only right after logging a diaper).
// onEdit: makes the message itself a button that opens the entry, with `sub` as the line under the text.
function toast(text, onUndo, sticky = false, { onSuper = null, onEdit = null, sub = '' } = {}) {
  clearTimeout(undoTimer);
  const main = $('#toast-edit');
  main.hidden = !onEdit;
  $('#toast-text').hidden = Boolean(onEdit);
  $('#toast-edit-text').textContent = onEdit ? text : '';
  $('#toast-edit-sub').textContent = onEdit ? sub : '';
  main.onclick = () => { $('#toast').hidden = true; onEdit?.(); };
  if (sticky) $('#toast').dataset.sticky = '1'; else delete $('#toast').dataset.sticky;
  $('#toast-text').textContent = onEdit ? '' : text;
  const undo = $('#toast-undo');
  undo.hidden = !onUndo;
  undo.onclick = async () => { $('#toast').hidden = true; await onUndo?.(); };
  const sup = $('#toast-super');
  sup.hidden = !onSuper;
  undo.textContent = onSuper || onEdit ? 'Ongedaan' : 'Ongedaan maken';
  sup.onclick = async () => { $('#toast').hidden = true; await onSuper?.(); };
  $('#toast').hidden = false;
  if (!sticky) undoTimer = setTimeout(() => { $('#toast').hidden = true; }, onEdit ? 10000 : 6000);
}

const whenText = iso => (new Date(iso) >= startOfDay() ? `Om ${fmtTime(iso)}` : `${dayLabel(new Date(iso))} om ${fmtTime(iso)}`);
// Message after logging something: tap it to change the time or details right there, or undo it.
function loggedToast(row, text, { sub = whenText(row.occurred_at), onUndo = () => undoAdd(row), onSuper = null } = {}) {
  toast(text, onUndo, false, { onSuper, sub: `${sub} · aanpassen`, onEdit: () => openEntry(row.id) });
}

// ---------- data ----------
async function refresh() {
  try {
    [entries, weights, lengths, notes, baths, cries] = await Promise.all([store.list(), store.listWeights(), store.listLengths(), store.listNotes(), store.listBaths(), store.listCries()]);
    if (isShared) {
      banner('');
      // Someone new joined and logged something: fetch the caregiver list again.
      const unknown = entries.some(e => e.created_by_user && !members.has(e.created_by_user));
      if (unknown && Date.now() - membersLoadedAt > 30000) await loadMembers();
    }
    render();
  } catch (err) {
    console.error(err);
    banner(`Kon de nieuwste gegevens niet laden (${err.message}). Je ziet de laatst bekende stand.`, true);
  }
}

const sortEntries = () => {
  entries.sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
  weights.sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
  lengths.sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
  notes.sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
};

// Saves go over the network. When one is slow, say so right away instead of looking like the tap did nothing.
let pendingSaves = 0;
async function saving(promise) {
  pendingSaves++;
  const slow = setTimeout(() => {
    toast(navigator.onLine === false
      ? 'Geen internet. Opslaan lukt zodra je weer verbinding hebt…'
      : 'Opslaan… de verbinding is traag', null, true);
  }, 800);
  try { return await promise; } finally {
    clearTimeout(slow);
    // Clear the "Opslaan…" message; a success or error toast replaces it right after.
    if (--pendingSaves === 0 && $('#toast').dataset.sticky) $('#toast').hidden = true;
  }
}

async function addEntry(entry) {
  const row = await saving(store.add({ created_by: myName(), ...entry }));
  entries = [row, ...entries.filter(e => e.id !== row.id)];
  if (isWeight(row)) weights = [row, ...weights.filter(e => e.id !== row.id)];
  if (isLength(row)) lengths = [row, ...lengths.filter(e => e.id !== row.id)];
  if (isNote(row)) notes = [row, ...notes.filter(e => e.id !== row.id)];
  if (isBath(row)) baths = [row, ...baths.filter(e => e.id !== row.id)];
  if (isCry(row)) cries = [row, ...cries.filter(e => e.id !== row.id)];
  sortEntries();
  render();
  return row;
}

async function patchEntry(id, patch) {
  await saving(store.update(id, patch));
  entries = entries.map(e => (e.id === id ? { ...e, ...patch } : e));
  weights = weights.map(e => (e.id === id ? { ...e, ...patch } : e));
  lengths = lengths.map(e => (e.id === id ? { ...e, ...patch } : e));
  notes = notes.map(e => (e.id === id ? { ...e, ...patch } : e));
  baths = baths.map(e => (e.id === id ? { ...e, ...patch } : e));
  cries = cries.map(e => (e.id === id ? { ...e, ...patch } : e));
  sortEntries();
  render();
}

// Take an entry out of the store and every list that may hold it.
async function dropEntry(id) {
  await store.remove(id);
  const others = e => e.id !== id;
  entries = entries.filter(others);
  weights = weights.filter(others);
  lengths = lengths.filter(others);
  notes = notes.filter(others);
  baths = baths.filter(others);
  cries = cries.filter(others);
  render();
}

async function undoAdd(row) {
  try { await dropEntry(row.id); } catch (err) {
    console.error(err);
    toast(`Niet ongedaan gemaakt: ${err.message}`);
  }
}

async function removeEntry(entry, label = 'Verwijderd') {
  await dropEntry(entry.id);
  toast(label, async () => {
    const { id, created_at, space_id, ...rest } = entry;
    await store.add(rest);
    await refresh();
  });
}

const fail = err => { console.error(err); toast(`Niet opgeslagen: ${err.message}`); };

function flash(btn) {
  btn?.classList.remove('flash');
  void btn?.offsetWidth;
  btn?.classList.add('flash');
  navigator.vibrate?.(15);
}

// ---------- alcohol and breastfeeding ----------
// Each entry (type 'alcohol', kind beer|wine|spirits) is one standard glass (10 g alcohol:
// 250 ml beer, 100 ml wine, 35 ml spirits). Official Dutch advice (Trimbos-instituut, alcoholinfo.nl,
// and the JGZ GroeiGids): wait 3 hours per standard glass before breastfeeding, so 2 glasses = 6 hours.
// The waits add up: a glass drunk while still waiting adds 3 hours on top.
const ALC_WAIT = 3 * HOUR;
const ALC_ICONS = { beer: 'beer', wine: 'wine', spirits: 'martini' };
const ALC_SHOW_AFTER = HOUR; // keep the "probably out again" card for a while after the countdown ends

// The current drinking spell: its glasses, when it started and when breastfeeding is OK again.
function alcoholStatus(now = Date.now()) {
  const drinks = entries.filter(e => isAlcohol(e) && now - new Date(e.occurred_at) < 2 * DAY)
    .sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));
  if (!drinks.length) return null;
  let clear = 0, spell = [];
  for (const d of drinks) {
    const t = new Date(d.occurred_at).getTime();
    if (t >= clear) spell = []; // the previous spell was already over
    clear = Math.max(clear, t) + ALC_WAIT;
    spell.push(d);
  }
  return { drinks: spell, start: new Date(spell[0].occurred_at).getTime(), clear };
}

const alcCountdown = ms => {
  const min = Math.ceil(ms / MIN);
  const h = Math.floor(min / 60), m = min % 60;
  return h ? `${h}u ${String(m).padStart(2, '0')}m` : `${m} min`;
};

function renderAlcohol() {
  const card = $('#alc-card');
  const st = alcoholStatus();
  const now = Date.now();
  const show = Boolean(st) && now < st.clear + ALC_SHOW_AFTER;
  card.hidden = !show;
  if (!show) return;
  const waiting = now < st.clear;
  const n = st.drinks.length;
  const glasses = `${n} ${n === 1 ? 'glas' : 'glazen'} (${st.drinks.map(d => fmtTime(d.occurred_at)).join(', ')})`;
  card.classList.toggle('clear', !waiting);
  $('#alc-left').textContent = waiting ? alcCountdown(st.clear - now) : 'Waarschijnlijk weer uit de melk';
  $('#alc-detail').textContent = waiting
    ? `Nog wachten tot ongeveer ${timeFmt.format(st.clear)} · ${glasses}`
    : `Sinds ongeveer ${timeFmt.format(st.clear)} · ${glasses}`;
  const total = st.clear - st.start;
  const frac = Math.min(1, Math.max(0, (now - st.start) / total));
  const c = 2 * Math.PI * 36;
  const html = `<svg viewBox="0 0 84 84" aria-hidden="true"><circle class="track" cx="42" cy="42" r="36"/>
    <circle class="fill" cx="42" cy="42" r="36" stroke-dasharray="${(frac * c).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 42 42)"/></svg>
    <span><small>${waiting ? 'veilig rond' : 'veilig sinds'}</small><b>${timeFmt.format(st.clear)}</b></span>`;
  const ring = $('#alc-ring');
  if (ring.dataset.html !== html) { ring.dataset.html = html; ring.innerHTML = html; }
  $('#alc-more').dataset.kind = st.drinks.at(-1).kind;
  const info = `<p>Advies van het Trimbos-instituut en het consultatiebureau (GroeiGids): wacht 3 uur per glas
    voordat je weer borstvoeding geeft. Twee glazen is dus 6 uur, drie glazen 9 uur. Dat geldt voor iedereen, los van je gewicht.</p>
    <p>Eén glas = één standaardglas: 250 ml bier, 100 ml wijn of 35 ml sterke drank. Een groot glas telt dubbel.
    Kolven en weggooien maakt het niet sneller. Bij een jonge baby kun je beter nog wat langer wachten.</p>
    <p><a href="https://www.alcoholinfo.nl/zwanger/borstvoeding/" target="_blank" rel="noopener">Lees meer op alcoholinfo.nl</a></p>`;
  const infoEl = $('#alc-info');
  if (infoEl.dataset.html !== info) { infoEl.dataset.html = info; infoEl.innerHTML = info; }
}

const alcBusy = new Set();
async function logAlcohol(kind, btn) {
  flash(btn);
  if (alcBusy.has(kind)) return;
  alcBusy.add(kind);
  try {
    const row = await addEntry({ type: 'alcohol', kind });
    loggedToast(row, `${describe(row)} gelogd`);
  } catch (err) {
    console.error(err);
    toast(/check constraint|violates/i.test(err.message)
      ? 'Niet opgeslagen: de database moet nog bijgewerkt worden voor alcohol.'
      : `Niet opgeslagen: ${err.message}`);
  } finally { alcBusy.delete(kind); }
}

// ---------- huilbuien (heavy crying spells) ----------
// Only heavy crying spells, not every little cry. See js/cry.js for the sources of the advice.
const cryStartPicker = new TimePicker($('#c-start'), { label: 'Begin' });
const cryEndPicker = new TimePicker($('#c-end'), { label: 'Einde', nullable: true, nullText: 'Huilt nog', emptyAction: 'Eindtijd invullen' });
let cryRange = 7;
let crySheet = null;

// Crying spells from the recent entries plus the separately loaded ones (the overview looks back 3 weeks).
function allCries() {
  const ids = new Set();
  return [...entries.filter(isCry), ...cries].filter(e => !ids.has(e.id) && ids.add(e.id))
    .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
}
const activeCry = () => allCries().find(e => !e.ended_at);
const cryMs = e => (e.ended_at ? new Date(e.ended_at) : new Date()) - new Date(e.occurred_at);
const cryDur = spanText;
const cryChips = (el, labels, selected) => {
  el.innerHTML = Object.entries(labels).map(([key, label]) =>
    `<button type="button" class="chip" data-key="${key}" aria-pressed="${selected.includes(key)}">${label}</button>`).join('');
};
const pressedKeys = el => [...el.querySelectorAll('.chip[aria-pressed="true"]')].map(c => c.dataset.key);

function renderCry() {
  const running = activeCry();
  $('#cry-idle').hidden = Boolean(running);
  $('#cry-running').hidden = !running;
  const card = $('#cry-card');
  card.classList.toggle('running', Boolean(running));
  card.hidden = !running && !shown('cry'); // a running spell always shows, to stop it
  // While crying, the card moves to the top of Vandaag; otherwise it sits below the sleep card.
  const anchor = running ? $('#vit-banner') : $('#sleep-card');
  if (anchor.nextElementSibling !== card) anchor.after(card);
  if (running) {
    const sec = Math.max(0, (Date.now() - new Date(running.occurred_at)) / 1000);
    $('#cry-clock').textContent = sec >= 3600 ? `${Math.floor(sec / 3600)}:${clock(sec % 3600).padStart(5, '0')}` : clock(sec);
    $('#cry-since').textContent = ` sinds ${fmtTime(running.occurred_at)}`;
    const el = $('#cry-live-signs');
    const key = `${running.id}|${signsOf(running).join(',')}`;
    if (el.dataset.key !== key) { el.dataset.key = key; cryChips(el, CRY_SIGNS, signsOf(running)); }
    return;
  }
  const [today] = cryDays(allCries(), 1);
  $('#cry-today').textContent = today.count || today.ms
    ? `Vandaag ${cryDur(today.ms)} · ${plural(today.count, 'bui', 'buien')}`
    : 'Voor hevige huilbuien, niet elk huiltje';
}

const cryBusy = { start: false };
// agoMin: the crying already started this many minutes ago (you often only get to the phone later).
async function startCry(agoMin = 0, btn = null) {
  flash(btn);
  if (cryBusy.start || activeCry()) return;
  cryBusy.start = true;
  try {
    const at = new Date(Math.round(Date.now() / MIN) * MIN - agoMin * MIN);
    const row = await addEntry({ type: 'cry', kind: 'cry', occurred_at: (agoMin ? at : new Date()).toISOString(), ended_at: null, tags: [] });
    loggedToast(row, 'Huilbui gestart', { sub: `Sinds ${fmtTime(row.occurred_at)}` });
  } catch (err) { failCry(err); } finally { cryBusy.start = false; }
}
function failCry(err) {
  console.error(err);
  toast(/check constraint|violates/i.test(err.message)
    ? 'Niet opgeslagen: de database moet nog bijgewerkt worden voor huilbuien.'
    : `Niet opgeslagen: ${err.message}`);
}

// Stop the timer right away (so the end time is right), then ask what helped.
async function stopCry() {
  const c = activeCry();
  if (!c) return;
  flash($('#cry-stop'));
  try {
    await patchEntry(c.id, { ended_at: new Date().toISOString() });
    openCry(c.id, 'finish');
  } catch (err) { failCry(err); }
}

$('#cry-live-signs').addEventListener('click', async ev => {
  const chip = ev.target.closest('.chip');
  const c = activeCry();
  if (!chip || !c) return;
  const on = chip.getAttribute('aria-pressed') !== 'true';
  chip.setAttribute('aria-pressed', String(on));
  const signs = pressedKeys($('#cry-live-signs'));
  try { await patchEntry(c.id, { tags: cryTags(c.tags, signs, helpOf(c)) }); } catch (err) { failCry(err); }
});

function openCry(id, mode) {
  const c = id ? allCries().find(e => e.id === id) : null;
  crySheet = { mode, original: c };
  $('#cry-title').textContent = mode === 'finish' ? 'Huilbui afgelopen' : mode === 'new' ? 'Eerdere huilbui' : 'Huilbui aanpassen';
  $('#c-delete').hidden = mode === 'new';
  cryEndPicker.nullable = mode === 'edit' && !!c && !c.ended_at;
  cryStartPicker.set(c?.occurred_at ?? new Date(Date.now() - 30 * MIN).toISOString());
  cryEndPicker.set(mode === 'new' ? new Date().toISOString() : c?.ended_at ?? null);
  cryChips($('#c-signs'), CRY_SIGNS, signsOf(c));
  cryChips($('#c-help'), CRY_HELP, helpOf(c));
  $('#c-note').value = c?.note || '';
  syncCrySheet();
  showSheet($('#cry-dialog'));
}

function syncCrySheet() {
  const s = cryStartPicker.date, e = cryEndPicker.date;
  const dur = s && e ? Math.round((e - s) / MIN) : null;
  $('#c-durs').querySelectorAll('[data-dur]').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.dur) === dur)));
  $('#c-duration').textContent = s && e ? (e < s ? 'Einde ligt voor het begin.' : `Duur: ${cryDur(e - s)}`) : '';
  const odd = pressedKeys($('#c-signs')).includes('odd');
  const el = $('#c-odd-advice');
  el.hidden = !odd;
  if (odd) {
    el.innerHTML = `Huilt je baby zwak, schel of heel anders dan anders? Bel dan direct de huisarts of de huisartsenpost.
      <small>Bron: <a href="${CRY_SOURCES[2].url}" target="_blank" rel="noopener">NHS</a></small>`;
  }
}
cryEndPicker.onChange = syncCrySheet;
cryStartPicker.onChange = () => {
  if (crySheet?.mode === 'new' && !cryEndPicker.touched && cryStartPicker.date) {
    cryEndPicker.set(new Date(Math.min(Date.now(), +cryStartPicker.date + 30 * MIN)).toISOString());
  }
  syncCrySheet();
};
for (const el of [$('#c-signs'), $('#c-help')]) {
  el.addEventListener('click', ev => {
    const chip = ev.target.closest('.chip');
    if (!chip) return;
    const on = chip.getAttribute('aria-pressed') !== 'true';
    chip.setAttribute('aria-pressed', String(on));
    // "Niets hielp" and the things that helped exclude each other.
    if (on && el.id === 'c-help') {
      el.querySelectorAll('.chip').forEach(c => {
        if (c !== chip && (chip.dataset.key === 'nothing' || c.dataset.key === 'nothing')) c.setAttribute('aria-pressed', 'false');
      });
    }
    syncCrySheet();
  });
}

$('#cry-dialog').addEventListener('close', async () => {
  const action = $('#cry-dialog').returnValue;
  const ctx = crySheet;
  crySheet = null;
  $('#cry-dialog').returnValue = '';
  if (!ctx || !action || action === 'cancel') return;
  const c = ctx.original;
  try {
    if (action === 'delete') { if (c) await removeEntry(c, 'Huilbui verwijderd'); return; }
    const occurred_at = cryStartPicker.read(c?.occurred_at);
    let ended_at = cryEndPicker.read(c?.ended_at);
    if (ended_at && ended_at < occurred_at) ended_at = occurred_at;
    const data = {
      occurred_at, ended_at,
      tags: cryTags(c?.tags, pressedKeys($('#c-signs')), pressedKeys($('#c-help'))),
      note: $('#c-note').value.trim() || null,
    };
    if (ctx.mode === 'new') {
      const row = await addEntry({ type: 'cry', kind: 'cry', ...data });
      loggedToast(row, 'Huilbui opgeslagen');
    } else {
      await patchEntry(c.id, data);
      toast(ended_at ? `Opgeslagen: huilbui van ${cryDur(new Date(ended_at) - new Date(occurred_at))}` : 'Opgeslagen');
    }
  } catch (err) { failCry(err); }
});

// Overview on the Logboek tab: crying per day, what was seen and what helped, and when to call.
const weekdayFmt = new Intl.DateTimeFormat('nl-NL', { weekday: 'short' });
const dateShortFmt = new Intl.DateTimeFormat('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' });
const hoursText = ms => {
  const min = Math.round(ms / MIN);
  if (!min) return '0 min';
  const h = Math.floor(min / 60), m = min % 60;
  return h ? (m ? `${h}u ${m}m` : `${h}u`) : `${m} min`;
};

function cryPeriod(days) {
  const list = allCries();
  const per = cryDays(list, days);
  const from = per[0].from;
  const inRange = list.filter(e => new Date(e.occurred_at) >= from || !e.ended_at || new Date(e.ended_at) >= from);
  const total = per.reduce((t, d) => t + d.ms, 0);
  // Average over the days since the first logged huilbui in the period, not days before you started logging.
  const first = per.findIndex(d => d.ms > 0);
  const logged = first < 0 ? per.length : per.length - first;
  return {
    per, inRange, total, logged,
    count: per.reduce((t, d) => t + d.count, 0),
    over3: per.filter(d => d.ms > 3 * HOUR).length,
    signs: topKeys(inRange.map(signsOf), 3),
    help: topKeys(inRange.map(helpOf).map(h => h.filter(k => k !== 'nothing')), 3),
    nothing: inRange.filter(e => helpOf(e).includes('nothing')).length,
  };
}

function renderCryOverview() {
  const section = $('#cry-overview');
  const any = allCries().length > 0;
  section.hidden = !any;
  if (!any) return;
  const p = cryPeriod(cryRange);
  const max = Math.max(3 * HOUR, ...p.per.map(d => d.ms));
  const today = startOfDay(0).getTime();
  const compact = ms => { const m = Math.round(ms / MIN); return m < 60 ? `${m}m` : `${Math.floor(m / 60)}u${m % 60 ? String(m % 60).padStart(2, '0') : ''}`; };
  const bars = p.per.map((d, i) => {
    const h = (d.ms / max) * 100;
    // 3 weeks: label every third day (counted back from today) to keep it readable.
    const label = cryRange === 7 ? weekdayFmt.format(d.from).replace('.', '')
      : (p.per.length - 1 - i) % 3 === 0 ? new Date(d.from).getDate() : '';
    return `<div class="cry-col${d.from === today ? ' is-today' : ''}" title="${dateShortFmt.format(d.from)}: ${hoursText(d.ms)}">
      <small class="v">${cryRange === 7 && d.ms ? compact(d.ms) : ''}</small>
      <span class="bar"><span style="height:${d.ms ? Math.max(3, h) : 0}%"></span></span>
      <small>${label}</small></div>`;
  }).join('');
  const barsHtml = `<div class="cry-cols" style="--n:${cryRange}">${bars}</div>`;
  const el = $('#cry-bars');
  if (el.dataset.html !== barsHtml) { el.dataset.html = barsHtml; el.innerHTML = barsHtml; }
  el.setAttribute('aria-label', `Huilen per dag, de laatste ${cryRange} dagen`);
  const stat = (value, label) => `<div class="stat"><b>${value}</b><span>${label}</span></div>`;
  $('#cry-stats').innerHTML = [
    stat(hoursText(p.total), `totaal, ${plural(p.count, 'bui', 'buien')}`),
    stat(hoursText(p.total / p.logged), p.logged < p.per.length ? `gem. per dag (${p.logged} d)` : 'gemiddeld per dag'),
    stat(p.over3, p.over3 === 1 ? 'dag meer dan 3 uur' : 'dagen meer dan 3 uur'),
  ].join('');
  const row = (title, items) => items.length
    ? `<p><span>${title}</span>${items.map(([k, n]) => `<b>${escapeHtml(k)}</b> <small>${n}×</small>`).join(', ')}</p>` : '';
  $('#cry-top').innerHTML = row('Vaakst gezien', p.signs.map(([k, n]) => [CRY_SIGNS[k], n]))
    + row('Hielp het vaakst', p.help.map(([k, n]) => [CRY_HELP[k], n]))
    + (p.nothing ? `<p><span>Niets hielp</span><b>${plural(p.nothing, 'keer', 'keer')}</b></p>` : '');

  const age = ageDays(new Date().toISOString());
  const under3m = age != null && age < 91;
  const advice = `
    <p class="cry-adv-h">Bel direct de huisarts of huisartsenpost</p>
    <ul>
      <li>als je baby zwak, schel of heel anders dan anders huilt;</li>
      <li>${under3m ? 'bij koorts (38 graden of hoger): je baby is jonger dan 3 maanden.' : 'bij koorts (38 graden of hoger) als je baby jonger is dan 3 maanden.'}</li>
    </ul>
    <p class="cry-adv-h">Bel het consultatiebureau of de huisarts</p>
    <ul>
      <li>als je je zorgen maakt of het huilen te veel vindt, ook zonder vast aantal uren;</li>
      <li>als je baby slecht drinkt of minder groeit;</li>
      <li>als niets lijkt te helpen, of het huilen na 4 maanden nog niet minder is.</li>
    </ul>
    <p>Huilen is meestal het heftigst rond 4 weken en wordt vaak minder vanaf ongeveer 8 weken.</p>
    <p class="cry-adv-care">Loopt het je over de schoenen? Leg je baby veilig in bed, loop even weg en vraag iemand om hulp. Nooit schudden: zelfs één keer kan ernstig hersenletsel geven.</p>
    <p class="muted small">Dit is geen diagnose. Bronnen: ${CRY_SOURCES.map(s => `<a href="${s.url}" target="_blank" rel="noopener">${escapeHtml(s.label)}</a>`).join(', ')}.</p>`;
  const adv = $('#cry-advice');
  if (adv.dataset.html !== advice) { adv.dataset.html = advice; adv.innerHTML = advice; }
}

// Plain text for the huisarts or consultatiebureau (shared or copied).
function crySummaryText() {
  const p = cryPeriod(cryRange);
  const name = (isShared ? me?.space.name : '') || 'onze baby';
  const age = ageDays(new Date().toISOString());
  const lines = [
    `Huilbuien van ${name}${age != null ? ` (${ageShort(Math.floor(age))} oud)` : ''}, laatste ${cryRange} dagen`,
    'Alleen hevige huilbuien gelogd, niet elk huiltje.',
    '',
    ...p.per.slice().reverse().map(d => `${dateShortFmt.format(d.from)}: ${hoursText(d.ms)}${d.count ? ` (${plural(d.count, 'bui', 'buien')})` : ''}`),
    '',
    `Totaal ${hoursText(p.total)}, gemiddeld ${hoursText(p.total / p.logged)} per dag${p.logged < p.per.length ? ` (over ${p.logged} dagen sinds de eerste gelogde huilbui)` : ''}; ${p.over3} ${p.over3 === 1 ? 'dag' : 'dagen'} meer dan 3 uur.`,
  ];
  if (p.signs.length) lines.push(`Vaakst gezien: ${p.signs.map(([k, n]) => `${CRY_SIGNS[k].toLowerCase()} (${n}x)`).join(', ')}.`);
  if (p.help.length) lines.push(`Hielp het vaakst: ${p.help.map(([k, n]) => `${CRY_HELP[k].toLowerCase()} (${n}x)`).join(', ')}.`);
  if (p.nothing) lines.push(`Niets hielp: ${p.nothing} keer.`);
  const notes = p.inRange.filter(e => e.note).slice(0, 10);
  if (notes.length) {
    lines.push('', 'Notities:');
    for (const e of notes) lines.push(`${dateShortFmt.format(new Date(e.occurred_at))} ${fmtTime(e.occurred_at)}: ${e.note}`);
  }
  return lines.join('\n');
}

async function shareCry() {
  const text = crySummaryText();
  try {
    if (navigator.share) { await navigator.share({ title: 'Huilbuien', text }); return; }
    await navigator.clipboard.writeText(text);
    toast('Overzicht gekopieerd. Plak het in een mail of notitie.');
  } catch (err) {
    if (err?.name !== 'AbortError') toast('Delen lukte niet.');
  }
}

$('#cry-starts').addEventListener('click', ev => {
  const btn = ev.target.closest('[data-ago]');
  if (btn) startCry(Number(btn.dataset.ago), btn);
});
$('#cry-past').addEventListener('click', () => openCry(null, 'new'));
// A running huilbui that began earlier than you pressed: move its start back.
document.querySelector('.cry-earlier').addEventListener('click', async ev => {
  const btn = ev.target.closest('[data-earlier]');
  const c = activeCry();
  if (!btn || !c) return;
  flash(btn);
  const at = new Date(new Date(c.occurred_at).getTime() - Number(btn.dataset.earlier) * MIN).toISOString();
  try { await patchEntry(c.id, { occurred_at: at }); } catch (err) { failCry(err); }
});
// "Duurde ongeveer": keep the end (now, if there is none yet) and set the start that much earlier.
$('#c-durs').addEventListener('click', ev => {
  const btn = ev.target.closest('[data-dur]');
  if (!btn) return;
  if (!cryEndPicker.date) cryEndPicker.change(new Date());
  cryEndPicker.touched = true; // so the start below doesn't drag the end along
  cryStartPicker.change(new Date(+cryEndPicker.date - Number(btn.dataset.dur) * MIN));
});
$('#cry-stop').addEventListener('click', stopCry);
$('#cry-edit').addEventListener('click', () => { const c = activeCry(); if (c) openCry(c.id, 'edit'); });
$('#cry-add-past').addEventListener('click', () => openCry(null, 'new'));
$('#cry-share').addEventListener('click', shareCry);
$('#cry-range').addEventListener('click', ev => {
  const btn = ev.target.closest('[data-days]');
  if (!btn) return;
  cryRange = Number(btn.dataset.days);
  $('#cry-range').querySelectorAll('[data-days]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
  renderCryOverview();
});
$('#cry-when').addEventListener('click', ev => {
  const open = $('#cry-advice').hidden;
  $('#cry-advice').hidden = !open;
  ev.currentTarget.setAttribute('aria-expanded', String(open));
});

// ---------- sleep ----------
// A nap or night: an entry of type 'sleep' from occurred_at to ended_at (null while still asleep). See js/sleep.js.
const sleepStartPicker = new TimePicker($('#sl-start'), { label: 'In slaap' });
const sleepEndPicker = new TimePicker($('#sl-end'), {
  label: 'Wakker', nullable: true, nullText: 'Slaapt nog', emptyAction: 'Eindtijd invullen', clearText: 'Slaapt nog, geen eindtijd',
});
const AWAKE_MAX = 12 * HOUR;       // longer than this without a nap: probably not logged, so don't claim "awake"
const SLEEP_FORGOTTEN = 14 * HOUR; // asleep longer than this: probably forgot to stop it
let sleepSheet = null;
let sleepBusy = false;

const sleeps = () => entries.filter(isSleep);
const activeSleep = () => entries.find(e => isSleep(e) && !e.ended_at);

function renderSleep() {
  const running = activeSleep();
  const now = Date.now();
  $('#sleep-card').classList.toggle('running', Boolean(running));
  $('#sleep-card').hidden = !running && !shown('sleep'); // a running sleep always shows, to end it
  $('#sleep-edit').hidden = !running;
  $('#sleep-past').hidden = Boolean(running);
  $('#sleep-q').textContent = running ? 'Is wakker. Sinds:' : 'Slaapt nu. Sinds:';
  const elapsed = running ? now - new Date(running.occurred_at) : Infinity;
  for (const b of $('#sleep-starts').children) b.disabled = Number(b.dataset.ago) * MIN > elapsed && b.dataset.ago !== '0';
  const todayMs = sleepIn(sleeps(), +startOfDay(), now, now);
  const today = todayMs >= MIN ? `vandaag ${hoursText(todayMs)} geslapen` : '';
  if (running) {
    $('#sleep-now').textContent = `Slaapt ${spanText(elapsed)}`;
    $('#sleep-detail').textContent = elapsed > SLEEP_FORGOTTEN
      ? `${whenText(running.occurred_at)} in slaap gevallen. Vergeten te stoppen? Tik op Aanpassen.`
      : [`Sinds ${fmtTime(running.occurred_at)}`, today].filter(Boolean).join(' · ');
    return;
  }
  const last = lastSleep(sleeps());
  const awake = last ? now - new Date(last.ended_at) : Infinity;
  $('#sleep-now').textContent = awake < AWAKE_MAX ? `${spanText(awake)} wakker` : '–';
  $('#sleep-detail').textContent = awake < AWAKE_MAX
    ? [`Sliep ${fmtTime(last.occurred_at)}–${fmtTime(last.ended_at)}`, today].filter(Boolean).join(' · ')
    : last ? `Laatste slaapje: ${dayLabel(new Date(last.ended_at)).toLowerCase()} tot ${fmtTime(last.ended_at)}` : 'Nog geen slaapje gelogd';
}

function failSleep(err) {
  console.error(err);
  toast(/check constraint|violates/i.test(err.message)
    ? 'Niet opgeslagen: de database moet nog bijgewerkt worden voor slaapjes.'
    : `Niet opgeslagen: ${err.message}`);
}

// agoMin: it already happened this many minutes ago (you often only get to the phone later).
const minutesAgo = agoMin => new Date(agoMin ? Math.round(Date.now() / MIN) * MIN - agoMin * MIN : Date.now()).toISOString();

async function startSleep(agoMin = 0) {
  if (sleepBusy || activeSleep()) return;
  sleepBusy = true;
  try {
    const row = await addEntry({ type: 'sleep', kind: 'sleep', occurred_at: minutesAgo(agoMin), ended_at: null });
    loggedToast(row, 'Slaapje gestart', { sub: `Sinds ${fmtTime(row.occurred_at)}` });
  } catch (err) { failSleep(err); } finally { sleepBusy = false; }
}

async function stopSleep(agoMin = 0) {
  // Usually one; two when both caregivers started it at the same moment. Awake ends them all.
  const running = sleeps().filter(e => !e.ended_at);
  if (sleepBusy || !running.length) return;
  sleepBusy = true;
  const at = minutesAgo(agoMin);
  try {
    for (const e of running) await patchEntry(e.id, { ended_at: at < e.occurred_at ? e.occurred_at : at });
    const e = entries.find(x => x.id === running[0].id);
    loggedToast(e, `Wakker na ${spanText(new Date(e.ended_at) - new Date(e.occurred_at))}`, {
      sub: `${fmtTime(e.occurred_at)}–${fmtTime(e.ended_at)}`,
      onUndo: async () => {
        try { for (const r of running) await patchEntry(r.id, { ended_at: null }); } catch (err) { failSleep(err); }
      },
    });
  } catch (err) { failSleep(err); } finally { sleepBusy = false; }
}

function openSleep(id) {
  const e = id ? entries.find(x => x.id === id) : null;
  sleepSheet = { original: e, start: null, end: null };
  $('#sleep-title').textContent = e ? 'Slaapje aanpassen' : 'Eerder slaapje';
  $('#sl-delete').hidden = !e;
  // "Slaapt nog" only makes sense for the latest sleep, and only one can be running.
  const running = activeSleep();
  sleepEndPicker.nullable = e ? running === e || (!running && sleeps()[0] === e) : !running;
  sleepStartPicker.set(e?.occurred_at ?? new Date(Date.now() - HOUR).toISOString());
  sleepEndPicker.set(e ? e.ended_at : new Date().toISOString());
  $('#sl-note').value = e?.note || '';
  syncSleepSheet();
  showSheet($('#sleep-dialog'));
}

function sleepSheetError() {
  const s = sleepStartPicker.date, e = sleepEndPicker.date;
  if ((e || s) > Date.now() + MIN) return 'Dat is in de toekomst. Pas de tijd of de dag aan.';
  if (e && e < s) return 'Wakker worden kan niet voor het in slaap vallen.';
  return '';
}

function syncSleepSheet() {
  const s = sleepStartPicker.date, e = sleepEndPicker.date;
  sleepSheet.start = s && +s;
  sleepSheet.end = e && +e;
  const error = sleepSheetError();
  $('#sl-duration').textContent = error || (e ? `Geslapen: ${spanText(e - s)}` : `Slaapt nu ${spanText(Date.now() - s)}`);
  $('#sl-duration').classList.toggle('error', Boolean(error));
}

// The two times move together, so a night (23:30 to 06:45) needs no day to be picked: see alignSleep().
function sleepPicked(which, via) {
  if (!sleepSheet) return;
  const next = alignSleep({
    which, via, start: +sleepStartPicker.date, end: sleepEndPicker.date && +sleepEndPicker.date,
    before: sleepSheet[which], now: Date.now(),
  });
  for (const [picker, t] of [[sleepStartPicker, next.start], [sleepEndPicker, next.end]]) {
    if (t == null || +picker.date === t) continue;
    picker.date = new Date(t);
    picker.touched = true;
    picker.render();
  }
  syncSleepSheet();
}
sleepStartPicker.onChange = via => sleepPicked('start', via);
sleepEndPicker.onChange = via => sleepPicked('end', via);

$('#sleep-form').addEventListener('submit', ev => {
  if (ev.submitter?.value === 'save' && sleepSheetError()) { ev.preventDefault(); syncSleepSheet(); }
});
$('#sleep-dialog').addEventListener('close', async () => {
  const action = $('#sleep-dialog').returnValue;
  const e = sleepSheet?.original;
  sleepSheet = null;
  $('#sleep-dialog').returnValue = '';
  if (!action || action === 'cancel') return;
  try {
    if (action === 'delete') { if (e) await removeEntry(e, 'Slaapje verwijderd'); return; }
    const data = {
      occurred_at: sleepStartPicker.read(e?.occurred_at),
      ended_at: sleepEndPicker.read(e?.ended_at),
      note: $('#sl-note').value.trim() || null,
    };
    if (e) {
      await patchEntry(e.id, data);
      toast('Opgeslagen');
    } else {
      const row = await addEntry({ type: 'sleep', kind: 'sleep', ...data });
      loggedToast(row, row.ended_at ? `Slaapje van ${spanText(new Date(row.ended_at) - new Date(row.occurred_at))} opgeslagen` : 'Slaapje gestart', {
        sub: row.ended_at ? `${fmtTime(row.occurred_at)}–${fmtTime(row.ended_at)}` : `Sinds ${fmtTime(row.occurred_at)}`,
      });
    }
  } catch (err) { failSleep(err); }
});

$('#sleep-starts').addEventListener('click', ev => {
  const btn = ev.target.closest('[data-ago]');
  if (!btn) return;
  flash(btn);
  if (activeSleep()) stopSleep(Number(btn.dataset.ago)); else startSleep(Number(btn.dataset.ago));
});
$('#sleep-edit').addEventListener('click', () => { const e = activeSleep(); if (e) openSleep(e.id); });
$('#sleep-past').addEventListener('click', () => openSleep(null));

// Sleep that day in the day overview, only on days with sleep (a night counts for the part on each day).
function sleepStat(list, from, to) {
  const day = list.filter(isSleep);
  if (!day.length) return '';
  return `<div class="stat wide sleep-stat">${icon('moon')}<span><b>${hoursText(sleepIn(day, +from, +to))} geslapen</b> · ${day.length} keer</span></div>`;
}

// Extra line of a sleep in the logbook: which part fell on another day, and how long the baby was awake before it.
function sleepSub(e, from) {
  const awake = awakeBefore(e, sleeps());
  return [
    e.ended_at ? '' : 'bezig',
    new Date(e.occurred_at) < from ? 'begon de dag ervoor' : '',
    awake >= MIN && awake < AWAKE_MAX ? `daarvoor ${spanText(awake)} wakker` : '',
  ].filter(Boolean).join(' · ');
}

// ---------- diapers ----------
// A diaper whose save is still on its way: extra taps on the same button don't log it twice.
const diaperBusy = new Set();
async function logDiaper(kind, btn) {
  flash(btn);
  if (diaperBusy.has(kind)) return;
  diaperBusy.add(kind);
  try {
    const row = await addEntry({ type: 'diaper', kind });
    loggedToast(row, `${describe(row)} toegevoegd`, { onSuper: () => markSuper(row.id, true) });
  } catch (err) { fail(err); } finally { diaperBusy.delete(kind); }
}

async function markSuper(id, on) {
  try {
    await patchEntry(id, { super_diaper: on });
    const row = entries.find(e => e.id === id);
    if (on && row) loggedToast(row, 'Superluier gelogd', { onUndo: () => markSuper(id, false) });
    else toast('Opgeslagen');
  } catch (err) { failSuper(err); }
}
// Before migration 009 the column doesn't exist yet.
function failSuper(err) {
  console.error(err);
  toast(/super_diaper/.test(err.message)
    ? 'Niet opgeslagen: de database moet nog bijgewerkt worden voor de superluier.'
    : `Niet opgeslagen: ${err.message}`);
}

// ---------- feeding session ----------
// Pause the running breast timer: fold elapsed time into that side's seconds.
function stopTimerPatch(s) {
  if (!s.timer_side || !s.timer_started_at) return {};
  return {
    [`${s.timer_side}_sec`]: Math.round(sideSeconds(s, s.timer_side)),
    timer_side: null,
    timer_started_at: null,
    tags: [...(s.tags || []), ...runningBout(s)],
  };
}

async function startSession() {
  flash($('#start-feed'));
  const alc = alcoholStatus();
  try {
    const row = await addEntry({
      type: 'feed', kind: 'session', occurred_at: new Date().toISOString(),
      ended_at: null, left_sec: 0, right_sec: 0, timer_side: null, timer_started_at: null, tags: [],
    });
    if (alc && Date.now() < alc.clear) {
      loggedToast(row, `Let op: nog alcohol tot ±${timeFmt.format(alc.clear)}`, { sub: `Gestart om ${fmtTime(row.occurred_at)}` });
    } else loggedToast(row, 'Voeding gestart');
  } catch (err) { fail(err); }
}

async function toggleSide(side, btn) {
  const s = activeSession();
  if (!s) return;
  flash(btn);
  const wasOn = s.timer_side === side;
  const patch = stopTimerPatch(s);
  if (!wasOn) {
    patch.timer_side = side;
    patch.timer_started_at = new Date().toISOString();
  }
  try { await patchEntry(s.id, patch); } catch (err) { fail(err); }
}

const boutsTags = e => (e?.tags || []).filter(t => t.startsWith(BOUT));
const SIDE_NL = { left: 'links', right: 'rechts' };
// "Getimed: 14:05 links 8 min, 14:15 rechts 6 min" in the feed sheet.
function renderBouts(s) {
  const bouts = boutsOf(s);
  if (s?.timer_side && s.timer_started_at) bouts.push({ side: s.timer_side, at: s.timer_started_at, sec: (Date.now() - new Date(s.timer_started_at)) / 1000, live: true });
  const el = $('#s-bouts');
  el.hidden = !bouts.length;
  if (el.hidden) { el.innerHTML = ''; return; }
  const count = side => bouts.filter(b => b.side === side).length;
  const sum = [['left', 'links'], ['right', 'rechts']].filter(([k]) => count(k)).map(([k, l]) => `${count(k)}× ${l}`).join(', ');
  el.innerHTML = `<p class="bouts-head">Getimed: ${sum}</p><ol>${bouts.map(b =>
    `<li><span>${fmtTime(b.at)}</span><span>${SIDE_NL[b.side] || ''}</span><span>${b.live ? 'loopt nog' : b.sec < 60 ? '<1 min' : `${minutes(b.sec)} min`}</span></li>`).join('')}</ol>`;
}

// Continue a finished feed: clear its end so the timers can run again.
async function resumeSession(id) {
  const s = entries.find(e => e.id === id);
  if (!s || !isSession(s) || !s.ended_at || activeSession()) return;
  const tag = [REOPEN.slice(0, -1), s.ended_at, Math.round(s.left_sec || 0), Math.round(s.right_sec || 0)].join('|');
  try {
    await patchEntry(s.id, { ended_at: null, timer_side: null, timer_started_at: null, tags: [...withoutReopen(s.tags), tag] });
    toast('Voeding hervat. Tik op links of rechts om verder te timen.');
    if (document.querySelector('.panel[data-panel="vandaag"]')?.hidden) showTab('vandaag');
  } catch (err) { fail(err); }
}

// "Toch klaar" on a reopened feed: back to how it was before reopening.
async function undoResume(s) {
  const info = reopenInfo(s);
  if (!info) return;
  try {
    await patchEntry(s.id, {
      ended_at: info.ended_at, left_sec: info.left_sec, right_sec: info.right_sec,
      timer_side: null, timer_started_at: null,
      tags: withoutReopen(s.tags).filter(t => !t.startsWith(BOUT) || new Date(boutsOf({ tags: [t] })[0].at) < new Date(info.ended_at)),
    });
    toast('Voeding weer afgesloten zoals hij was');
  } catch (err) { fail(err); }
}

// Bottle ml on the running session: saved shortly after the last tap, so +30 +15 is one save.
let bottleSave = null;
function setSessionBottle(ml) {
  clearTimeout(bottleSave);
  bottleSave = setTimeout(async () => {
    bottleSave = null;
    const s = activeSession();
    if (!s || (s.amount_ml || 0) === ml) return;
    if (ml) safeSet(BOTTLE_KEY, String(ml));
    const tags = withMilk(s.tags, ml ? milkOf(s) || lastMilk() : null);
    try { await patchEntry(s.id, { amount_ml: ml || null, tags }); } catch (err) { fail(err); }
  }, 700);
}
activeMl.onChange = setSessionBottle;
activeMl.onBlur = () => { if (!bottleSave) renderActive(); };

async function setSessionMilk(milk) {
  const s = activeSession();
  if (!s || !(milk in MILK)) return;
  safeSet(MILK_KEY, milk);
  if (!s.amount_ml) { renderActive(); return; }
  try { await patchEntry(s.id, { tags: withMilk(s.tags, milk) }); } catch (err) { fail(err); }
}

// Session sheet. mode: 'finish' (end running session), 'edit' (existing), 'new' (enter afterwards).
let sheet = null;
function renderTagChips(el, tags, selected) {
  el.innerHTML = Object.entries(tags).map(([key, label]) =>
    `<button type="button" class="chip" data-tag="${key}" aria-pressed="${selected.includes(key)}">${label}</button>`).join('');
}

function syncSessionSheet() {
  const start = startPicker.date;
  const end = endPicker.date;
  const parts = [];
  if (start && end) {
    if (end < start) parts.push('Einde ligt voor het begin.');
    else parts.push(`Duur: ${duration(end - start).replace('zojuist', '0 min')}`);
  }
  if (sheet?.pausedAt && !endPicker.touched) parts.push('· Einde staat op het moment dat je stopte.');
  $('#s-duration').textContent = parts.join(' ');
}

// Finishing: suggest the last pause for a breast-only feed, else now.
function suggestEnd(ml) {
  sheet.pausedAt = lastPause(sheet.original, ml);
  endPicker.set(sheet.pausedAt ?? new Date().toISOString());
}

const FINE_POINTER = matchMedia('(pointer: fine)').matches;
// Open a bottom sheet scrolled to the top, with focus on its title (not on a field) so iOS
// doesn't pop up a picker or keyboard and shift the sheet as soon as it opens.
function showSheet(dialog) {
  dialog.showModal();
  dialog.scrollTop = 0;
  dialog.querySelector('h2')?.focus({ preventScroll: true });
}

function openSession(id, mode, focus) {
  const s = id ? entries.find(e => e.id === id) : null;
  sheet = { id, mode, original: s };
  const now = new Date().toISOString();
  $('#session-title').textContent =
    mode === 'finish' ? 'Voeding afronden' : mode === 'new' ? 'Eerdere voeding' : 'Voeding bewerken';
  $('#s-save').textContent = mode === 'finish' ? 'Afronden' : 'Opslaan';
  $('#s-delete').hidden = mode === 'new';
  $('#s-resume').hidden = !(mode === 'edit' && s && resumable()?.id === s.id);

  const startIso = s?.occurred_at ?? new Date(Date.now() - 20 * MIN).toISOString();
  // Only a running session may be saved without an end time.
  endPicker.nullable = mode === 'edit' && !s?.ended_at;
  startPicker.set(startIso);
  if (mode === 'finish') suggestEnd(s?.amount_ml);
  else endPicker.set(mode === 'new' ? now : s?.ended_at);
  const l = s ? minutes(sideSeconds(s, 'left')) : '';
  const r = s ? minutes(sideSeconds(s, 'right')) : '';
  $('#s-left').value = $('#s-left').defaultValue = l || '';
  $('#s-right').value = $('#s-right').defaultValue = r || '';
  sheetMl.set(s?.amount_ml || 0);
  $('#s-note').value = s?.note || '';
  $('#s-milk').innerHTML = milkButtons(milkOf(s) || lastMilk());
  renderTagChips($('#s-tags-how'), TAGS_HOW, s?.tags || []);
  renderTagChips($('#s-tags-baby'), TAGS_BABY, s?.tags || []);
  setFirstSide(firstSideOf(s));
  renderBouts(s);
  syncSessionSheet();
  showSheet($('#session-dialog'));
  // On phones, focusing a field opens the keyboard and scrolls the sheet past the times; only do it with a mouse.
  if (focus && FINE_POINTER) $(focus).focus({ preventScroll: true });
}

$('#session-form').addEventListener('input', syncSessionSheet);
endPicker.onChange = syncSessionSheet;
// A bottle added (or removed) while finishing changes the suggested end, until you set the end yourself.
sheetMl.onChange = ml => {
  if (sheet?.mode === 'finish' && !endPicker.touched) suggestEnd(ml);
  syncSessionSheet();
};
// Entering a feed afterwards: the end moves along with the start until you set the end yourself.
startPicker.onChange = () => {
  if (sheet?.mode === 'new' && !endPicker.touched && startPicker.date) {
    endPicker.set(new Date(Math.min(Date.now(), +startPicker.date + 20 * MIN)).toISOString());
  }
  syncSessionSheet();
};
// "Begonnen met": tap a side to choose it, tap it again to leave it open.
function setFirstSide(side) {
  $('#s-first').querySelectorAll('[data-first]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.first === side)));
}
$('#s-first').addEventListener('click', ev => {
  const btn = ev.target.closest('[data-first]');
  if (btn) setFirstSide(btn.getAttribute('aria-pressed') === 'true' ? null : btn.dataset.first);
});
$('#s-milk').addEventListener('click', ev => {
  const btn = ev.target.closest('[data-milk]');
  if (!btn) return;
  $('#s-milk').querySelectorAll('[data-milk]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
});
for (const el of [$('#s-tags-how'), $('#s-tags-baby')]) {
  el.addEventListener('click', ev => {
    const chip = ev.target.closest('.chip');
    if (!chip) return;
    const on = chip.getAttribute('aria-pressed') !== 'true';
    chip.setAttribute('aria-pressed', String(on));
    // "Fles leeg" and "Fles niet leeg" exclude each other.
    const other = { bottle_empty: 'bottle_left', bottle_left: 'bottle_empty' }[chip.dataset.tag];
    if (on && other) el.querySelector(`[data-tag="${other}"]`)?.setAttribute('aria-pressed', 'false');
  });
}

$('#session-dialog').addEventListener('close', async () => {
  const action = $('#session-dialog').returnValue;
  const ctx = sheet;
  sheet = null;
  $('#session-dialog').returnValue = '';
  if (!ctx || !action || action === 'cancel') return;
  const s = ctx.original;
  try {
    if (action === 'delete') {
      if (s) await removeEntry(s, 'Voeding verwijderd');
      return;
    }
    if (action === 'resume') {
      if (s) await resumeSession(s.id);
      return;
    }
    const secs = (input, side) => {
      if (input.value === input.defaultValue && s) return Math.round(sideSeconds(s, side));
      return Math.max(0, Math.round(Number(input.value) || 0) * 60);
    };
    const ml = sheetMl.value || null;
    if (ml) safeSet(BOTTLE_KEY, String(ml));
    const milk = $('#s-milk [aria-pressed="true"]')?.dataset.milk || null;
    if (ml && milk) safeSet(MILK_KEY, milk);
    // The start side is only stored when it was chosen by hand (it differs from what the timer history says).
    const firstPicked = $('#s-first [aria-pressed="true"]')?.dataset.first || null;
    const firstAuto = firstSideOf({ ...s, tags: (s?.tags || []).filter(t => !FIRST_TAGS.includes(t)) });
    const tags = withFirst(withMilk([...document.querySelectorAll('#s-tags-how .chip, #s-tags-baby .chip')]
      .filter(c => c.getAttribute('aria-pressed') === 'true').map(c => c.dataset.tag), ml ? milk : null),
      firstPicked && firstPicked !== firstAuto ? firstPicked : null);
    const occurred_at = startPicker.read(s?.occurred_at);
    let ended_at = endPicker.read(s?.ended_at);
    if (ended_at && ended_at < occurred_at) ended_at = occurred_at;
    const data = {
      occurred_at,
      ended_at,
      left_sec: secs($('#s-left'), 'left'),
      right_sec: secs($('#s-right'), 'right'),
      amount_ml: ml,
      tags,
      note: $('#s-note').value.trim() || null,
    };
    // Finishing (or giving an end time) stops any running timer and ends a reopened feed for good.
    if (ended_at) Object.assign(data, { timer_side: null, timer_started_at: null });
    // Keep the timer history (and, while still running, the reopen marker): the chips don't hold them.
    if (s) {
      const runningSideKept = s.timer_side && $(`#s-${s.timer_side}`).value === $(`#s-${s.timer_side}`).defaultValue;
      data.tags = [...tags, ...boutsTags(s),
        ...(ended_at && runningSideKept ? runningBout(s) : []),
        ...(!ended_at && reopenInfo(s) ? [reopenInfo(s).tag] : [])];
    }
    if (ctx.mode === 'new') {
      const row = await addEntry({ type: 'feed', kind: 'session', timer_side: null, timer_started_at: null, ...data });
      loggedToast(row, 'Voeding opgeslagen');
    } else {
      // Keep a running timer running when only editing without an end time.
      if (!ended_at && s.timer_side) {
        const changed = side => $(`#s-${side}`).value !== $(`#s-${side}`).defaultValue;
        if (changed(s.timer_side)) {
          Object.assign(data, { timer_side: null, timer_started_at: null });
        } else {
          data[`${s.timer_side}_sec`] = s[`${s.timer_side}_sec`] || 0;
        }
      }
      await patchEntry(s.id, data);
      if (ctx.mode === 'finish') {
        const done = { ...s, ...data };
        loggedToast(done, `Afgerond: ${describe(done)}`, { sub: `Klaar om ${fmtTime(ended_at)}`, onUndo: null });
      } else toast('Opgeslagen');
    }
  } catch (err) { fail(err); }
});

// ---------- edit sheet (diapers, old single feeds) ----------
let editing = null;
function setEditKind(kind) {
  $('#edit-kind').querySelectorAll('[data-kind]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.kind === kind)));
}
$('#edit-kind').addEventListener('click', ev => {
  const btn = ev.target.closest('[data-kind]');
  if (btn) { setEditKind(btn.dataset.kind); renderEditPoo(); }
});
function openEntry(id) {
  const e = entries.find(x => x.id === id) || weights.find(x => x.id === id) || lengths.find(x => x.id === id) || cries.find(x => x.id === id);
  if (!e) return;
  if (isCry(e)) { openCry(id, 'edit'); return; }
  if (isSleep(e)) { openSleep(id); return; }
  if (isSession(e)) { openSession(id, isRunning(e) ? 'edit' : 'edit'); return; }
  if (isWeight(e)) { openWeight(id); return; }
  if (isLength(e)) { openLength(id); return; }
  if (isTemp(e)) { openTemp(id); return; }
  editing = e;
  $('#edit-title').textContent = e.type === 'diaper' ? 'Luier aanpassen' : describe(e);
  $('#edit-kind').hidden = e.type !== 'diaper';
  $('#edit-super').hidden = e.type !== 'diaper';
  $('#edit-super-switch').checked = isSuper(e);
  setEditKind(e.kind);
  editPoo = pooOf(e);
  renderEditPoo();
  editPicker.set(e.occurred_at);
  openEditTemp(e);
  $('#edit-amount-field').hidden = e.kind !== 'bottle';
  $('#edit-amount').value = e.amount_ml ? String(U.toVol(e.amount_ml)).replace('.', ',') : '';
  $('#edit-note').value = e.note ?? '';
  showSheet($('#edit-dialog'));
}

$('#edit-dialog').addEventListener('close', async () => {
  const action = $('#edit-dialog').returnValue;
  const entry = editing;
  const reading = editTemp;
  editing = null;
  $('#edit-dialog').returnValue = '';
  if (!entry || action === 'cancel' || !action) return;
  try {
    if (action === 'delete') {
      await removeEntry(entry);
    } else if (action === 'save') {
      const patch = {
        occurred_at: editPicker.read(entry.occurred_at),
        note: $('#edit-note').value.trim() || null,
      };
      const kind = $('#edit-kind [aria-pressed="true"]')?.dataset.kind;
      if (entry.type === 'diaper' && kind && kind !== entry.kind) patch.kind = kind;
      const sup = $('#edit-super-switch').checked;
      if (entry.type === 'diaper' && sup !== isSuper(entry)) patch.super_diaper = sup;
      if (entry.type === 'diaper') {
        // Only poop diapers keep a colour.
        const poo = (patch.kind || entry.kind) === 'wet' ? null : editPoo;
        if (poo !== pooOf(entry)) patch.tags = withPoo(entry.tags, poo);
      }
      if (entry.kind === 'bottle') patch.amount_ml = U.fromVol(U.parseNum($('#edit-amount').value)) || null;
      await patchEntry(entry.id, patch);
      if (entry.type === 'diaper' && await saveEditTemp(reading, patch.occurred_at)) return;
      toast(patch.super_diaper ? 'Superluier gelogd'
        : patch.kind ? `Opgeslagen: ${describe({ ...entry, ...patch })}` : 'Opgeslagen');
    }
  } catch (err) { failSuper(err); }
});

// ---------- weight ----------
// Weighings are entries of type 'weight' with the weight in whole grams (weight_g).
const shortDate = new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'short' });
const grams = U.weight;
const signedGrams = U.weightDiff;
const axisFmt = new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 2 });
const kgFmt = new Intl.NumberFormat('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 3 });
const pctText = (part, whole) => new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 1, signDisplay: 'always' }).format((part / whole) * 100);
let weightShowAll = false;
let weightEditing = null;

const parseWeight = U.parseWeight;

function previewWeight(showError = false) {
  const raw = $('#weight-input').value;
  const g = parseWeight(raw);
  const el = $('#weight-preview');
  el.classList.toggle('error', g == null && (showError === true || raw.trim().length > 0));
  const lb = U.isLb();
  el.textContent = g != null ? (lb ? `= ${grams(g)} (${countFmt.format(g)} g)` : `= ${grams(g)} (${kgFmt.format(g / 1000)} kg)`)
    : raw.trim() ? (lb ? 'Dat lijkt geen gewicht. Typ bijvoorbeeld 8 lb 8 oz, 8 8 of 8,5 (pound).' : 'Dat lijkt geen gewicht. Typ bijvoorbeeld 3850 (gram) of 3,85 (kilo).')
    : showError === true ? 'Vul het gewicht in.' : lb ? 'In pound en ounce, bijvoorbeeld 8 lb 8 oz of 8 8.' : 'In gram of kilo, bijvoorbeeld 3850 of 3,85.';
}

// The first weighing on (or the day after) the birth date counts as the birth weight.
function birthWeight() {
  const b = birth();
  const first = weights.at(-1);
  if (!b?.date || !first) return null;
  const [y, m, d] = b.date.split('-').map(Number);
  const days = (startOfDayOf(first.occurred_at) - new Date(y, m - 1, d)) / DAY;
  return Math.round(days) <= 1 && days >= 0 ? first : null;
}
const startOfDayOf = iso => { const d = new Date(iso); d.setHours(0, 0, 0, 0); return d; };
const daysBetween = (a, b) => Math.round((startOfDayOf(b) - startOfDayOf(a)) / DAY);
const daysText = n => (n === 0 ? 'dezelfde dag' : n === 1 ? '1 dag' : `${n} dagen`);

function renderWeight() {
  const last = weights[0];
  const prev = weights[1];
  const card = $('#weight-card');
  card.classList.toggle('empty', !last);
  if (!last) {
    $('#weight-now').textContent = 'Nog niet gewogen';
    $('#weight-when').textContent = 'Vul het gewicht in als jullie de baby gewogen hebben, bijvoorbeeld na het consultatiebureau.';
    $('#weight-trend').innerHTML = '';
  } else {
    $('#weight-now').textContent = grams(last.weight_g);
    const d = daysBetween(last.occurred_at, new Date());
    $('#weight-when').textContent = `Gewogen ${d === 0 ? 'vandaag' : d === 1 ? 'gisteren' : `${d} dagen geleden`} · ${shortDate.format(new Date(last.occurred_at))}`;
    const rows = [];
    if (prev) {
      const diff = last.weight_g - prev.weight_g;
      const days = daysBetween(prev.occurred_at, last.occurred_at);
      const perDay = days >= 1 ? ` · ${U.weightPerDay(diff / days)} per dag` : '';
      rows.push(`<li><b>${signedGrams(diff)}</b> sinds vorige keer <span>(${daysText(days)})${perDay}</span></li>`);
    }
    const bw = birthWeight();
    const base = bw || weights.at(-1);
    if (weights.length > 1 && base.id !== prev?.id) {
      const diff = last.weight_g - base.weight_g;
      rows.push(`<li><b>${signedGrams(diff)}</b> ${bw ? 'sinds geboorte' : `sinds ${shortDate.format(new Date(base.occurred_at))}`} <span>(${pctText(diff, base.weight_g)}%)</span></li>`);
    } else if (bw && prev?.id === bw.id) {
      rows[0] = rows[0].replace('sinds vorige keer', 'sinds geboorte');
    }
    $('#weight-trend').innerHTML = rows.join('');
  }
  renderWeightChart();

  // History
  const shown = weightShowAll ? weights : weights.slice(0, 4);
  $('#weight-list').innerHTML = shown.map((e, i) => {
    const before = weights[weights.indexOf(e) + 1];
    const who = nameFor(e);
    const sub = [e.note, who ? `door ${who}` : ''].filter(Boolean).join(' · ');
    return `<li><button type="button" class="weight-row" data-id="${escapeHtml(e.id)}">
      <span class="when">${escapeHtml(shortDate.format(new Date(e.occurred_at)))}<small>${fmtTime(e.occurred_at)}</small></span>
      <span class="what"><b>${grams(e.weight_g)}</b>${sub ? `<small>${escapeHtml(sub)}</small>` : ''}</span>
      <span class="gap">${before ? signedGrams(e.weight_g - before.weight_g) : ''}</span>
    </button></li>`;
  }).join('');
  $('#weight-list').hidden = !weights.length;
  $('#weight-more').hidden = weights.length <= 4;
  $('#weight-more').textContent = weightShowAll ? 'Minder tonen' : `Alle ${weights.length} metingen tonen`;
}

// Small line charts over time (weight, length), one point per measurement. Tap or drag to read a point.
const TRENDS = {
  weight: {
    sel: '#weight-chart', list: () => weights, raw: e => e.weight_g, disp: g => U.chartWeight(g), unit: () => U.chartUnit(),
    // Nice gridlines every 100/250/500/1000 g (or ¼, ½, 1, 2 lb), by the spread in grams.
    steps: () => (U.isLb() ? [U.G_PER_LB / 4, U.G_PER_LB / 2, U.G_PER_LB, 2 * U.G_PER_LB] : [100, 250, 500, 1000]),
    limits: [400, 1200, 3000],
    text: e => grams(e.weight_g), label: n => `Gewicht in de tijd, ${n} metingen`,
  },
  length: {
    sel: '#length-chart', list: () => lengths, raw: e => e.length_mm, disp: mm => mm / 10, unit: () => 'cm',
    // Every ½, 1, 2 or 5 cm, by the spread in millimetres.
    steps: () => [5, 10, 20, 50],
    limits: [20, 60, 150],
    text: e => cm(e.length_mm), label: n => `Lengte in de tijd, ${n} metingen`,
  },
};
const trendPoints = { weight: [], length: [] };

function renderWeightChart() { renderTrendChart('weight'); }

function renderTrendChart(metric) {
  const T = TRENDS[metric];
  const wrap = $(T.sel);
  const pts = [...T.list()].reverse();
  wrap.hidden = pts.length < 2;
  if (pts.length < 2) { trendPoints[metric] = []; return; }
  const W = Math.max(240, Math.round(wrap.clientWidth || 320));
  const H = 150;
  const pad = { l: 40, r: 14, t: 26, b: 24 };
  const t0 = new Date(pts[0].occurred_at).getTime();
  const t1 = Math.max(t0 + DAY, new Date(pts.at(-1).occurred_at).getTime());
  let lo = Math.min(...pts.map(T.raw));
  let hi = Math.max(...pts.map(T.raw));
  // Gridlines at a step that fits the spread, with a little room above and below.
  const steps = T.steps();
  const [l1, l2, l3] = T.limits;
  const step = hi - lo > l3 ? steps[3] : hi - lo > l2 ? steps[2] : hi - lo > l1 ? steps[1] : steps[0];
  lo = Math.floor((lo - step * 0.3) / step) * step;
  hi = Math.ceil((hi + step * 0.3) / step) * step;
  const x = t => pad.l + ((t - t0) / (t1 - t0)) * (W - pad.l - pad.r);
  const y = v => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
  const points = trendPoints[metric] = pts.map(p => ({ e: p, x: x(new Date(p.occurred_at).getTime()), y: y(T.raw(p)) }));

  let grid = '';
  for (let v = lo; v <= hi + 1e-6; v += step) {
    grid += `<line class="grid" x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}"/>`;
    grid += `<text class="axis" x="${pad.l - 6}" y="${y(v) + 4}" text-anchor="end">${axisFmt.format(T.disp(v))}</text>`;
  }
  const dates = `<text class="axis" x="${pad.l}" y="${H - 6}">${escapeHtml(shortDate.format(new Date(t0)))}</text>`
    + `<text class="axis" x="${W - pad.r}" y="${H - 6}" text-anchor="end">${escapeHtml(shortDate.format(new Date(pts.at(-1).occurred_at)))}</text>`
    + `<text class="axis unit" x="${pad.l - 6}" y="11" text-anchor="end">${T.unit()}</text>`;
  const line = `<polyline class="line" points="${points.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}"/>`;
  const dots = points.map((p, i) => `<circle class="pt${i === points.length - 1 ? ' last' : ''}" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4"/>`).join('');
  const html = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${T.label(pts.length)}">
    ${grid}${dates}${line}${dots}<g class="trend-pick"></g></svg><p class="weight-tip"></p>`;
  if (wrap.dataset.html !== html) {
    wrap.dataset.html = html;
    wrap.innerHTML = html;
    showTrendPoint(metric, points.length - 1);
  }
}

function showTrendPoint(metric, i) {
  const p = trendPoints[metric][i];
  if (!p) return;
  const wrap = $(TRENDS[metric].sel);
  const tip = wrap.querySelector('.weight-tip');
  const pick = wrap.querySelector('.trend-pick');
  if (pick) pick.innerHTML = `<line class="cross" x1="${p.x}" x2="${p.x}" y1="18" y2="${150 - 24}"/><circle class="pt on" cx="${p.x}" cy="${p.y}" r="5.5"/>`;
  if (tip) tip.textContent = `${TRENDS[metric].text(p.e)} op ${dayFmt.format(new Date(p.e.occurred_at))}`;
}

function pickTrendPoint(metric, ev) {
  const points = trendPoints[metric];
  if (!points.length || (ev.type === 'pointermove' && !ev.buttons && ev.pointerType !== 'mouse')) return;
  const svg = $(TRENDS[metric].sel).querySelector('svg');
  if (!svg) return;
  const r = svg.getBoundingClientRect();
  const px = ((ev.clientX - r.left) / r.width) * svg.viewBox.baseVal.width;
  let best = 0;
  points.forEach((p, i) => { if (Math.abs(p.x - px) < Math.abs(points[best].x - px)) best = i; });
  showTrendPoint(metric, best);
}

function openWeight(id) {
  const e = id ? weights.find(x => x.id === id) || entries.find(x => x.id === id) : null;
  if (id && !e) return;
  weightEditing = e;
  $('#weight-title').textContent = e ? 'Weging aanpassen' : 'Gewicht invoeren';
  $('#weight-input').value = e ? U.weightInputValue(e.weight_g) : '';
  weightPicker.max = new Date(Date.now() + 5 * MIN);
  weightPicker.set(e ? e.occurred_at : new Date().toISOString());
  $('#weight-note').value = e?.note ?? '';
  $('#weight-delete').hidden = !e;
  previewWeight();
  showSheet($('#weight-dialog'));
}

$('#weight-dialog').addEventListener('close', async () => {
  const dialog = $('#weight-dialog');
  const action = dialog.returnValue;
  const entry = weightEditing;
  weightEditing = null;
  dialog.returnValue = '';
  if (!action || action === 'cancel') return;
  try {
    if (action === 'delete' && entry) {
      await removeEntry(entry, 'Weging verwijderd');
      return;
    }
    const g = parseWeight($('#weight-input').value);
    if (g == null) return;
    const fields = {
      weight_g: g,
      occurred_at: weightPicker.read(entry?.occurred_at),
      note: $('#weight-note').value.trim() || null,
    };
    if (entry) {
      await patchEntry(entry.id, fields);
      toast('Opgeslagen');
    } else {
      const row = await addEntry({ type: 'weight', kind: 'weight', ...fields });
      loggedToast(row, `Opgeslagen: ${grams(g)}`);
    }
  } catch (err) {
    console.error(err);
    toast(/weight_g|check constraint|violates|schema cache/i.test(err.message)
      ? 'Niet opgeslagen: de database moet nog bijgewerkt worden voor gewicht.'
      : `Niet opgeslagen: ${err.message}`);
  }
});

// ---------- temperature ----------
// Body temperature readings: entries of type 'temp', temp_c in °C, kind = where it was measured.
const TEMP_SHOW = DAY;          // Vandaag shows the latest reading this long
const METHOD_KEY = 'babylog.tempMethod';
let tempEditing = null;
let tempAt = null;
let tempMethodPick = null;
const tempAdviceFor = e => tempAdvice(Number(e.temp_c), ageDays(e.occurred_at));
const lastMethod = () => tempMethod(safeGet(METHOD_KEY))?.key || 'rectal';

// Highest reading of the day in the logbook stats, only when something was measured.
function tempStat(list) {
  const temps = list.filter(isTemp);
  if (!temps.length) return '';
  const max = temps.reduce((a, b) => (b.temp_c > a.temp_c ? b : a));
  const adv = tempAdviceFor(max);
  return `<div class="stat wide temp-stat lvl-${adv?.level}">${icon('thermometer')}<span><b>${temps.length > 1 ? 'Hoogste ' : ''}${tempText(max.temp_c)}</b> · ${escapeHtml(adv?.short || '')}${temps.length > 1 ? ` · ${temps.length}× gemeten` : ''}</span></div>`;
}

// Vandaag: the latest reading for a day after measuring, with advice when it is not normal.
// With the block switched on it stays, as a button to measure.
function renderTemp() {
  const last = entries.find(isTemp);
  const recent = Boolean(last) && Date.now() - new Date(last.occurred_at) < TEMP_SHOW;
  const show = recent || shown('temp');
  $('#temp-card').hidden = !show;
  if (!show) return;
  const adv = recent ? tempAdviceFor(last) : null; // no advice on an old reading
  const m = tempMethod(last?.kind);
  // With fever the card goes to the top of Vandaag; otherwise it sits above the vitamins.
  const card = $('#temp-card');
  const fever = adv?.level === 'call' || adv?.level === 'urgent';
  if (fever) { if ($('#vit-banner').nextElementSibling !== card) $('#vit-banner').after(card); }
  else if ($('#panel-vandaag .widget-grid').previousElementSibling !== card) $('#panel-vandaag .widget-grid').before(card);
  $('#temp-card').className = `widget temp-widget lvl-${adv?.level}`;
  $('#temp-again-text').textContent = recent ? 'Opnieuw meten' : 'Meten';
  $('#temp-last').hidden = !last;
  $('#temp-none').hidden = Boolean(last);
  $('#temp-alert').hidden = true;
  if (!last) return;
  $('#temp-now').textContent = tempText(last.temp_c);
  $('#temp-when').textContent = [`${ago(last.occurred_at)} om ${fmtTime(last.occurred_at)}`, m ? m.label.toLowerCase() : '', adv?.level === 'ok' ? adv.short : ''].filter(Boolean).join(' · ');
  $('#temp-last').dataset.id = last.id;
  const alert = adv && adv.level !== 'ok';
  $('#temp-alert').hidden = !alert;
  if (alert) $('#temp-alert').textContent = adv.text;
}

// id: 'temp' (temperature sheet) or 'edit-temp' (inside the diaper sheet).
function renderTempMethods(id = 'temp', pick = tempMethodPick) {
  $(`#${id}-method`).innerHTML = TEMP_METHODS.map(m =>
    `<button type="button" data-method="${m.key}" aria-pressed="${m.key === pick}">${m.label}</button>`).join('');
  const note = tempMethod(pick)?.note;
  $(`#${id}-method-note`).hidden = !note;
  $(`#${id}-method-note`).textContent = note || '';
}
function renderTempAdvice(id, c, date) {
  const adv = c != null ? tempAdvice(c, ageDays((date || new Date()).toISOString())) : null;
  const box = $(`#${id}-advice`);
  box.hidden = !adv;
  if (adv) {
    box.className = `poo-advice ${adv.level}`;
    box.innerHTML = `${escapeHtml(adv.text)}<small>Bron: ${TEMP_SOURCES.slice(0, 2).map(x =>
      `<a href="${x.url}" target="_blank" rel="noopener">${escapeHtml(x.label)}</a>`).join(' en ')}. Twijfel je, bel dan altijd de huisarts.</small>`;
  }
}
const TEMP_TYPO = 'Dat lijkt geen lichaamstemperatuur. Typ bijvoorbeeld 37,2.';

function previewTemp(showError = false) {
  const raw = $('#temp-input').value;
  const c = parseTemp(raw);
  const el = $('#temp-preview');
  el.classList.toggle('error', c == null && (showError === true || raw.trim().length > 0));
  el.textContent = c != null ? `= ${tempText(c)}`
    : raw.trim() ? TEMP_TYPO
    : showError === true ? 'Vul de temperatuur in.' : 'Zoals op de thermometer, bijvoorbeeld 37,2.';
  renderTempAdvice('temp', c, tempPicker.date);
}

// at: suggested time for a new reading (the diaper it goes with).
function openTemp(id, at = null) {
  const e = id ? entries.find(x => x.id === id) : null;
  if (id && !e) return;
  tempEditing = e;
  tempAt = at;
  tempMethodPick = e ? e.kind : lastMethod();
  $('#temp-title').textContent = e ? 'Temperatuur aanpassen' : 'Temperatuur';
  $('#temp-input').value = e ? String(e.temp_c).replace('.', ',') : '';
  tempPicker.max = new Date(Date.now() + 5 * MIN);
  tempPicker.set(e?.occurred_at ?? at ?? new Date().toISOString());
  $('#temp-note').value = e?.note ?? '';
  $('#temp-delete').hidden = !e;
  renderTempMethods();
  previewTemp();
  showSheet($('#temp-dialog'));
}

$('#temp-method').addEventListener('click', ev => {
  const btn = ev.target.closest('[data-method]');
  if (!btn) return;
  tempMethodPick = btn.dataset.method;
  renderTempMethods();
});
$('#temp-input').addEventListener('input', previewTemp);
tempPicker.onChange = () => previewTemp();
$('#temp-form').addEventListener('submit', ev => {
  if (ev.submitter?.value === 'save' && parseTemp($('#temp-input').value) == null) {
    ev.preventDefault();
    previewTemp(true);
  }
});
$('#temp-dialog').addEventListener('close', async () => {
  const dialog = $('#temp-dialog');
  const action = dialog.returnValue;
  const entry = tempEditing;
  tempEditing = null;
  dialog.returnValue = '';
  if (!action || action === 'cancel') return;
  try {
    if (action === 'delete' && entry) {
      await removeEntry(entry, 'Meting verwijderd');
      return;
    }
    const c = parseTemp($('#temp-input').value);
    if (c == null) return;
    const kind = tempMethod(tempMethodPick)?.key || 'rectal';
    safeSet(METHOD_KEY, kind);
    const fields = {
      kind,
      temp_c: c,
      occurred_at: tempPicker.read(entry?.occurred_at ?? tempAt),
      note: $('#temp-note').value.trim() || null,
    };
    if (entry) {
      await patchEntry(entry.id, fields);
      toast('Opgeslagen');
    } else {
      const row = await addEntry({ type: 'temp', ...fields });
      loggedToast(row, `Opgeslagen: ${tempText(c)}`);
    }
  } catch (err) { failTemp(err); }
});
function failTemp(err) {
  console.error(err);
  toast(/temp_c|check constraint|violates|schema cache/i.test(err.message)
    ? 'Temperatuur niet opgeslagen: de database moet nog bijgewerkt worden voor temperatuur.'
    : `Temperatuur niet opgeslagen: ${err.message}`);
}
$('#temp-again').addEventListener('click', () => openTemp(null));
$('#temp-last').addEventListener('click', ev => openTemp(ev.currentTarget.dataset.id));

// Temperature taken while changing a diaper. It is stored as an ordinary reading with exactly the
// diaper's time; that shared time is what ties the two together.
const DIAPER_TEMP_ASK = 30 * MIN;   // offer it below the diaper buttons this long after a diaper
const DIAPER_TEMP_RECENT = 7 * DAY;  // ...and only while temperatures are being taken these days
const tempOf = d => entries.find(e => isTemp(e) && +new Date(e.occurred_at) === +new Date(d.occurred_at)) || null;

function renderDiaperTemp(diaper) {
  const at = diaper ? +new Date(diaper.occurred_at) : 0;
  // Not when something was measured around or after this diaper already.
  const measured = entries.some(e => isTemp(e) && +new Date(e.occurred_at) >= at - 15 * MIN);
  const last = entries.find(isTemp);
  const recent = Boolean(last) && Date.now() - new Date(last.occurred_at) < DIAPER_TEMP_RECENT;
  $('#diaper-temp').hidden = !diaper || !recent || measured || Date.now() - at >= DIAPER_TEMP_ASK;
  $('#diaper-temp').dataset.at = diaper?.occurred_at || '';
}
$('#diaper-temp').addEventListener('click', ev => openTemp(null, ev.currentTarget.dataset.at));

// Optional temperature field in the diaper sheet. entry: the reading that belongs to this diaper, if any.
let editTemp = null;
function openEditTemp(diaper) {
  const is = diaper.type === 'diaper';
  $('#edit-temp').hidden = !is;
  const entry = is ? tempOf(diaper) : null;
  editTemp = { entry, method: entry?.kind || lastMethod() };
  $('#edit-temp-input').value = entry ? String(entry.temp_c).replace('.', ',') : '';
  renderEditTemp();
}
// How and advice only appear once a temperature is filled in, so a plain diaper stays short.
function renderEditTemp() {
  const raw = $('#edit-temp-input').value.trim();
  const c = parseTemp(raw);
  $('#edit-temp-preview').hidden = !raw || c != null;
  $('#edit-temp-preview').textContent = raw && c == null ? TEMP_TYPO : '';
  $('#edit-temp-how').hidden = c == null;
  renderTempMethods('edit-temp', editTemp?.method);
  renderTempAdvice('edit-temp', c, editPicker.date);
}
$('#edit-temp-input').addEventListener('input', renderEditTemp);
$('#edit-temp-method').addEventListener('click', ev => {
  const btn = ev.target.closest('[data-method]');
  if (!btn || !editTemp) return;
  editTemp.method = btn.dataset.method;
  renderEditTemp();
});
$('#edit-form').addEventListener('submit', ev => {
  const raw = $('#edit-temp-input').value.trim();
  if (ev.submitter?.value === 'save' && !$('#edit-temp').hidden && raw && parseTemp(raw) == null) {
    ev.preventDefault();
    $('#edit-temp-input').focus();
  }
});
// Add, change, move along or remove the reading that belongs to the diaper.
// Returns true when it showed its own message.
async function saveEditTemp({ entry, method }, occurred_at) {
  const c = parseTemp($('#edit-temp-input').value);
  try {
    if (c == null) {
      if (!entry) return false;
      await removeEntry(entry, 'Opgeslagen, temperatuur verwijderd');
      return true;
    }
    const fields = { kind: method, temp_c: c, occurred_at };
    if (!entry) {
      safeSet(METHOD_KEY, method);
      await addEntry({ type: 'temp', ...fields });
    } else if (Number(entry.temp_c) !== c || entry.kind !== method || entry.occurred_at !== occurred_at) {
      await patchEntry(entry.id, fields);
    } else return false;
    toast(`Opgeslagen: luier en ${tempText(c)}`);
  } catch (err) { failTemp(err); }
  return true;
}

// ---------- length ----------
// Length measurements are entries of type 'length' with the length in whole millimetres (length_mm).
const cmFmt = new Intl.NumberFormat('nl-NL', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const cm = mm => `${cmFmt.format(mm / 10)} cm`;
const signedCm = mm => `${mm > 0 ? '+' : mm < 0 ? '−' : '±'}${cm(Math.abs(mm))}`;
let lengthShowAll = false;
let lengthEditing = null;

// Typed length -> millimetres, or null when it can't be a baby's length.
// "50,6" or "50.6" is in cm; a whole number above 250 is read as mm ("506").
function parseLength(text) {
  const m = String(text || '').trim().toLowerCase().replace(',', '.').match(/^(\d+(?:\.\d+)?)\s*(cm|mm)?$/);
  if (!m) return null;
  const n = Number(m[1]);
  const isMm = m[2] === 'mm' || (!m[2] && n >= 250 && Number.isInteger(n));
  const mm = Math.round(isMm ? n : n * 10);
  return mm >= 250 && mm <= 1300 ? mm : null;
}

function previewLength(showError = false) {
  const raw = $('#length-input').value;
  const mm = parseLength(raw);
  const el = $('#length-preview');
  el.classList.toggle('error', mm == null && (showError === true || raw.trim().length > 0));
  el.textContent = mm != null ? `= ${cm(mm)}`
    : raw.trim() ? 'Dat lijkt geen lengte. Typ bijvoorbeeld 50,6 (cm).'
    : showError === true ? 'Vul de lengte in.' : 'In centimeter, bijvoorbeeld 50,6.';
}

function renderLength() {
  const last = lengths[0];
  const prev = lengths[1];
  $('#length-card').classList.toggle('empty', !last);
  if (!last) {
    $('#length-now').textContent = 'Nog niet gemeten';
    $('#length-when').textContent = 'Vul de lengte in als de baby gemeten is, bijvoorbeeld bij het consultatiebureau.';
    $('#length-trend').innerHTML = '';
  } else {
    $('#length-now').textContent = cm(last.length_mm);
    const d = daysBetween(last.occurred_at, new Date());
    $('#length-when').textContent = `Gemeten ${d === 0 ? 'vandaag' : d === 1 ? 'gisteren' : `${d} dagen geleden`} · ${shortDate.format(new Date(last.occurred_at))}`;
    const rows = [];
    if (prev) {
      rows.push(`<li><b>${signedCm(last.length_mm - prev.length_mm)}</b> sinds vorige keer <span>(${daysText(daysBetween(prev.occurred_at, last.occurred_at))})</span></li>`);
      const first = lengths.at(-1);
      if (first.id !== prev.id) {
        rows.push(`<li><b>${signedCm(last.length_mm - first.length_mm)}</b> sinds ${escapeHtml(shortDate.format(new Date(first.occurred_at)))}</li>`);
      }
    }
    $('#length-trend').innerHTML = rows.join('');
  }
  renderTrendChart('length');

  const shown = lengthShowAll ? lengths : lengths.slice(0, 4);
  $('#length-list').innerHTML = shown.map(e => {
    const before = lengths[lengths.indexOf(e) + 1];
    const who = nameFor(e);
    const sub = [e.note, who ? `door ${who}` : ''].filter(Boolean).join(' · ');
    return `<li><button type="button" class="weight-row" data-id="${escapeHtml(e.id)}">
      <span class="when">${escapeHtml(shortDate.format(new Date(e.occurred_at)))}<small>${fmtTime(e.occurred_at)}</small></span>
      <span class="what"><b>${cm(e.length_mm)}</b>${sub ? `<small>${escapeHtml(sub)}</small>` : ''}</span>
      <span class="gap">${before ? signedCm(e.length_mm - before.length_mm) : ''}</span>
    </button></li>`;
  }).join('');
  $('#length-list').hidden = !lengths.length;
  $('#length-more').hidden = lengths.length <= 4;
  $('#length-more').textContent = lengthShowAll ? 'Minder tonen' : `Alle ${lengths.length} metingen tonen`;
}

function openLength(id) {
  const e = id ? lengths.find(x => x.id === id) || entries.find(x => x.id === id) : null;
  if (id && !e) return;
  lengthEditing = e;
  $('#length-title').textContent = e ? 'Lengte aanpassen' : 'Lengte invoeren';
  $('#length-input').value = e ? cmFmt.format(e.length_mm / 10) : '';
  lengthPicker.max = new Date(Date.now() + 5 * MIN);
  lengthPicker.set(e ? e.occurred_at : new Date().toISOString());
  $('#length-note').value = e?.note ?? '';
  $('#length-delete').hidden = !e;
  previewLength();
  showSheet($('#length-dialog'));
}

$('#length-dialog').addEventListener('close', async () => {
  const dialog = $('#length-dialog');
  const action = dialog.returnValue;
  const entry = lengthEditing;
  lengthEditing = null;
  dialog.returnValue = '';
  if (!action || action === 'cancel') return;
  try {
    if (action === 'delete' && entry) {
      await removeEntry(entry, 'Meting verwijderd');
      return;
    }
    const mm = parseLength($('#length-input').value);
    if (mm == null) return;
    const fields = {
      length_mm: mm,
      occurred_at: lengthPicker.read(entry?.occurred_at),
      note: $('#length-note').value.trim() || null,
    };
    if (entry) {
      await patchEntry(entry.id, fields);
      toast('Opgeslagen');
    } else {
      const row = await addEntry({ type: 'length', kind: 'length', ...fields });
      loggedToast(row, `Opgeslagen: ${cm(mm)}`);
    }
  } catch (err) {
    console.error(err);
    toast(/length_mm|check constraint|violates|schema cache/i.test(err.message)
      ? 'Niet opgeslagen: de database moet nog bijgewerkt worden voor lengte.'
      : `Niet opgeslagen: ${err.message}`);
  }
});
$('#add-length').addEventListener('click', () => openLength(null));
$('#length-list').addEventListener('click', ev => {
  const btn = ev.target.closest('[data-id]');
  if (btn) openLength(btn.dataset.id);
});
$('#length-more').addEventListener('click', () => { lengthShowAll = !lengthShowAll; renderLength(); });
$('#length-input').addEventListener('input', previewLength);
$('#length-form').addEventListener('submit', ev => {
  // Don't close the sheet on Opslaan while the length can't be read.
  if (ev.submitter?.value === 'save' && parseLength($('#length-input').value) == null) {
    ev.preventDefault();
    previewLength(true);
  }
});

addEventListener('resize', () => { if (store) { renderTrendChart('weight'); renderTrendChart('length'); renderGrowthChart(); } });

// ---------- growth curve ----------
// Where the weighings and length measurements fall on the Dutch growth charts of the consultatiebureau
// (girls: the GGD-oudercentrum charts; boys: TNO NL 2010), with bands for -1..+1 SD (about 2 in 3 babies),
// -2..+2 SD (95%) and -2.5..+2.5 SD (99%), like the GGD chart. Needs birth date and sex.
const MONTH = 30.4375; // days
let growthMetric = 'weight';
let growthRange = 'near';
let growthPoints = [];
let growthGeom = null;

// 'girl' | 'boy' | null
function sex() {
  if (isShared) return me?.space.sex || null;
  const v = safeGet(SEX_KEY);
  return v === 'girl' || v === 'boy' ? v : null;
}

// Age in (fractional) days at a moment, counted from the birth date (and time, else midnight).
function ageDays(iso) {
  const b = birth();
  if (!b?.date) return null;
  const [y, m, d] = b.date.split('-').map(Number);
  const [hh, mm] = (b.time || '00:00').split(':').map(Number);
  return (new Date(iso) - new Date(y, m - 1, d, hh, mm)) / DAY;
}

function ageShort(days) {
  const d = Math.max(0, Math.floor(days));
  if (d < 14) return plural(d, 'dag', 'dagen');
  if (d < 9 * 7) return `${Math.floor(d / 7)} weken`;
  const months = Math.floor(d / MONTH);
  return plural(months, 'maand', 'maanden');
}

const sdFmt = new Intl.NumberFormat('nl-NL', { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'exceptZero' });
const sdText = z => `${sdFmt.format(Math.round(z * 10) / 10 || 0).replace('-', '−')} SD`;
const pctile = z => {
  const p = growth.percentile(z);
  return p < 1 ? 'onder percentiel 1' : p > 99 ? 'boven percentiel 99' : `percentiel ${Math.round(p)}`;
};

// Per measure: the stored entries, their value in chart units (kg or cm) and how to show them.
const GROWTH = {
  weight: {
    list: () => weights, value: e => e.weight_g / 1000, disp: kg => U.chartWeight(kg * 1000), unit: () => U.chartUnit(),
    text: e => grams(e.weight_g), avg: kg => grams(Math.round(kg * 100) * 10),
    step: span => (U.isLb() ? (span > 12 ? 4 : span > 5 ? 2 : 1) : (span > 6 ? 2 : span > 2.5 ? 1 : 0.5)),
    noun: 'het gewicht', last: 'weging', none: 'Er zijn nog geen wegingen na de geboortedatum.',
    empty: 'Vul een gewicht in, dan zie je hier waar het valt op de groeicurve.', aria: 'gewicht', many: 'wegingen',
  },
  length: {
    list: () => lengths, value: e => e.length_mm / 10, disp: v => v, unit: () => 'cm',
    text: e => cm(e.length_mm), avg: v => cm(Math.round(v * 10)),
    step: span => (span > 20 ? 5 : span > 8 ? 2 : 1),
    noun: 'de lengte', last: 'meting', none: 'Er zijn nog geen lengtemetingen na de geboortedatum.',
    empty: 'Vul een lengte in, dan zie je hier waar die valt op de groeicurve.', aria: 'lengte', many: 'metingen',
  },
};

// Measurements that fall inside the chart's age table, oldest first, with their SD score.
function growthData(metric = growthMetric) {
  const sx = sex();
  if (!sx || !birth()) return [];
  const G = GROWTH[metric];
  return [...G.list()].reverse().map(e => {
    const age = ageDays(e.occurred_at);
    const lms = age == null ? null : growth.lmsAt(metric, sx, age);
    return { e, age, lms, z: lms ? growth.zOf(lms, G.value(e)) : null };
  }).filter(p => p.age != null && p.age >= 0 && p.age <= growth.lastDay(metric, sx));
}

function renderGrowth() {
  const sx = sex();
  const b = birth();
  const ready = !!(sx && b);
  const G = GROWTH[growthMetric];
  const data = growthData();
  const withZ = data.filter(p => p.z != null);
  $('#growth-setup').hidden = ready;
  $('#growth-range').hidden = !ready || !data.length;
  $('#growth-legend').hidden = !ready || !data.length;
  $('#growth-source').textContent = ready
    ? `Lijnen uit de ${growth.SOURCE[sx]}, voor ${sx === 'boy' ? 'jongens' : 'meisjes'}. Alleen ter indicatie: het consultatiebureau kijkt naar gewicht en lengte samen en naar het verloop over langere tijd.`
    : '';
  let summary;
  if (!ready) {
    const missing = [!b && 'de geboortedatum', !sx && 'of het een meisje of jongen is'].filter(Boolean).join(' en ');
    summary = `Vul bij Instellingen ${missing} in. Dan zie je hier waar gewicht en lengte vallen op de groeicurve van het consultatiebureau.`;
  } else if (!data.length) {
    summary = G.list().length ? G.none : G.empty;
  } else {
    const last = data.at(-1);
    if (last.z == null) {
      summary = `De groeicurve begint bij 2 weken. Daarna zie je hier waar ${G.noun} valt.`;
    } else {
      summary = `<b>Rond ${pctile(last.z)}</b> (${sdText(last.z)}) bij de laatste ${G.last}, op ${ageShort(last.age)}. Gemiddeld voor die leeftijd: ${G.avg(last.lms.M)}.`;
      const prev = withZ.at(-2);
      if (prev && prev !== last) {
        const dz = last.z - prev.z;
        summary += Math.abs(dz) < 0.25
          ? ` Sinds ${shortDate.format(new Date(prev.e.occurred_at))} blijft het ongeveer op dezelfde lijn.`
          : ` Sinds ${shortDate.format(new Date(prev.e.occurred_at))} iets ${dz > 0 ? 'omhoog' : 'omlaag'} op de curve (van ${sdText(prev.z)}).`;
      }
    }
  }
  $('#growth-summary').innerHTML = summary;
  for (const btn of $('#growth-range').querySelectorAll('button')) btn.setAttribute('aria-pressed', String(btn.dataset.range === growthRange));
  for (const btn of $('#growth-metric').querySelectorAll('button')) btn.setAttribute('aria-pressed', String(btn.dataset.metric === growthMetric));
  renderGrowthChart();
}

function renderGrowthChart() {
  const wrap = $('#growth-chart');
  const sx = sex();
  const G = GROWTH[growthMetric];
  const data = growthData();
  wrap.hidden = !data.length;
  if (!data.length) { growthPoints = []; growthGeom = null; wrap.innerHTML = ''; wrap.dataset.html = ''; return; }
  const lastAge = data.at(-1).age;
  const maxDay = growth.lastDay(growthMetric, sx);
  const xMax = Math.min(maxDay, growthRange === 'all'
    ? Math.max(15 * MONTH, lastAge + 14)
    : Math.ceil(Math.max(2 * MONTH, lastAge + Math.max(14, lastAge * 0.3)) / (MONTH / 2)) * (MONTH / 2));
  const W = Math.max(240, Math.round(wrap.clientWidth || 320));
  const H = 200;
  const pad = { l: 34, r: 12, t: 24, b: 24 };
  const x = d => pad.l + (d / xMax) * (W - pad.l - pad.r);

  // Band lines, sampled along the age axis: -2.5, -2, -1, 0, +1, +2, +2.5 SD.
  const ZS = [-2.5, -2, -1, 0, 1, 2, 2.5];
  const samples = [];
  const first = growth.firstDay(growthMetric, sx);
  for (let i = 0; i <= 80; i++) {
    const d = first + ((xMax - first) * i) / 80;
    const lms = growth.lmsAt(growthMetric, sx, d);
    if (lms) samples.push({ d, v: ZS.map(z => G.disp(growth.valueAt(lms, z))) });
  }
  const vals = [...samples.flatMap(s => [s.v[0], s.v[6]]), ...data.filter(p => p.age <= xMax).map(p => G.disp(G.value(p.e)))];
  const step = G.step(Math.max(...vals) - Math.min(...vals));
  const lo = Math.max(0, Math.floor(Math.min(...vals) / step) * step);
  const hi = Math.ceil(Math.max(...vals) / step) * step;
  const y = v => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
  const pts = arr => arr.map(([d, v]) => `${x(d).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const band = (a, b) => pts([...samples.map(s => [s.d, s.v[a]]), ...samples.slice().reverse().map(s => [s.d, s.v[b]])]);

  let grid = '';
  for (let v = lo; v <= hi + 1e-9; v += step) {
    grid += `<line class="grid" x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}"/>`;
    grid += `<text class="axis" x="${pad.l - 6}" y="${y(v) + 4}" text-anchor="end">${axisFmt.format(v)}</text>`;
  }
  // Age ticks: weeks while young, months later.
  let ticks = '';
  const monthsShown = xMax / MONTH;
  if (monthsShown < 2.6) {
    for (let w = 0; w * 7 <= xMax; w += 2) {
      ticks += `<text class="axis" x="${x(w * 7)}" y="${H - 6}" text-anchor="${w ? 'middle' : 'start'}">${w ? `${w} wk` : '0'}</text>`;
    }
  } else {
    const every = monthsShown > 8 ? 3 : monthsShown > 4 ? 2 : 1;
    for (let mo = 0; mo * MONTH <= xMax + 1; mo += every) {
      ticks += `<line class="grid faint" x1="${x(mo * MONTH)}" x2="${x(mo * MONTH)}" y1="${pad.t}" y2="${H - pad.b}"/>`;
      ticks += `<text class="axis" x="${x(mo * MONTH)}" y="${H - 6}" text-anchor="${mo ? 'middle' : 'start'}">${mo ? `${mo} mnd` : '0'}</text>`;
    }
  }
  const unit = `<text class="axis unit" x="${pad.l - 6}" y="11" text-anchor="end">${G.unit()}</text>`;
  const bands = `<polygon class="band in3" points="${band(0, 6)}"/><polygon class="band in2" points="${band(1, 5)}"/>`
    + `<polygon class="band in1" points="${band(2, 4)}"/>`
    + `<polyline class="median" points="${pts(samples.map(s => [s.d, s.v[3]]))}"/>`;

  const shown = data.filter(p => p.age <= xMax);
  growthPoints = shown.map(p => ({ ...p, x: x(p.age), y: y(G.disp(G.value(p.e))) }));
  growthGeom = { H, pad };
  const line = growthPoints.length > 1 ? `<polyline class="line" points="${growthPoints.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}"/>` : '';
  const dots = growthPoints.map(p => `<circle class="pt" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4"/>`).join('');
  const html = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Groeicurve ${G.aria} naar leeftijd met ${growthPoints.length} ${G.many}">
    ${bands}${grid}${ticks}${unit}${line}${dots}<g id="growth-pick"></g></svg><p class="weight-tip" id="growth-tip"></p>`;
  if (wrap.dataset.html !== html) {
    wrap.dataset.html = html;
    wrap.innerHTML = html;
    showGrowthPoint(growthPoints.length - 1);
  }
}

function showGrowthPoint(i) {
  const p = growthPoints[i];
  if (!p || !growthGeom) return;
  const { H, pad } = growthGeom;
  $('#growth-pick').innerHTML = `<line class="cross" x1="${p.x}" x2="${p.x}" y1="${pad.t}" y2="${H - pad.b}"/><circle class="pt on" cx="${p.x}" cy="${p.y}" r="5.5"/>`;
  $('#growth-tip').textContent = `${GROWTH[growthMetric].text(p.e)} op ${ageShort(p.age)}`
    + (p.z != null ? ` · ${pctile(p.z)} (${sdText(p.z)})` : '');
}

function pickGrowthPoint(ev) {
  if (!growthPoints.length || (ev.type === 'pointermove' && !ev.buttons && ev.pointerType !== 'mouse')) return;
  const svg = $('#growth-chart svg');
  if (!svg) return;
  const r = svg.getBoundingClientRect();
  const px = ((ev.clientX - r.left) / r.width) * svg.viewBox.baseVal.width;
  let best = 0;
  growthPoints.forEach((p, i) => { if (Math.abs(p.x - px) < Math.abs(growthPoints[best].x - px)) best = i; });
  showGrowthPoint(best);
}

for (const type of ['pointerdown', 'pointermove']) $('#growth-chart').addEventListener(type, pickGrowthPoint);
$('#growth-range').addEventListener('click', ev => {
  const btn = ev.target.closest('[data-range]');
  if (!btn) return;
  growthRange = btn.dataset.range;
  renderGrowth();
});
$('#growth-metric').addEventListener('click', ev => {
  const btn = ev.target.closest('[data-metric]');
  if (!btn) return;
  growthMetric = btn.dataset.metric;
  renderGrowth();
});
$('#growth-setup').addEventListener('click', () => openSettings());

// ---------- daily note ----------
// One free-text note per day (type 'note', kind 'day', at 12:00 of that day) with a few tags.
// Three tags (Ziek, Zorg, Mijlpaal), suggested from the text with simple Dutch keyword rules, all on the phone itself.
// Text is lowercased and stripped of accents (geënt -> geent) before matching.
const NOTE_TAGS = {
  ziek: {
    label: 'Ziek',
    re: /\b(ziek(je|jes|e|er)?|niet (zo )?lekker|niet fit|hangerig|grieperig|slap(jes)?|lusteloos|koorts\w*|verkoud\w*|snot\w*|hoest\w*|overgeven|overgegeven|braken|braakt?e?|diarree|griep\w*|buikgriep|\w*ontsteking\w*|rs-?virus|rsv|verhoging|benauwd\w*|zetpil\w*|paracetamol|antibiotica|eczeem|spruw)\b/g,
  },
  zorg: {
    label: 'Zorg',
    // Check-ups, jabs, tests and visits: consultatiebureau, prik, gehoortest, lactatiekundige, huisarts...
    re: /\b(prik(je|ken|t|ske)?|vaccin\w*|inent\w*|ingeent\w*|geent|rijksvaccinatie\w*|bmr|dktp\w*|gehoor\w*|oorscreening|hielprik\w*|\w*test(je|en)?|getest|screening\w*|onderzoek\w*|onderzocht|\w*echo|bloedprik\w*|bloed ?afgenomen|gemeten|consultatiebureau|cb|jgz|lactatie\w*|huisarts\w*|kinderarts\w*|arts|dokter\w*|verloskundige\w*|kraamzorg|kraamverzorg\w*|ziekenhuis\w*|spoedeisende|seh|osteopa\w*|fysio\w*|afspraak|controle|consult|wijkverpleeg\w*|apotheek)\b/g,
  },
  mijlpaal: {
    label: 'Mijlpaal',
    re: /\b(voor het eerst|eerste (keer|lach\w*|glimlach\w*|woord\w*|tand\w*|stap\w*|hapje\w*|badje)|(ge)?lach\w*|glimlach\w*|woordje|omgerold|omrol\w*|rolde|kruip\w*|kroop|tandje|doorgeslapen|doorslapen|brabbel\w*|kirr?\w*|gekird|zelf (zitten|staan|lopen|gezeten)|stapjes|rechtop gezeten|hoofdje opgetild|grijpt|pakte)\b/g,
  },
};
const noteTagLabel = t => NOTE_TAGS[t]?.label;

// Tags whose keywords occur in the text, skipping negations like "geen koorts" or "niet meer ziek".
export function suggestNoteTags(text) {
  const t = String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const found = [];
  for (const [tag, { re }] of Object.entries(NOTE_TAGS)) {
    for (const m of t.matchAll(re)) {
      // Only look back within the same sentence (or clause), at most one word before the match.
      const before = t.slice(Math.max(0, m.index - 24), m.index).split(/[.!?;,:\n]/).pop();
      if (/\b(geen|niet|zonder)\s+(\S+\s+)?$/.test(before)) continue;
      found.push(tag);
      break;
    }
  }
  return found;
}

let noteShowAll = false;
let noteEditing = null; // { entry, offset, chosen: Set, dismissed: Set }

const noteDayOf = e => Math.round((startOfDayOf(e.occurred_at) - startOfDay()) / DAY);
const notesOn = offset => {
  const from = startOfDay(offset), to = startOfDay(offset + 1);
  return notes.filter(e => { const t = new Date(e.occurred_at); return t >= from && t < to; });
};
const tagPills = tags => (tags || []).filter(noteTagLabel)
  .map(t => `<span class="tag-pill">${escapeHtml(noteTagLabel(t))}</span>`).join('');

function renderNotes() {
  const day = notesOn(dayOffset);
  const note = day[0];
  $('#note-heading').textContent = dayOffset === 0 ? 'Notitie van vandaag'
    : dayOffset === -1 ? 'Notitie van gisteren' : `Notitie van ${dayFmt.format(startOfDay(dayOffset))}`;
  const card = $('#note-card');
  card.classList.toggle('empty', !note);
  const html = note
    ? `${tagPills(note.tags) ? `<span class="tag-row">${tagPills(note.tags)}</span>` : ''}
       ${note.note ? `<span class="note-text">${escapeHtml(note.note)}</span>` : ''}
       <span class="note-foot">${escapeHtml([nameFor(note) ? `door ${nameFor(note)}` : '', day.length > 1 ? `+${day.length - 1} andere notitie` : ''].filter(Boolean).join(' · '))}<span class="note-edit">${icon('pencil')}Aanpassen</span></span>`
    : `<span class="note-empty">${icon('sticky-note')}<span><b>Notitie toevoegen</b>
       <small>Bijvoorbeeld een bezoek aan het consultatiebureau, een prik, of iets wat ze voor het eerst deed.</small></span></span>`;
  if (card.dataset.html !== html) { card.dataset.html = html; card.innerHTML = html; }

  // Earlier notes (other days), newest first: handy to look back on milestones and visits.
  const others = notes.filter(e => noteDayOf(e) !== dayOffset);
  const shown = noteShowAll ? others : others.slice(0, 3);
  $('#note-list').innerHTML = shown.map(e => `<li><button type="button" class="note-row" data-id="${escapeHtml(e.id)}">
      <span class="when">${escapeHtml(shortDate.format(new Date(e.occurred_at)))}</span>
      <span class="what">${tagPills(e.tags) ? `<span class="tag-row">${tagPills(e.tags)}</span>` : ''}${e.note ? `<small>${escapeHtml(e.note)}</small>` : ''}</span>
    </button></li>`).join('');
  $('#note-list-title').textContent = dayOffset === 0 ? 'Eerdere notities' : 'Andere notities';
  $('#note-list').hidden = $('#note-list-title').hidden = !others.length;
  $('#note-more').hidden = others.length <= 3;
  $('#note-more').textContent = noteShowAll ? 'Minder tonen' : `Alle ${others.length} notities tonen`;
}

// The tags that count right now: recognised in the text, minus the ones tapped away, plus the ones tapped on.
function noteTagsNow() {
  if (!noteEditing) return [];
  const auto = suggestNoteTags($('#note-text').value);
  return Object.keys(NOTE_TAGS).filter(t =>
    noteEditing.chosen.has(t) || (auto.includes(t) && !noteEditing.dismissed.has(t)));
}

function renderNoteTags() {
  const auto = suggestNoteTags($('#note-text').value);
  const on = noteTagsNow();
  const html = Object.entries(NOTE_TAGS).map(([t, { label }]) => {
    const pressed = on.includes(t);
    const guessed = pressed && auto.includes(t) && !noteEditing.chosen.has(t);
    return `<button type="button" class="chip${guessed ? ' guessed' : ''}" data-tag="${t}" aria-pressed="${pressed}">${guessed ? icon('sparkles') : ''}${label}</button>`;
  }).join('');
  const el = $('#note-tags');
  if (el.innerHTML !== html) el.innerHTML = html;
  const anyGuessed = on.some(t => auto.includes(t) && !noteEditing.chosen.has(t));
  $('#note-hint').innerHTML = anyGuessed
    ? `${icon('sparkles')}<span>Herkend in je tekst. Klopt een tag niet? Tik erop om hem weg te halen.</span>`
    : '<span>Tags worden vanzelf voorgesteld als je typt. Je kunt ze ook zelf aantikken.</span>';
}

function openNote(offset, id) {
  const entry = id ? notes.find(e => e.id === id) : notesOn(offset)[0];
  if (entry) offset = noteDayOf(entry);
  const saved = entry?.tags || [];
  const auto = suggestNoteTags(entry?.note);
  // Tags that were recognised but removed before stay removed.
  noteEditing = { entry, offset, chosen: new Set(saved), dismissed: new Set(auto.filter(t => !saved.includes(t))) };
  $('#note-title').textContent = offset === 0 ? 'Notitie van vandaag'
    : offset === -1 ? 'Notitie van gisteren' : `Notitie van ${dayFmt.format(startOfDay(offset))}`;
  $('#note-text').value = entry?.note ?? '';
  $('#note-delete').hidden = !entry;
  renderNoteTags();
  showSheet($('#note-dialog'));
}

$('#note-tags').addEventListener('click', ev => {
  const btn = ev.target.closest('[data-tag]');
  if (!btn || !noteEditing) return;
  const t = btn.dataset.tag;
  if (noteTagsNow().includes(t)) {
    noteEditing.chosen.delete(t);
    noteEditing.dismissed.add(t);
  } else {
    noteEditing.chosen.add(t);
    noteEditing.dismissed.delete(t);
  }
  renderNoteTags();
});
$('#note-text').addEventListener('input', () => { if (noteEditing) renderNoteTags(); });

$('#note-dialog').addEventListener('close', async () => {
  const dialog = $('#note-dialog');
  const action = dialog.returnValue;
  const ctx = noteEditing;
  const text = $('#note-text').value.trim() || null;
  const tags = noteTagsNow();
  noteEditing = null;
  dialog.returnValue = '';
  if (!ctx || !action || action === 'cancel') return;
  try {
    if (action === 'delete' || (action === 'save' && !text && !tags.length)) {
      if (ctx.entry) await removeEntry(ctx.entry, 'Notitie verwijderd');
      return;
    }
    if (ctx.entry) {
      await patchEntry(ctx.entry.id, { note: text, tags });
      toast('Notitie opgeslagen');
    } else {
      const at = startOfDay(ctx.offset); at.setHours(12);
      const row = await addEntry({ type: 'note', kind: 'day', note: text, tags, occurred_at: at.toISOString() });
      toast('Notitie opgeslagen', () => undoAdd(row));
    }
  } catch (err) {
    console.error(err);
    toast(/check constraint|violates|schema cache/i.test(err.message)
      ? 'Niet opgeslagen: de database moet nog bijgewerkt worden voor notities (migratie 006).'
      : `Niet opgeslagen: ${err.message}`);
  }
});

$('#note-card').addEventListener('click', () => openNote(dayOffset));
$('#note-list').addEventListener('click', ev => {
  const btn = ev.target.closest('[data-id]');
  if (btn) openNote(null, btn.dataset.id);
});
$('#note-more').addEventListener('click', () => { noteShowAll = !noteShowAll; renderNotes(); });

// ---------- settings sheet ----------
function openSettings(firstRun = false) {
  $('#settings-title').textContent = firstRun ? 'Welkom! Wie houdt het bij?' : 'Instellingen';
  $('#settings-name').value = myName() || '';
  $('#settings-interval').value = intervalHours();
  const b = birth();
  $('#settings-birth-date').value = b?.date || '';
  $('#settings-birth-time').value = b?.time || '';
  $('#settings-birth-date').max = localDate(new Date());
  setSexButtons(sex());
  setUnitButtons(U.units());
  $('#share-block').hidden = !isShared;
  $('#local-note').hidden = isShared;
  if (isShared) {
    $('#invite-row').hidden = true;
    $('#make-invite').hidden = false;
    $('#signed-in-as').textContent = me.user.email || 'you';
    renderMembers();
    loadMembers().then(renderMembers).catch(console.error);
    showOpenInvites();
  }
  showSheet($('#settings-dialog'));
}

const localDate = d =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

async function saveBirth() {
  let date = $('#settings-birth-date').value || null;
  if (date && date > localDate(new Date())) date = null; // ignore a date in the future
  const time = (date && $('#settings-birth-time').value) || null;
  const old = birth();
  if ((old?.date || null) === date && (old?.time || null) === time) return;
  if (!isShared) {
    if (date) safeSet(BIRTH_KEY, JSON.stringify({ date, time }));
    else safeRemove(BIRTH_KEY);
    return;
  }
  try {
    await cloud.setBirth(me.space.id, date, time);
    me.space.birthDate = date;
    me.space.birthTime = time;
  } catch (err) {
    console.error(err);
    toast(`Geboortedatum niet opgeslagen: ${err.message}`);
  }
}

function setSexButtons(value) {
  for (const btn of $('#settings-sex').querySelectorAll('button')) btn.setAttribute('aria-pressed', String(btn.dataset.sex === value));
}
$('#settings-sex').addEventListener('click', ev => {
  const btn = ev.target.closest('[data-sex]');
  if (!btn) return;
  // Tap the chosen one again to clear it.
  setSexButtons(btn.getAttribute('aria-pressed') === 'true' ? null : btn.dataset.sex);
});

// Units: per device, so they live in localStorage only.
function setUnitButtons({ volume, weight }) {
  for (const b of $('#settings-vol').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.vol === volume));
  for (const b of $('#settings-wt').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.wt === weight));
}
$('#settings-vol').addEventListener('click', ev => {
  const b = ev.target.closest('[data-vol]');
  if (b) setUnitButtons({ volume: b.dataset.vol, weight: $('#settings-wt [aria-pressed="true"]')?.dataset.wt });
});
$('#settings-wt').addEventListener('click', ev => {
  const b = ev.target.closest('[data-wt]');
  if (b) setUnitButtons({ volume: $('#settings-vol [aria-pressed="true"]')?.dataset.vol, weight: b.dataset.wt });
});
function saveUnits() {
  const volume = $('#settings-vol [aria-pressed="true"]')?.dataset.vol || 'ml';
  const weight = $('#settings-wt [aria-pressed="true"]')?.dataset.wt || 'kg';
  U.setUnits({ volume, weight });
  applyUnits();
}

async function saveSex() {
  const value = $('#settings-sex [aria-pressed="true"]')?.dataset.sex || null;
  if (value === sex()) return;
  if (!isShared) {
    if (value) safeSet(SEX_KEY, value); else safeRemove(SEX_KEY);
    return;
  }
  try {
    await cloud.setSex(me.space.id, value);
    me.space.sex = value;
  } catch (err) {
    console.error(err);
    toast(`Meisje/jongen niet opgeslagen: ${err.message}`);
  }
}

// Pick up changes another caregiver made to the log itself (like the birth date or the home screen).
async function refreshSpace() {
  if (!isShared || !me) return;
  try {
    const fresh = (await cloud.mySpaces(me.user.id)).find(s => s.id === me.space.id);
    if (fresh) { Object.assign(me.space, fresh); render(); }
  } catch (err) { console.warn(err); }
}

$('#settings-dialog').addEventListener('close', async () => {
  const hours = Number($('#settings-interval').value);
  if (hours >= 1 && hours <= 8) safeSet(INTERVAL_KEY, String(hours));
  const name = $('#settings-name').value.trim();
  saveUnits();
  await saveBirth();
  await saveSex();
  if (!isShared) { safeSet(NAME_KEY, name); render(); return; }
  render();
  if (!name || name === me.space.myName) return;
  try {
    await cloud.renameMe(me.space.id, me.user.id, name);
    me.space.myName = name;
    members.set(me.user.id, { ...members.get(me.user.id), display_name: name });
    render();
  } catch (err) {
    console.error(err);
    toast(`Naam niet opgeslagen: ${err.message}`);
  }
});

// ---------- home screen: which blocks are on Vandaag ----------
function homeChoices() {
  if (isShared) return me?.space.home || {};
  try { return JSON.parse(safeGet(HOME_KEY)) || {}; } catch { return {}; }
}
function shown(key) { return blockShown(homeChoices(), key); }

// The blocks without a state of their own. Feed, crying and temperature decide for themselves,
// because something running (or just measured) shows either way.
function renderHome() {
  for (const el of document.querySelectorAll('#panel-vandaag [data-block]')) el.hidden = !shown(el.dataset.block);
  const grid = $('#panel-vandaag .widget-grid');
  grid.hidden = [...grid.children].every(el => el.hidden);
  const on = HOME_BLOCKS.filter(b => shown(b.key)).length;
  $('#home-empty').hidden = on > 0;
  $('#home-edit').hidden = on === 0; // the empty state has its own button
  $('#samen-home').textContent = `${on} van ${HOME_BLOCKS.length} blokken`;
}

function openHome() {
  $('#home-who').textContent = isShared
    ? `Dit geldt voor iedereen die meelogt voor ${me.space.name || 'deze baby'}.`
    : '';
  $('#home-list').innerHTML = HOME_BLOCKS.map(b => `<label class="home-row">
      <span class="chip-ic ${b.tone}">${icon(b.icon)}</span>
      <span class="t"><b>${b.label}</b>${b.hint ? `<small>${b.hint}</small>` : ''}</span>
      <input type="checkbox" role="switch" data-home="${b.key}"${shown(b.key) ? ' checked' : ''}><span class="sw" aria-hidden="true"></span>
    </label>`).join('');
  showSheet($('#home-dialog'));
}
$('#home-edit').addEventListener('click', openHome);
$('#home-empty-btn').addEventListener('click', openHome);
$('#home-setting').addEventListener('click', openHome);

$('#home-dialog').addEventListener('close', async () => {
  const changed = {};
  for (const box of $('#home-list').querySelectorAll('[data-home]')) {
    if (box.checked !== shown(box.dataset.home)) changed[box.dataset.home] = box.checked;
  }
  if (!Object.keys(changed).length) return;
  try {
    if (isShared) me.space.home = await saving(cloud.setHome(me.space.id, changed));
    else safeSet(HOME_KEY, JSON.stringify({ ...homeChoices(), ...changed }));
    render();
    toast('Homescherm aangepast');
  } catch (err) {
    console.error(err);
    toast(`Homescherm niet opgeslagen: ${err.message}`);
  }
});

// ---------- what's new (js/news.js) ----------
// Where the row or button of a news item takes you.
const NEWS_ACTIONS = {
  sleep: () => { if (activeSleep()) showTab('vandaag'); else openSleep(null); },
  home: openHome,
  diaper: () => {
    const last = entries.find(e => e.type === 'diaper');
    if (last) openEntry(last.id); else showTab('vandaag');
  },
  install: () => $('#install-row').click(),
};
// No point in explaining the home screen to someone who already opens the app from there.
const newsAction = n => (n.go === 'install' && $('#install-row').hidden ? null : NEWS_ACTIONS[n.go]);

function renderNews() {
  const news = unseenNews(me?.user.created_at);
  // Not in the way while timing a feed or a crying spell; it comes back afterwards.
  $('#news-card').hidden = !news.length || Boolean(activeSession() || activeCry());
  const html = news.slice(0, 3).map(n => `<button type="button" class="news-row" data-news="${n.id}">
      <span class="chip-ic ${n.tone}">${icon(n.icon)}</span><span class="t">${n.title}</span>${icon('chevron-right')}
    </button>`).join('');
  const el = $('#news-rows');
  if (el.dataset.html !== html) { el.dataset.html = html; el.innerHTML = html; }
  $('#news-all').textContent = news.length > 3 ? `Alle ${news.length} bekijken` : 'Meer uitleg';
}

function newsDate(iso) {
  const d = new Date(iso);
  const year = d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric';
  return d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year });
}

// Opening the full list counts as having seen it all, so the card goes away.
function openNews() {
  let day = '';
  $('#news-list').innerHTML = NEWS.map(n => {
    const date = newsDate(n.at);
    const head = date === day ? '' : `<h3 class="news-date">${date}</h3>`;
    day = date;
    return `${head}<div class="news-item">
      <span class="chip-ic ${n.tone}">${icon(n.icon)}</span>
      <div class="t"><b>${n.title}</b><p>${n.text}</p>${
        newsAction(n) ? `<button type="button" class="pill-btn" data-news="${n.id}">${n.button}</button>` : ''}</div>
    </div>`;
  }).join('');
  showSheet($('#news-dialog'));
  markNewsSeen();
  renderNews();
}
for (const sel of ['#news-rows', '#news-list']) {
  $(sel).addEventListener('click', ev => {
    const id = ev.target.closest('[data-news]')?.dataset.news;
    if (!id) return;
    $('#news-dialog').close();
    (newsAction(NEWS.find(n => n.id === id)) || openNews)();
  });
}
$('#news-all').addEventListener('click', openNews);
$('#news-row').addEventListener('click', openNews);
$('#news-close').addEventListener('click', () => { markNewsSeen(); renderNews(); });

// ---------- caregivers and invites (shared mode) ----------
async function loadMembers() {
  const rows = await cloud.listMembers(me.space.id);
  membersLoadedAt = Date.now();
  members = new Map(rows.map(r => [r.user_id, r]));
  if (!members.has(me.user.id)) {
    // Removed from this log by its owner: start over (join or create another one).
    cloud.saveSpaceId('');
    location.reload();
  }
}

function renderMembers() {
  $('#members-title').textContent = `Verzorgers van ${me.space.name}`;
  const iAmOwner = me.space.role === 'owner';
  $('#member-list').innerHTML = [...members.values()].map(m => {
    const isMe = m.user_id === me.user.id;
    const canRemove = m.role !== 'owner' && (isMe || iAmOwner);
    return `<li>
      <span class="who">${escapeHtml(m.display_name)}${isMe ? ' (jij)' : ''}</span>
      ${m.role === 'owner' ? '<span class="role">beheerder</span>' : ''}
      ${canRemove ? `<button type="button" class="danger" data-remove="${escapeHtml(m.user_id)}">${isMe ? 'Verlaten' : 'Verwijderen'}</button>` : ''}
    </li>`;
  }).join('');
}

// Removing someone takes two taps (no browser confirm dialogs).
$('#member-list').addEventListener('click', async ev => {
  const btn = ev.target.closest('[data-remove]');
  if (!btn) return;
  if (!btn.dataset.armed) {
    btn.dataset.armed = '1';
    btn.textContent = 'Tik nog eens om te bevestigen';
    return;
  }
  const userId = btn.dataset.remove;
  btn.disabled = true;
  try {
    await cloud.removeMember(me.space.id, userId);
    if (userId === me.user.id) { cloud.saveSpaceId(''); location.reload(); return; }
    await loadMembers();
    renderMembers();
  } catch (err) {
    console.error(err);
    toast(err.message);
    btn.disabled = false;
  }
});

async function showOpenInvites() {
  try {
    const n = await cloud.countOpenInvites(me.space.id);
    $('#open-invites').hidden = n === 0;
    $('#open-invites-text').textContent = n === 1 ? 'Er staat nog 1 uitnodigingslink open.' : `Er staan nog ${n} uitnodigingslinks open.`;
  } catch (err) {
    console.error(err);
  }
}

$('#make-invite').addEventListener('click', async () => {
  const btn = $('#make-invite');
  btn.disabled = true;
  try {
    $('#invite-link').value = await cloud.createInvite(me.space.id);
    $('#invite-row').hidden = false;
    btn.hidden = true;
    $('#copy-invite').textContent = navigator.share ? 'Delen' : 'Kopiëren';
    showOpenInvites();
  } catch (err) {
    console.error(err);
    toast(`Kon geen link maken: ${err.message}`);
  } finally {
    btn.disabled = false;
  }
});

$('#copy-invite').addEventListener('click', async () => {
  const link = $('#invite-link').value;
  try {
    if (navigator.share) await navigator.share({ title: 'Hello You', text: `Doe mee met het logboek van ${me.space.name}`, url: link });
    else { await navigator.clipboard.writeText(link); $('#copy-invite').textContent = 'Gekopieerd'; }
  } catch {
    $('#invite-link').select();
  }
});

$('#revoke-invites').addEventListener('click', async () => {
  try {
    await cloud.revokeOpenInvites(me.space.id);
    $('#invite-row').hidden = true;
    $('#make-invite').hidden = false;
    await showOpenInvites();
    toast('Open uitnodigingslinks ingetrokken');
  } catch (err) {
    console.error(err);
    toast(err.message);
  }
});

$('#sign-out').addEventListener('click', async () => {
  await cloud.signOut().catch(console.error);
  location.reload();
});

// ---------- sign-in / join / create (shared mode) ----------
const EMAIL_KEY = 'babylog.signinEmail';
const GATE_PANELS = ['#gate-signin', '#gate-code', '#gate-join', '#gate-create'];

function showGate(panel) {
  $('#gate').hidden = false;
  document.querySelector('main').hidden = true;
  $('#tabbar').hidden = true;
  GATE_PANELS.forEach(p => { $(p).hidden = p !== panel; });
  gateError('');
  $(panel)?.querySelector('input')?.focus();
}
function hideGate() {
  $('#gate').hidden = true;
  document.querySelector('main').hidden = false;
}
function gateError(text) {
  $('#gate-error').textContent = text || '';
  $('#gate-error').hidden = !text;
}

// Shows a panel and runs handler on submit, with the button disabled while it works.
function onSubmit(panel, handler) {
  const form = $(panel);
  showGate(panel);
  form.onsubmit = async ev => {
    ev.preventDefault();
    const btn = form.querySelector('button.primary');
    btn.disabled = true;
    gateError('');
    try { await handler(); } catch (err) { console.error(err); gateError(err.message); } finally { btn.disabled = false; }
  };
}

async function signInGate() {
  let done;
  const signedIn = new Promise(resolve => { done = resolve; });
  // Magic link opened in another tab of this browser: pick up the session when we're back.
  const unsubscribe = await cloud.onSignIn(done);
  const recheck = async () => { if (!document.hidden) { const u = await cloud.currentUser(); if (u) done(u); } };
  document.addEventListener('visibilitychange', recheck);

  const askEmail = () => onSubmit('#gate-signin', async () => {
    const email = $('#signin-email').value.trim();
    await cloud.sendSignInEmail(email);
    safeSet(EMAIL_KEY, email);
    askCode(email);
  });
  // The code is what works inside an installed app, where the email link opens the browser instead.
  const askCode = email => {
    $('#code-email').textContent = email;
    const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    $('#code-hint').textContent = installed
      ? 'Tik niet op de link in de e-mail (die opent de browser), maar vul hier de code van 6 cijfers in.'
      : 'Tik op de link op deze telefoon, of vul hier de code uit de e-mail in.';
    $('#signin-code').value = '';
    onSubmit('#gate-code', async () => done(await cloud.verifyCode(email, $('#signin-code').value.trim())));
  };
  $('#code-back').onclick = () => { safeRemove(EMAIL_KEY); askEmail(); };

  const sentTo = safeGet(EMAIL_KEY);
  if (sentTo) { $('#signin-email').value = sentTo; askCode(sentTo); } else askEmail();

  const user = await signedIn;
  unsubscribe();
  document.removeEventListener('visibilitychange', recheck);
  safeRemove(EMAIL_KEY);
  return user;
}

// Shows who invited you on every gate screen.
async function describeInvite(token) {
  const info = await cloud.previewInvite(token).catch(() => null);
  const el = $('#gate-invite');
  if (!info) { el.hidden = true; return null; }
  el.textContent = info.usable
    ? `${info.invited_by || 'Iemand'} nodigt je uit voor het logboek van ${info.space_name}.`
    : `Deze uitnodiging voor het logboek van ${info.space_name} is verlopen. Vraag ${info.invited_by || 'de afzender'} om een nieuwe link.`;
  el.hidden = false;
  return info;
}

// Resolves with the joined space id, or null to carry on without joining.
async function joinGate(token, spaces) {
  const info = await describeInvite(token);
  const finish = id => { cloud.clearPendingInvite(); $('#gate-invite').hidden = true; return id; };
  if (!info) { finish(null); gateError('Deze uitnodigingslink klopt niet. Vraag om een nieuwe.'); return null; }
  // Already in it: just open it.
  if (spaces.some(s => s.id === info.space_id)) return finish(info.space_id);
  if (!info.usable) { finish(null); return null; }

  return new Promise(resolve => {
    $('#join-title').textContent = `Meedoen met het logboek van ${info.space_name}`;
    $('#join-name').value = spaces[0]?.myName || safeGet(NAME_KEY) || '';
    $('#join-skip').onclick = () => resolve(finish(null));
    onSubmit('#gate-join', async () => {
      const name = $('#join-name').value.trim();
      const id = await cloud.acceptInvite(token, name);
      safeSet(NAME_KEY, name);
      resolve(finish(id));
    });
  });
}

function createGate() {
  return new Promise(resolve => {
    $('#create-name').value = safeGet(NAME_KEY) || '';
    onSubmit('#gate-create', async () => {
      const name = $('#create-name').value.trim();
      const id = await cloud.createSpace($('#create-baby').value.trim(), name);
      safeSet(NAME_KEY, name);
      resolve(id);
    });
  });
}

// Signs in, then picks (or joins, or creates) the space. Returns its id.
async function startShared() {
  cloud = await import('./cloud.js');
  cloud.takeInviteFromUrl();
  const token = cloud.pendingInvite();
  if (token) describeInvite(token);

  const user = (await cloud.currentUser()) || (await signInGate());
  let spaces = await cloud.mySpaces(user.id);

  let spaceId = token ? await joinGate(token, spaces) : null;
  if (!spaceId) {
    const saved = cloud.savedSpaceId();
    spaceId = (spaces.find(s => s.id === saved) || spaces[0])?.id;
  }
  if (!spaceId) spaceId = await createGate();
  if (!spaces.some(s => s.id === spaceId)) spaces = await cloud.mySpaces(user.id);

  cloud.saveSpaceId(spaceId);
  me = { user, spaces, space: spaces.find(s => s.id === spaceId) };
  cloud.onSignOut(() => location.reload());
  await loadMembers();
  hideGate();
  // Branding: "Hello <naam>" once the baby's name is known, else "Hello You".
  $('#baby-name').textContent = me.space.name ? `Hello ${me.space.name}` : 'Hello You';
  return spaceId;
}

// ---------- wiring ----------
document.querySelectorAll('.big-btn[data-type="diaper"]').forEach(btn => {
  btn.addEventListener('click', () => logDiaper(btn.dataset.kind, btn));
});
$('#start-feed').addEventListener('click', startSession);
$('#add-past-feed').addEventListener('click', () => openSession(null, 'new'));
document.querySelectorAll('.timer').forEach(btn => {
  btn.addEventListener('click', () => toggleSide(btn.dataset.side, btn));
});
$('#session-milk').addEventListener('click', ev => {
  const btn = ev.target.closest('[data-milk]');
  if (btn) setSessionMilk(btn.dataset.milk);
});
$('#session-finish').addEventListener('click', () => {
  const s = activeSession();
  if (s) openSession(s.id, 'finish');
});
$('#session-edit').addEventListener('click', () => {
  const s = activeSession();
  if (s) openSession(s.id, 'edit');
});
$('#session-cancel').addEventListener('click', () => {
  const s = activeSession();
  if (!s) return;
  if (reopenInfo(s)) undoResume(s);
  else removeEntry(s, 'Voeding geannuleerd').catch(fail);
});
$('#resume-feed').addEventListener('click', () => {
  const f = resumable();
  if (f) { flash($('#resume-feed')); resumeSession(f.id); }
});
for (const sel of ['#vit-today', '#vit-day', '#vit-banner']) {
  $(sel).addEventListener('click', ev => {
    const btn = ev.target.closest('[data-kind]');
    if (btn) toggleDaily('vitamin', btn.dataset.kind, Number(btn.dataset.offset), btn);
  });
}
for (const sel of ['#wash-today', '#wash-day']) {
  $(sel).addEventListener('click', ev => {
    const btn = ev.target.closest('[data-kind]');
    if (btn) toggleDaily('bath', btn.dataset.kind, Number(btn.dataset.offset), btn);
  });
}
$('#settings-btn').addEventListener('click', () => openSettings());
document.querySelectorAll('[data-settings], #baby-widget, #samen-invite').forEach(el =>
  el.addEventListener('click', () => openSettings()));
document.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => showTab(t.dataset.tab)));
$('#today-widget').addEventListener('click', () => { dayOffset = 0; renderDay(); showTab('logboek'); });
$('#add-weight-top').addEventListener('click', () => openWeight(null));
$('#add-length-top').addEventListener('click', () => openLength(null));
$('#alc-more').addEventListener('click', ev => logAlcohol(ev.currentTarget.dataset.kind || 'wine', ev.currentTarget));
$('#alc-how').addEventListener('click', ev => {
  const open = $('#alc-info').hidden;
  $('#alc-info').hidden = !open;
  ev.currentTarget.setAttribute('aria-expanded', String(open));
});

// Plus button: one sheet to log anything. Some tiles open a row of choices below the grid.
const QUICK_MORE = ['diaper', 'alc', 'vit', 'wash'];
function quickMore(name) {
  if (name === 'vit') $('#quick-vit').innerHTML = vitaminButtons(0);
  if (name === 'wash') $('#quick-wash').innerHTML = washButtons(0);
  for (const n of QUICK_MORE) $(`#quick-${n}`).hidden = n !== name;
  if (name) $(`#quick-${name}`).scrollIntoView({ block: 'nearest' });
}
$('#quick-btn').addEventListener('click', () => {
  const s = activeSession();
  $('#quick-feed-title').textContent = s ? 'Voeding afronden' : 'Voeding starten';
  $('#quick-feed-sub').textContent = s ? `Bezig sinds ${fmtTime(s.occurred_at)}` : 'Timer per borst, fles erbij';
  quickMore(null);
  const c = activeCry();
  $('#quick-cry-title').textContent = c ? 'Huilbui afgelopen' : 'Huilbui';
  $('#quick-cry-sub').textContent = c ? `Bezig sinds ${fmtTime(c.occurred_at)}` : 'Hevig huilen: start de timer';
  const sl = activeSleep();
  $('#quick-sleep-title').textContent = sl ? 'Is wakker' : 'Slaapje';
  $('#quick-sleep-sub').textContent = sl ? `Slaapt sinds ${fmtTime(sl.occurred_at)}` : 'Van wanneer tot wanneer';
  showSheet($('#quick-dialog'));
});
$('#quick-dialog').addEventListener('click', ev => {
  const btn = ev.target.closest('[data-quick], [data-qdiaper], [data-qalc], .vit-btn');
  if (!btn) return;
  const close = () => $('#quick-dialog').close();
  if (btn.dataset.qdiaper) { close(); showTab('vandaag'); logDiaper(btn.dataset.qdiaper, null); return; }
  if (btn.dataset.qalc) { close(); showTab('vandaag'); logAlcohol(btn.dataset.qalc, null); return; }
  if (btn.matches('.vit-btn')) { close(); toggleDaily(btn.dataset.type || 'vitamin', btn.dataset.kind, 0, btn); return; }
  switch (btn.dataset.quick) {
    case 'feed': {
      close(); showTab('vandaag');
      const s = activeSession();
      if (s) openSession(s.id, 'finish'); else startSession();
      break;
    }
    case 'past': close(); openSession(null, 'new'); break;
    case 'cry': close(); showTab('vandaag'); if (activeCry()) stopCry(); else startCry(0, null); break;
    case 'sleep': close(); if (activeSleep()) { showTab('vandaag'); stopSleep(); } else openSleep(null); break;
    case 'diaper': quickMore('diaper'); break;
    case 'vitamin': quickMore('vit'); break;
    case 'wash': quickMore('wash'); break;
    case 'alcohol': quickMore('alc'); break;
    case 'weight': close(); openWeight(null); break;
    case 'length': close(); openLength(null); break;
    case 'temp': close(); openTemp(null); break;
    case 'note': close(); openNote(0); break;
  }
});
$('#baby-age').addEventListener('click', () => openSettings());
$('#timeline').addEventListener('click', ev => {
  const btn = ev.target.closest('.entry');
  if (btn) openEntry(btn.dataset.id);
});
$('#add-weight').addEventListener('click', () => openWeight(null));
$('#weight-list').addEventListener('click', ev => {
  const btn = ev.target.closest('[data-id]');
  if (btn) openWeight(btn.dataset.id);
});
$('#weight-more').addEventListener('click', () => { weightShowAll = !weightShowAll; renderWeight(); });
$('#weight-input').addEventListener('input', previewWeight);
$('#weight-form').addEventListener('submit', ev => {
  // Don't close the sheet on Opslaan while the weight can't be read.
  if (ev.submitter?.value === 'save' && parseWeight($('#weight-input').value) == null) {
    ev.preventDefault();
    previewWeight(true);
  }
});
for (const type of ['pointerdown', 'pointermove']) {
  $('#weight-chart').addEventListener(type, ev => pickTrendPoint('weight', ev));
  $('#length-chart').addEventListener(type, ev => pickTrendPoint('length', ev));
}
$('#day-prev').addEventListener('click', () => { dayOffset -= 1; renderDay(); });
$('#day-next').addEventListener('click', () => { dayOffset = Math.min(0, dayOffset + 1); renderDay(); });

async function start() {
  let spaceId;
  if (isShared) {
    try {
      spaceId = await startShared();
    } catch (err) {
      console.error(err);
      showGate(null);
      gateError(`Geen verbinding (${err.message}). Controleer je internet en open de app opnieuw.`);
      return;
    }
  } else {
    spaceId = localSpaceId();
    if (safeGet(NAME_KEY) === null) markNewsSeen(); // first visit: everything is new, so nothing is news
    banner('Alleen op dit apparaat opgeslagen. Koppel Supabase om te delen met anderen.');
  }

  try {
    store = await openStore(spaceId, { userId: me?.user.id });
  } catch (err) {
    console.error(err);
    banner(`Geen verbinding met het gedeelde logboek (${err.message}).`, true);
    return;
  }
  store.subscribe(refresh);
  $('#tabbar').hidden = false;
  let tab = null;
  try { tab = sessionStorage.getItem(TAB_KEY); } catch { /* private mode */ }
  showTab(tab);
  await refresh();

  // Keep "x min ago" fresh, and catch up when the phone wakes up or comes online.
  setInterval(render, 30000);
  // Tick the breast timer every second while a session is running.
  setInterval(() => {
    if (document.hidden) return;
    if (activeSession()) { renderActive(); renderStatus(); }
    if (activeCry()) renderCry();
  }, 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { refresh(); refreshSpace(); } });
  addEventListener('online', refresh);

  if (!isShared && safeGet(NAME_KEY) === null) openSettings(true);
}

// iPhone Safari: the tab bar used to be position: fixed, and Safari sometimes left it halfway up the screen
// (after the keyboard closed, after a sheet closed, while scrolling). Now the page itself never scrolls:
// only #scroller does, and the tab bar is a normal block below it (see "App shell" in styles.css).
// If Safari still scrolls the whole page (it does that to show a focused field), put it back once nobody types.
const vv = window.visualViewport;
const scroller = $('#scroller');
function resetPageScroll() {
  if (isField(document.activeElement)) return;
  if (window.scrollY || window.scrollX) window.scrollTo(0, 0);
}
addEventListener('scroll', () => setTimeout(resetPageScroll, 100), { passive: true });
document.addEventListener('focusout', () => setTimeout(resetPageScroll, 80));
document.addEventListener('close', () => setTimeout(resetPageScroll, 80), true); // dialogs closing
addEventListener('pageshow', resetPageScroll);
addEventListener('orientationchange', () => setTimeout(resetPageScroll, 300));

// iPhone Safari: the keyboard does not shrink the page, it only covers it. An open sheet stays anchored to the
// bottom of the screen, so the field you type in (luier-notitie, dagnotitie, gewicht...) ended up behind the
// keyboard. While the keyboard is up, the sheet sits on top of it and is only as tall as the visible part,
// and the focused field is scrolled into view inside the sheet. Fields on the page itself get the same check.
const isField = el => el?.matches?.('input:not([type="hidden"]), textarea, select, [contenteditable]');
let fitFrame = 0;
function keyboardHeight() {
  if (!vv) return 0;
  const kb = Math.round(window.innerHeight - vv.offsetTop - vv.height);
  return kb > 60 ? kb : 0; // ignore small differences from the Safari toolbars
}
function fitToKeyboard() {
  cancelAnimationFrame(fitFrame);
  fitFrame = requestAnimationFrame(() => {
    const dlg = document.querySelector('dialog.sheet[open]');
    const el = document.activeElement;
    const kb = isField(el) ? keyboardHeight() : 0;
    if (dlg) {
      dlg.classList.toggle('kb-open', kb > 0);
      dlg.style.marginBottom = kb ? `${kb}px` : '';
      dlg.style.maxHeight = kb ? `${Math.round(vv.height) - 8}px` : '';
      if (isField(el) && dlg.contains(el)) {
        requestAnimationFrame(() => revealInSheet(dlg, el));
      }
    } else if (isField(el) && vv) {
      revealOnPage(el);
    }
  });
}
function revealInSheet(dlg, el) {
  const box = dlg.getBoundingClientRect();
  const actions = dlg.querySelector('.sheet-actions');
  const bottomEdge = box.bottom - (actions ? actions.offsetHeight : 0) - 12;
  const topEdge = box.top + 12;
  // A label just above the field gives context; keep it in view when there is room.
  const label = el.closest('.field, label');
  const r = el.getBoundingClientRect();
  const top = label && r.bottom - label.getBoundingClientRect().top < bottomEdge - topEdge
    ? label.getBoundingClientRect().top : r.top;
  if (r.bottom > bottomEdge) dlg.scrollTop += Math.min(r.bottom - bottomEdge, top - topEdge);
  else if (top < topEdge) dlg.scrollTop -= topEdge - top;
}
function revealOnPage(el) {
  const r = el.getBoundingClientRect();
  const visTop = vv.offsetTop + 12;
  const visBottom = vv.offsetTop + vv.height - 12;
  if (r.bottom > visBottom) scroller.scrollBy(0, Math.min(r.bottom - visBottom, r.top - visTop));
  else if (r.top < visTop) scroller.scrollBy(0, r.top - visTop);
}
if (vv) {
  vv.addEventListener('resize', fitToKeyboard);
  vv.addEventListener('scroll', fitToKeyboard);
}
document.addEventListener('focusin', e => { if (isField(e.target)) { fitToKeyboard(); setTimeout(fitToKeyboard, 350); } });
document.addEventListener('focusout', () => setTimeout(fitToKeyboard, 50));
document.addEventListener('close', e => {
  if (!e.target.matches?.('dialog.sheet')) return;
  e.target.classList.remove('kb-open');
  e.target.style.marginBottom = e.target.style.maxHeight = '';
}, true);
// Typing in a long note: keep the line you are on in view.
document.addEventListener('input', e => { if (e.target.matches?.('textarea')) fitToKeyboard(); });

start();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  // The home-screen app often stays open for days: look for a new version each time it comes back,
  // and reload once that version is ready. Never while a sheet is open or something is being saved.
  const hadVersion = Boolean(navigator.serviceWorker.controller);
  let updateReady = false;
  const applyUpdate = () => {
    if (updateReady && !pendingSaves && !bottleSave && !document.querySelector('dialog[open]')
      && !document.activeElement?.matches('input, textarea, select')) location.reload();
  };
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadVersion) return; // first visit: this page is already the newest
    updateReady = true;
    applyUpdate();
  });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      applyUpdate();
      reg.update().catch(() => {}); // offline: try again next time
    });
  }).catch(err => console.warn('SW registration failed', err));
}
