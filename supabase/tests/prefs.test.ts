// Run: npm run test:db
// Settings that follow the account (src/lib/prefs.ts): what's read back from the profile.
import { missingPrefs, pickPrefs, readPrefs, SYNCED_PREFS } from '../../src/lib/prefs.ts';

const ok = (c: unknown, m: string) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) process.exitCode = 1; };

const good = {
  waterBottles: [{ ml: 532.3, name: 'Yeti' }, { ml: 236.6 }],
  weightUnit: 'lbs', bodyWeightUnit: 'st', distanceUnit: 'mi', lengthUnit: 'in', volumeUnit: 'floz', theme: 'dark', accent: '#3a7bd5', accent2: '#d9467a', bgLight: 'sage', bgDark: 'navy',
  defaultRest: 120, warmupRest: 0, askEffort: false, weekStartsMonday: false, showRpe: true, nextSetOnly: true, askIntake: false,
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
import { GLOBAL, inUS, OVERRIDES, unitCountry, unitDefaults } from '../../src/lib/region.ts';
ok(unitDefaults('America/Denver', ['en-US']).weightUnit === 'lbs' && unitDefaults('America/Denver', []).volumeUnit === 'floz' && unitDefaults('Europe/Paris', []).volumeUnit === 'ml' && unitDefaults('America/New_York', []).distanceUnit === 'mi' && unitDefaults('Pacific/Honolulu', ['en']).lengthUnit === 'in', 'U.S. time zones: imperial');
ok(inUS('America/Indiana/Indianapolis', []) && inUS('America/Kentucky/Louisville', []) && inUS('America/Anchorage', []) && inUS('US/Eastern', []), 'including the sub-zones and old names');
ok(unitDefaults('America/Mexico_City', ['en-US']).weightUnit === 'kg' && !inUS('Europe/London', ['en-US']) && !inUS('America/Mexico_City', ['es-MX']), 'an American-English phone elsewhere: metric');
ok(inUS('UTC', ['en-US', 'en']) && !inUS('UTC', ['en-GB']) && !inUS(undefined, ['en']), 'no useful time zone: the language region decides');

const eqU = (a: object, b: object) => JSON.stringify(a) === JSON.stringify(b);
ok(eqU(unitDefaults('Europe/London', ['en-GB']), { weightUnit: 'kg', bodyWeightUnit: 'st', distanceUnit: 'mi', lengthUnit: 'in', volumeUnit: 'ml' }), 'UK: kg at the gym, stone for body weight, miles, inches, mL');
ok(unitDefaults('Europe/Dublin', []).bodyWeightUnit === 'st' && unitDefaults('Europe/Dublin', []).distanceUnit === 'km', 'Ireland: stone, but km');
ok(eqU(unitDefaults('America/Toronto', []), { weightUnit: 'lbs', bodyWeightUnit: 'lbs', distanceUnit: 'km', lengthUnit: 'in', volumeUnit: 'ml' }) && unitCountry('America/Vancouver', []) === 'CA' && unitCountry('America/St_Johns', []) === 'CA', 'Canada: pounds and inches, km and mL');
ok(unitDefaults('Pacific/Guam', []).volumeUnit === 'floz' && unitDefaults('America/Puerto_Rico', []).weightUnit === 'lbs' && unitDefaults('Africa/Monrovia', []).distanceUnit === 'mi', 'U.S. territories and Liberia: U.S. customary');
ok(eqU(unitDefaults('Europe/Paris', ['fr-FR']), GLOBAL) && eqU(unitDefaults('Asia/Tokyo', []), GLOBAL) && eqU(unitDefaults('Australia/Sydney', ['en-AU']), GLOBAL), 'everywhere else: the global default (kg, km, cm, mL)');
ok(unitDefaults('UTC', ['en-GB']).bodyWeightUnit === 'st' && unitDefaults('Etc/UTC', ['fr-CA']).weightUnit === 'lbs' && eqU(unitDefaults(undefined, ['de-DE']), GLOBAL) && eqU(unitDefaults('UTC', ['en']), GLOBAL), 'no useful time zone: the language region, else global');
// Every zone the runtime knows maps to an override country or the global default, and every override country is reachable.
const zones = (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf('timeZone');
const reached = new Set(zones.map((z) => unitCountry(z, [])).filter(Boolean));
const unreached = Object.keys(OVERRIDES).filter((c) => !reached.has(c));
ok(zones.length > 300 && unreached.length <= 3, `${zones.length} zones; override countries without a zone the runtime lists: ${unreached.join(', ') || 'none'}`);
ok(Object.values(OVERRIDES).every((o) => Object.keys(o).length > 0 && Object.entries(o).every(([k, v]) => (GLOBAL as unknown as Record<string, string>)[k] !== v)), 'overrides only list what differs from the global default');
ok(readPrefs({ bodyWeightUnit: 'st' }).bodyWeightUnit === 'st' && readPrefs({ bodyWeightUnit: 'stone' }).bodyWeightUnit === undefined, 'body weight unit syncs (kg, lbs or st)');

// Water bottles
{
  const { DEFAULT_BOTTLES, bottlesFor, readBottles, ML_PER_FLOZ } = await import('../../src/lib/intake.ts');
  ok(JSON.stringify(readPrefs(good).waterBottles) === JSON.stringify([{ ml: 532.3, name: 'Yeti' }, { ml: 236.6 }]), 'water bottles sync');
  ok(readPrefs({ waterBottles: null }).waterBottles === null, 'null (the defaults) syncs');
  ok(readPrefs({ waterBottles: [{ ml: -5 }] }).waterBottles === undefined && readPrefs({ waterBottles: [{ ml: 9999 }] }).waterBottles === undefined && readPrefs({ waterBottles: 'x' }).waterBottles === undefined, 'bad bottles ignored');
  ok(readBottles([{ ml: 500, name: '  ' }])![0].name === undefined, 'blank name dropped');
  ok(bottlesFor(null, 'floz').map((b) => Math.round(b.ml / ML_PER_FLOZ)).join() === '8,24' && bottlesFor(null, 'ml').map((b) => b.ml).join() === '250,750', 'defaults: 8 and 24 fl oz; 250 and 750 mL');
  ok(bottlesFor([], 'ml').length === 0 && DEFAULT_BOTTLES.ml.length === 2, 'an emptied list stays empty');
}
