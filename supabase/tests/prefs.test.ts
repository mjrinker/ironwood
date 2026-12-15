// Run: npm run test:db
// Settings that follow the account (src/lib/prefs.ts): what's read back from the profile.
import { missingPrefs, pickPrefs, readPrefs, SYNCED_PREFS } from '../../src/lib/prefs.ts';

const ok = (c: unknown, m: string) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) process.exitCode = 1; };

const good = {
  weightUnit: 'lbs', distanceUnit: 'mi', lengthUnit: 'in', volumeUnit: 'floz', theme: 'dark', accent: '#3a7bd5', bgLight: 'sage', bgDark: 'navy',
  defaultRest: 120, warmupRest: 0, askEffort: false, weekStartsMonday: false, showRpe: true, askIntake: false,
  increments: { lbs: { dumbbell: 2.5, plate: 2.5 }, kg: { barbell: 1 } },
  healthEnabled: true, healthAutoRun: false, healthWorkoutShortcut: 'Log Lift', healthMeasureShortcut: 'Log Body', bodyweightKg: 82.5,
};
const r = readPrefs(good);
ok(SYNCED_PREFS.every((k) => k in r), 'every synced setting is read back');
ok(r.weightUnit === 'lbs' && r.distanceUnit === 'mi' && r.lengthUnit === 'in', 'units');
ok(r.increments?.lbs?.dumbbell === 2.5 && r.increments?.kg?.barbell === 1, 'weight steps');
ok(JSON.stringify(readPrefs(pickPrefs(r as never))) === JSON.stringify(r), 'what is saved reads back the same');
ok(!('gymId' in pickPrefs({ ...r, gymId: 'x', timerSound: false } as never)), "the gym and timer sound aren't synced");

const bad = readPrefs({
  weightUnit: 'stone', distanceUnit: 'KM', lengthUnit: 3, theme: 'neon', accent: 'red', bgLight: '<x>', defaultRest: -5, warmupRest: 99999,
  askEffort: 'yes', increments: { lbs: { dumbbell: -1, rocket: 5 }, kg: 'x' }, healthWorkoutShortcut: '  ', bodyweightKg: 5000,
});
ok(Object.keys(bad).join() === 'increments' && JSON.stringify(bad.increments) === '{"lbs":{}}', 'anything wrong is ignored (left as it is on the device)');
ok(Object.keys(readPrefs(null)).length === 0 && Object.keys(readPrefs([1])).length === 0, 'no prefs: nothing');
ok(readPrefs({ bodyweightKg: null }).bodyweightKg === null && readPrefs({ accent: '' }).accent === '', 'clearing body weight or the accent syncs too');
const missing = missingPrefs({ healthEnabled: true, healthWorkoutShortcut: 'x' });
ok(missing.includes('weightUnit') && missing.includes('increments') && !missing.includes('healthEnabled'), 'an older copy (Health only) is missing the units');
ok(missingPrefs(good).length === 0, 'a full copy is missing nothing');

// ── first-run units by location (src/lib/region.ts) ──
import { inUS, unitDefaults } from '../../src/lib/region.ts';
ok(unitDefaults('America/Denver', ['en-US']).weightUnit === 'lbs' && unitDefaults('America/Denver', []).volumeUnit === 'floz' && unitDefaults('Europe/Paris', []).volumeUnit === 'ml' && unitDefaults('America/New_York', []).distanceUnit === 'mi' && unitDefaults('Pacific/Honolulu', ['en']).lengthUnit === 'in', 'U.S. time zones: imperial');
ok(inUS('America/Indiana/Indianapolis', []) && inUS('America/Kentucky/Louisville', []) && inUS('America/Anchorage', []) && inUS('US/Eastern', []), 'including the sub-zones and old names');
ok(unitDefaults('America/Toronto', ['en-US']).weightUnit === 'kg' && !inUS('Europe/London', ['en-US']) && !inUS('America/Mexico_City', ['es-MX']), 'an American-English phone elsewhere: metric');
ok(inUS('UTC', ['en-US', 'en']) && !inUS('UTC', ['en-GB']) && !inUS(undefined, ['en']), 'no useful time zone: the language region decides');
