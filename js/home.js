// The blocks people can show or hide on Vandaag. The choice belongs to the baby's log, so everyone who
// logs for this baby sees the same blocks. Only explicit choices are stored ({ key: true|false });
// anything else follows `on` here, so a block added later simply shows up with its own default.
// Hidden blocks can still be logged with the plus button.
export const HOME_BLOCKS = [
  { key: 'feed', label: 'Voeding', icon: 'bottle', tone: 'feed', on: true, hint: 'Met het seintje als het tijd is' },
  { key: 'diaper', label: 'Luier', icon: 'droplet', tone: 'diaper', on: true },
  { key: 'sleep', label: 'Slaap', icon: 'moon', tone: 'sleep', on: true, hint: 'Hoe lang wakker of in slaap' },
  { key: 'cry', label: 'Huilbui', icon: 'cry', tone: 'cry', on: true },
  // Off still shows a reading for a day after measuring (see renderTemp).
  { key: 'temp', label: 'Temperatuur', icon: 'thermometer', tone: 'temp', on: false, hint: 'Staat dit uit? Dan zie je een meting nog één dag' },
  { key: 'vitamin', label: 'Vitamines', icon: 'pipette', tone: 'vit', on: true, hint: 'Met de herinnering om 18:00' },
  { key: 'wash', label: 'Wassen', icon: 'bath', tone: 'wash', on: true },
  { key: 'today', label: 'Totaal van vandaag', icon: 'clock', tone: '', on: true },
];

export function blockShown(choices, key) {
  const chosen = choices?.[key];
  return typeof chosen === 'boolean' ? chosen : Boolean(HOME_BLOCKS.find(b => b.key === key)?.on);
}
