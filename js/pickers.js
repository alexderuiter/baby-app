// Touch-friendly inputs for the bottom sheets: a time picker that is about the time
// (with quick steps like −30 / −5 min / Nu) and a millilitre stepper (− / + and +15 / +30 / +60).

const MIN = 60000;
const DAYS_LISTED = 14;
const pad = n => String(n).padStart(2, '0');
const sameDay = (a, b) => a.toDateString() === b.toDateString();
const dayStart = (d, offset = 0) => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() + offset); return x; };
const shortDay = new Intl.DateTimeFormat('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' });
const dateKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function dayName(d) {
  const diff = Math.round((dayStart(new Date()) - dayStart(d)) / 86400000);
  if (diff === 0) return 'Vandaag';
  if (diff === 1) return 'Gisteren';
  if (diff === -1) return 'Morgen';
  const s = shortDay.format(d);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function relative(d) {
  const min = Math.round((Date.now() - d) / MIN);
  if (Math.abs(min) < 1) return 'nu';
  const abs = Math.abs(min);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  const txt = abs < 60 ? `${abs} min` : h < 24 ? (m ? `${h}u ${m}m` : `${h}u`) : `${Math.floor(h / 24)}d ${h % 24}u`;
  return min > 0 ? `${txt} geleden` : `over ${txt}`;
}

// Repeat a button's action while it is held down (first after 400 ms, then faster).
function holdRepeat(btn, action) {
  let timer = null;
  let fired = false;
  const stop = () => { clearTimeout(timer); timer = null; };
  btn.addEventListener('pointerdown', ev => {
    if (ev.button !== 0) return;
    fired = false;
    let delay = 400;
    const tick = () => { fired = true; action(); delay = Math.max(60, delay * 0.75); timer = setTimeout(tick, delay); };
    timer = setTimeout(tick, delay);
  });
  for (const t of ['pointerup', 'pointerleave', 'pointercancel']) btn.addEventListener(t, stop);
  btn.addEventListener('contextmenu', ev => ev.preventDefault());
  // A plain tap is a click; after a hold the click is swallowed so it doesn't add one extra step.
  btn.addEventListener('click', ev => { if (fired) { fired = false; ev.preventDefault(); return; } action(); });
}

/**
 * Time picker. The time is the big, tappable part (native wheel on iOS); the day is a small select
 * underneath. Quick steps move the time relative to what is shown.
 *   const tp = new TimePicker(el, { label: 'Begin', nullable: true, nullText: 'Nog bezig' });
 *   tp.set(iso | null); tp.iso; tp.touched; tp.onChange = () => {...}
 */
export class TimePicker {
  constructor(el, { label, nullable = false, nullText = 'Nog bezig', emptyAction = 'Eindtijd invullen', steps = [-30, -15, -5, 5, 15] } = {}) {
    this.el = el;
    this.nullable = nullable;
    this.date = null;
    this.touched = false;
    this.onChange = null;
    this.max = null;
    el.classList.add('tp');
    el.innerHTML = `
      <div class="tp-head"><span class="tp-label">${label}</span><span class="tp-rel"></span></div>
      <div class="tp-main">
        <input type="time" class="tp-time" aria-label="${label}: tijd" required>
        <select class="tp-day" aria-label="${label}: dag"></select>
        <input type="date" class="tp-date" aria-label="${label}: datum" hidden>
      </div>
      <div class="tp-empty" hidden>
        <span>${nullText}</span>
        <button type="button" class="chip" data-now>${emptyAction}</button>
      </div>
      <div class="tp-steps" role="group" aria-label="${label}: tijd verschuiven">
        ${steps.map(s => `<button type="button" data-step="${s}" aria-label="${Math.abs(s)} minuten ${s < 0 ? 'eerder' : 'later'}">${s < 0 ? '−' : '+'}${Math.abs(s)}</button>`).join('')}
        <button type="button" data-now class="tp-now">Nu</button>
      </div>
      ${nullable ? `<button type="button" class="link-btn subtle tp-clear">Geen eindtijd, nog bezig</button>` : ''}`;
    this.timeEl = el.querySelector('.tp-time');
    this.dayEl = el.querySelector('.tp-day');
    this.dateEl = el.querySelector('.tp-date');

    el.querySelectorAll('[data-step]').forEach(b => holdRepeat(b, () => this.shift(Number(b.dataset.step))));
    el.querySelectorAll('[data-now]').forEach(b => b.addEventListener('click', () => this.change(new Date())));
    el.querySelector('.tp-clear')?.addEventListener('click', () => this.change(null));
    const onTime = () => {
      const [h, m] = this.timeEl.value.split(':').map(Number);
      if (Number.isNaN(h) || Number.isNaN(m)) return; // cleared on iOS: keep the last time
      const d = new Date(this.date || new Date());
      d.setHours(h, m, 0, 0);
      this.change(d, { keepTime: true });
    };
    this.timeEl.addEventListener('input', onTime);
    this.timeEl.addEventListener('change', onTime);
    this.dayEl.addEventListener('change', () => {
      if (this.dayEl.value === 'other') {
        this.dateEl.hidden = false;
        this.dateEl.value = dateKey(this.date || new Date());
        try { this.dateEl.showPicker(); } catch { this.dateEl.focus(); }
        this.dayEl.value = dateKey(this.date || new Date());
        return;
      }
      this.setDay(this.dayEl.value);
    });
    this.dateEl.addEventListener('change', () => { if (this.dateEl.value) this.setDay(this.dateEl.value); });
  }

  setDay(key) {
    const [y, mo, d] = key.split('-').map(Number);
    const base = this.date || new Date();
    this.change(new Date(y, mo - 1, d, base.getHours(), base.getMinutes()));
  }

  shift(minutes) {
    const base = this.date || new Date();
    // Round to whole minutes first, so steps land on tidy times.
    const d = new Date(Math.round(base / MIN) * MIN + minutes * MIN);
    this.change(d);
  }

  change(date, { keepTime = false } = {}) {
    if (date && this.max && date > this.max) date = new Date(this.max);
    if (date) date.setSeconds(0, 0);
    this.date = date;
    this.touched = true;
    this.render(keepTime);
    this.onChange?.();
  }

  set(iso) {
    this.date = iso ? new Date(iso) : null;
    this.touched = false;
    this.dateEl.hidden = true;
    this.render();
  }

  // The original timestamp (to the second) when untouched, else the picked minute.
  read(original) {
    if (!this.touched && original) return original;
    return this.date ? this.date.toISOString() : null;
  }

  get iso() { return this.date ? this.date.toISOString() : null; }

  render(keepTime = false) {
    const d = this.date;
    const empty = !d;
    this.el.querySelector('.tp-main').hidden = empty;
    this.el.querySelector('.tp-empty').hidden = !empty;
    this.el.querySelector('.tp-steps').hidden = empty;
    const clear = this.el.querySelector('.tp-clear');
    if (clear) clear.hidden = empty || !this.nullable;
    this.el.querySelector('.tp-rel').textContent = d ? relative(d) : '';
    if (empty) return;
    const t = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    if (!keepTime && this.timeEl.value !== t) this.timeEl.value = t;
    // Today and the last two weeks, the picked day if it's older, and a way to pick any date.
    const today = dayStart(new Date());
    const days = [];
    if (dayStart(d) > today) days.push(dayStart(d));
    for (let i = 0; i < DAYS_LISTED; i++) days.push(dayStart(today, -i));
    if (!days.some(x => sameDay(x, d))) days.push(dayStart(d));
    const html = days.map(x => `<option value="${dateKey(x)}">${dayName(x)}</option>`).join('')
      + '<option value="other">Andere datum…</option>';
    if (this.dayEl.dataset.html !== html) { this.dayEl.innerHTML = html; this.dayEl.dataset.html = html; }
    this.dayEl.value = dateKey(d);
  }
}

/**
 * Millilitre stepper: − value + with hold-to-repeat, the value itself can be typed,
 * and quick-add chips for topping up a bottle.
 *   const ml = new AmountStepper(el, { step: 5, adds: [15, 30, 60] }); ml.set(60); ml.value; ml.onChange
 */
export class AmountStepper {
  constructor(el, { step = 5, adds = [15, 30, 60], max = 999, label = 'Fles' } = {}) {
    this.el = el;
    this.step = step;
    this.max = max;
    this.value = 0;
    this.onChange = null;
    el.classList.add('ml');
    el.innerHTML = `
      <div class="ml-row">
        <button type="button" class="ml-btn" data-d="-1" aria-label="${step} ml minder">−</button>
        <label class="ml-val">
          <input type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" enterkeyhint="done" aria-label="${label} in ml" placeholder="0">
          <span>ml</span>
        </label>
        <button type="button" class="ml-btn" data-d="1" aria-label="${step} ml meer">+</button>
      </div>
      <div class="ml-adds">
        ${adds.map(a => `<button type="button" class="chip" data-add="${a}">+${a}</button>`).join('')}
        <button type="button" class="chip ml-clear" data-clear>Geen</button>
      </div>`;
    this.input = el.querySelector('input');
    el.querySelectorAll('.ml-btn').forEach(b => holdRepeat(b, () => {
      const dir = Number(b.dataset.d);
      // Snap to the step first (62 -> 65 or 60), then step.
      const v = this.value % this.step ? (dir > 0 ? Math.ceil(this.value / this.step) : Math.floor(this.value / this.step)) * this.step
        : this.value + dir * this.step;
      this.change(v);
    }));
    el.querySelectorAll('[data-add]').forEach(b => b.addEventListener('click', () => this.change(this.value + Number(b.dataset.add))));
    el.querySelector('[data-clear]').addEventListener('click', () => this.change(0));
    this.input.addEventListener('input', () => {
      const digits = this.input.value.replace(/\D/g, '').slice(0, 3);
      if (digits !== this.input.value) this.input.value = digits;
      this.change(Number(digits) || 0, { typing: true });
    });
    this.input.addEventListener('focus', () => this.input.select());
    this.input.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); this.input.blur(); } });
  }

  change(v, { typing = false } = {}) {
    v = Math.max(0, Math.min(this.max, Math.round(v)));
    this.value = v;
    this.render(typing);
    this.onChange?.(v);
  }

  set(v) { this.value = Math.max(0, Math.round(Number(v) || 0)); this.render(); }

  render(typing = false) {
    if (!typing) this.input.value = this.value ? String(this.value) : '';
    this.el.classList.toggle('has-value', this.value > 0);
    this.el.querySelector('[data-d="-1"]').disabled = this.value <= 0;
    this.el.querySelector('[data-clear]').hidden = this.value <= 0;
  }
}
