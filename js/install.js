// Helps people put the web app on their home screen: a card for first-time visitors (sign-in screen and
// Vandaag tab), a row in the Samen tab, and a sheet with the steps per phone.
// Android browsers can offer a real install button (beforeinstallprompt). iPhones have no such thing for
// websites, so there we can only show the steps.
import { safeGet, safeSet } from './space.js';

const DISMISS_KEY = 'babylog.installDismissed';
const INVITE_KEY = 'babylog.pendingInvite'; // set by cloud.js
const $ = sel => document.querySelector(sel);
const icon = (name, cls = '') => `<svg class="i ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;

const ua = navigator.userAgent;
const isIPad = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1); // iPads pretend to be a Mac
const device = isIPad || /iPhone|iPod/.test(ua) ? 'ios' : /Android/.test(ua) ? 'android' : 'other';
const isIosSafari = device === 'ios' && !/CriOS|FxiOS|EdgiOS|OPiOS|OPT\//.test(ua);
// Pages opened inside Instagram, Facebook etc. can't be put on the home screen.
const inOtherApp = device !== 'other' && /FBAN|FBAV|Instagram|; wv\)/.test(ua);
// Safari 26 moved Share behind a "..." button, Safari 27 behind a three-lines button on the other side. The iOS version in the user agent is frozen, Version/ is not.
const safariVersion = Number(ua.match(/Version\/(\d+)/)?.[1]) || 0;

const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

let installPrompt = null; // the browser's own install question, when it offers one
let justInstalled = false;

// ---------- the steps ----------
// Each step is { text, small, shot }. A shot is a small drawing of that bit of the phone screen, with a ring
// around the thing to tap. Drawn in HTML instead of real screenshots: sharp, follows dark mode, and quick to
// change when a new iOS or Android version moves a button.
const SITE = location.hostname;
const mark = (html, on = true) => `<span class="${on ? 'shot-tap' : ''}">${html}</span>`;
const lines = '<i class="shot-lines"></i>';
const shot = (edge, html) => `<div class="shot ${edge}" aria-hidden="true">${html}</div>`;
const menu = (items, tap) => `<div class="shot-menu">${items
  .map(([name, label]) => `<div class="shot-item ${label === tap ? 'shot-tap' : ''}">${icon(name)}<span>${label}</span></div>`).join('')}</div>`;
const homeScreen = () => shot('top', `<div class="shot-home"><i></i><i></i><i></i>
  <span class="shot-app"><img src="icons/apple-touch-icon.png" alt="" class="shot-tap"><small>Hello You</small></span><i></i><i></i><i></i><i></i></div>`);
const address = (before = '', after = '') => `<span class="shot-address">${before}<span>${SITE}</span>${after}</span>`;

// Safari's bar with a Share button in the row under the address (the "Onder" and "Boven" layouts, and before iOS 26).
const shareBar = () => shot('bottom', `<div class="shot-row spread">${icon('chevron-left')}${icon('chevron-right')}${mark(icon('share'))}${icon('bookmark')}${icon('tabs')}</div>`);

function iosSteps() {
  const chrome = /CriOS/.test(ua);
  const other = device === 'ios' && !isIosSafari;
  const old = isIosSafari && safariVersion > 0 && safariVersion < 26;
  const more = !old && !other && !isIPad; // Safari 26 and later: Share sits in a menu, unless the bar shows it
  const steps = [];
  if (device !== 'ios') steps.push({ text: 'Open Hello You op de iPhone in <b>Safari</b>.' });

  if (more) {
    const v26 = safariVersion === 26 && isIosSafari;
    steps.push({
      text: v26 ? `Tik rechts van de adresbalk op ${icon('more')}.` : `Tik links in de adresbalk op ${icon('menu')}.`,
      small: `Staat ${icon('share')} al onderin je scherm? Tik daarop en sla de volgende stap over. Zie je geen knoppen? Tik eerst op het adres.${device === 'ios' ? '' : ` Op iOS 26 is het ${icon('more')}, rechts van de adresbalk.`}`,
      shot: shot('bottom', `${lines}<div class="shot-row">${v26
        ? `<span class="shot-round">${icon('chevron-left')}</span>${address()}${mark(`<span class="shot-round">${icon('more')}</span>`)}`
        : `${address(mark(icon('menu')))}<span class="shot-round">${icon('tabs')}</span>`}</div>`),
    }, {
      text: `Tik op <b>Deel</b> ${icon('share')}.`,
      shot: shot('', menu([['share', 'Deel'], ['bookmark', 'Voeg toe aan bladwijzers']], 'Deel')),
    });
  } else if (old) {
    steps.push({ text: `Tik op de deelknop ${icon('share')} in de balk van Safari.`, shot: shareBar() });
  } else if (other) {
    steps.push({
      text: chrome ? `Tik rechts in de adresbalk op ${icon('share')}.` : `Tik op de deelknop ${icon('share')}.`,
      small: chrome ? '' : 'Die zit in of naast de adresbalk, of in het menu.',
      shot: chrome ? shot('top', `<div class="shot-row">${address('', mark(icon('share')))}</div>${lines}`) : '',
    });
  } else {
    steps.push({
      text: `Tik bovenin op de deelknop ${icon('share')}.`,
      small: `Zie je die niet? Tik op ${icon('menu')} of ${icon('more')} en dan op Deel.`,
      shot: shot('top', `<div class="shot-row">${address()}${mark(`<span class="shot-round">${icon('share')}</span>`)}</div>${lines}`),
    });
  }

  if (!old) {
    const round = (name, label, tap = false) => `<span class="shot-action">${mark(`<span class="shot-round">${icon(name)}</span>`, tap)}<small>${label}</small></span>`;
    steps.push({
      text: `Tik op <b>Toon meer</b> ${icon('chevron-down')}.`,
      small: 'Zie je Zet op beginscherm al staan? Sla deze stap dan over.',
      shot: shot('', `<div class="shot-row spread">${round('copy', 'Kopieer')}${round('bookmark', 'Bladwijzer')}${round('chevron-down', 'Toon meer', true)}</div>`),
    });
  }
  steps.push({
    text: `${old ? 'Scrol omlaag en tik' : 'Tik'} op <b>Zet op beginscherm</b> ${icon('square-plus')}.`,
    small: 'Staat het er niet bij? Tik helemaal onderaan op Wijzig taken en voeg het toe.',
    shot: shot('', menu([['search', 'Zoek op pagina'], ['square-plus', 'Zet op beginscherm']], 'Zet op beginscherm')),
  }, {
    text: old || other ? 'Tik op <b>Voeg toe</b>.' : 'Laat <b>Open als webapp</b> aan staan en tik op <b>Voeg toe</b>.',
    shot: shot('top', `<div class="shot-row between"><span></span><b>Zet op beginscherm</b>${mark('<b class="shot-pill">Voeg toe</b>')}</div>
      <div class="shot-card"><img src="icons/apple-touch-icon.png" alt=""><span>Hello You</span></div>
      ${old || other ? '' : '<div class="shot-card"><span>Open als webapp</span><i class="shot-switch"></i></div>'}`),
  }, {
    text: 'Open Hello You voortaan vanaf je beginscherm.',
    small: 'Log daar één keer in met je e-mailadres, ook als je dat in de browser al had gedaan.',
    shot: homeScreen(),
  });
  return steps;
}

function androidSteps() {
  const samsung = /SamsungBrowser/.test(ua);
  const dots = icon('more', 'upright');
  const steps = [];
  if (device !== 'android') steps.push({ text: 'Open Hello You op de Android-telefoon in <b>Chrome</b>.' });
  if (samsung) {
    steps.push({
      text: `Tik rechtsonder op het menu ${icon('menu')}.`,
      small: `Bij sommige versies zijn het drie puntjes ${dots}.`,
      shot: shot('bottom', `${lines}<div class="shot-row spread">${icon('chevron-left')}${icon('chevron-right')}${icon('home')}${icon('tabs')}${mark(icon('menu'))}</div>`),
    }, {
      text: 'Tik op <b>Pagina toevoegen aan</b> en dan op <b>Startscherm</b>.',
      shot: shot('', menu([['plus', 'Pagina toevoegen aan'], ['home', 'Startscherm']], 'Startscherm')),
    }, { text: 'Tik op <b>Toevoegen</b>.' });
  } else {
    const install = 'Installeren en snelkoppeling maken';
    steps.push({
      text: `Tik rechtsboven op de drie puntjes ${dots}.`,
      shot: shot('top', `<div class="shot-row">${address()}${icon('tabs')}${mark(dots)}</div>${lines}`),
    }, {
      text: `Tik op <b>${install}</b>.`,
      small: 'Op sommige telefoons heet het App installeren of Toevoegen aan startscherm.',
      shot: shot('', menu([['search', 'Zoeken op pagina'], ['phone-plus', install]], install)),
    }, {
      text: 'Tik op <b>Installeren</b>.',
      shot: shot('', `<div class="shot-card"><img src="icons/icon-192.png" alt=""><span>Hello You</span>${mark('<b class="shot-pill">Installeren</b>')}</div>`),
    });
  }
  steps.push({
    text: 'Open Hello You voortaan vanaf je startscherm.',
    small: 'Staat het er niet? Zoek het dan op tussen al je apps en sleep het naar je startscherm.',
    shot: homeScreen(),
  });
  return steps;
}

function renderSheet(phone) {
  for (const b of $('#install-phone').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.phone === phone));
  $('#install-steps').innerHTML = (phone === 'android' ? androidSteps() : iosSteps())
    .map(({ text, small, shot: picture }) =>
      `<li><div><span>${text}</span>${small ? `<small>${small}</small>` : ''}${picture || ''}</div></li>`).join('');
  $('#install-other-app').hidden = !inOtherApp;
  $('#install-now').hidden = !(installPrompt && phone === (device === 'ios' ? 'ios' : 'android'));
}

function openSheet() {
  const dialog = $('#install-dialog');
  renderSheet(device === 'android' ? 'android' : 'ios');
  dialog.showModal();
  dialog.scrollTop = 0;
}

// Asks the browser to install right away. Only possible while it offers that, and once per offer.
async function installNow() {
  const prompt = installPrompt;
  if (!prompt) { openSheet(); return; }
  installPrompt = null;
  try {
    await prompt.prompt();
    const { outcome } = await prompt.userChoice;
    if (outcome === 'accepted') { justInstalled = true; $('#install-dialog').close(); }
  } catch (err) {
    console.warn(err);
    if (!$('#install-dialog').open) openSheet();
  }
  update();
}

function update() {
  const done = installed() || justInstalled;
  const show = !done && device !== 'other' && !safeGet(DISMISS_KEY);
  // Someone with an invite should join first: on an iPhone the home-screen app doesn't know about the invite
  // that was opened in Safari. They get the card on the Vandaag tab, after joining.
  const invited = new URL(location.href).searchParams.has('invite') || safeGet(INVITE_KEY);
  $('#install-gate').hidden = !show || Boolean(invited);
  $('#install-card').hidden = !show;
  $('#install-row').hidden = done;
  const place = device === 'android' ? 'startscherm' : 'beginscherm';
  for (const el of document.querySelectorAll('[data-install-place]')) el.textContent = place;
  for (const el of document.querySelectorAll('[data-install-open] span')) {
    el.textContent = installPrompt ? 'Installeren' : 'Laat zien hoe';
  }
  if ($('#install-dialog').open) renderSheet($('#install-phone [aria-pressed="true"]').dataset.phone);
}

addEventListener('beforeinstallprompt', ev => {
  ev.preventDefault(); // we show our own button instead of the browser's bar
  installPrompt = ev;
  update();
});
addEventListener('appinstalled', () => { justInstalled = true; installPrompt = null; update(); });

document.querySelectorAll('[data-install-open]').forEach(b => b.addEventListener('click', installNow));
document.querySelectorAll('[data-install-dismiss]').forEach(b => b.addEventListener('click', () => {
  safeSet(DISMISS_KEY, '1');
  update();
}));
$('#install-row').addEventListener('click', openSheet);
$('#install-now').addEventListener('click', installNow);
$('#install-phone').addEventListener('click', ev => {
  const b = ev.target.closest('[data-phone]');
  if (b) renderSheet(b.dataset.phone);
});
update();
