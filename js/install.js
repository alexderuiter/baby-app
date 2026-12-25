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
// Safari 26 moved Share behind a "..." button. The iOS version in the user agent is frozen, Version/ is not.
const safariVersion = Number(ua.match(/Version\/(\d+)/)?.[1]) || 0;

const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

let installPrompt = null; // the browser's own install question, when it offers one
let justInstalled = false;

function iosSteps() {
  const other = device === 'ios' && !isIosSafari;
  const old = isIosSafari && safariVersion > 0 && safariVersion < 26;
  let share;
  if (other) share = `Tik op de deelknop ${icon('share')}. Die zit in of naast de adresbalk, of in het menu.`;
  else if (device === 'ios' && isIPad) share = `Tik bovenin op de deelknop ${icon('share')}.`;
  else if (old) share = `Tik op de deelknop ${icon('share')} in de balk van Safari.`;
  else share = `Tik naast de adresbalk op ${icon('more')} en dan op <b>Deel</b> ${icon('share')}.<small>Zie je ${icon('share')} meteen staan? Tik daar dan op.</small>`;
  return [
    ...(device === 'ios' ? [] : ['Open Hello You op de iPhone in <b>Safari</b>.']),
    share,
    'Scrol omlaag en tik op <b>Zet op beginscherm</b>.<small>Staat het er niet bij? Tik helemaal onderaan op Wijzig taken en voeg het toe.</small>',
    old || other ? 'Tik op <b>Voeg toe</b>.' : 'Laat <b>Open als webapp</b> aan staan en tik op <b>Voeg toe</b>.',
    'Open Hello You voortaan vanaf je beginscherm.<small>Log daar één keer in met je e-mailadres, ook als je dat in de browser al had gedaan.</small>',
  ];
}

function androidSteps() {
  return [
    ...(device === 'android' ? [] : ['Open Hello You op de Android-telefoon in <b>Chrome</b>.']),
    `Tik naast de adresbalk op het menu ${icon('more', 'upright')}.`,
    'Tik op <b>Toevoegen aan startscherm</b> of <b>Installeren en snelkoppeling maken</b>.<small>In andere browsers heet het soms net iets anders.</small>',
    'Tik op <b>Installeren</b>.',
    'Open Hello You voortaan vanaf je startscherm.',
  ];
}

function renderSheet(phone) {
  for (const b of $('#install-phone').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.phone === phone));
  $('#install-steps').innerHTML = (phone === 'android' ? androidSteps() : iosSteps())
    .map(step => `<li><span>${step}</span></li>`).join('');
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
