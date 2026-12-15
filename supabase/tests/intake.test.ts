// Run: npm run test:db
// Supplements and water logged with a workout: the logic (src/lib/intake.ts) and the round trip
// through the real sync functions.
// @ts-expect-error -- plain JS module shared by the database tests
import { createDb } from './setup.mjs';
import { healthNutrients, unitValues, supplementNames, NUTRIENTS, timingAt, intakeIn, intakeOut, isEmpty, lastIntake, pastProducts, totals, ML_PER_FLOZ, fmtWater, type Intake } from '../../src/lib/intake.ts';
import { workoutIn, workoutOut } from '../../src/lib/mapping.ts';
import type { Workout } from '../../src/types.ts';

const canon = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon((v as Record<string, unknown>)[k])])) : v;
const eq = (a: unknown, b: unknown) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
const ok = (c: unknown, m: string) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) process.exitCode = 1; };

const pre = { timing: 'before' as const, kind: 'preworkout' as const, brand: 'Ghost', product: 'Legend', serving: '1 scoop', servings: 1, per: { caffeine_mg: 250, calories_kcal: 10 } };
const whey = { timing: 'after' as const, kind: 'protein' as const, brand: 'Optimum', product: 'Gold Standard Whey', serving: '1 scoop', servings: 1.5, per: { protein_g: 24, calories_kcal: 120, carbs_g: 3, fat_g: 1.5 } };
const intake: Intake = { waterMl: 900, items: [pre, whey] };

// ---- totals and Health
const t = totals(intake);
ok(t.protein_g === 36 && t.calories_kcal === 190 && t.caffeine_mg === 250 && t.fat_g === 2.3, 'totals: per serving × servings, added up');
ok(supplementNames(intake) === 'Before: Ghost Legend\nAfter: Optimum Gold Standard Whey ×1.5' && supplementNames(null) === '', 'names for a note');
// ---- when each timing is logged
const S = Date.UTC(2026, 11, 9, 13, 0), E = S + 60 * 60_000;
ok(timingAt('before', S, E) === S - 15 * 60_000 && timingAt('during', S, E) === S + 30 * 60_000 && timingAt('after', S, E) === E, 'before: 15 min before the start; during: the middle; after: the end');
const mid = { timing: 'during' as const, kind: 'electrolytes' as const, brand: 'LMNT', product: '', serving: '1 stick', servings: 1, per: { sodium_mg: 1000 } };
// ---- one Health sample per nutrient
const hn = healthNutrients({ waterMl: 750, items: [pre, mid, whey, { ...pre, timing: 'after', kind: 'creatine', brand: '', product: '', per: { creatine_g: 5 } }] }, S, E);
const brief = hn.map((x) => `${x.timing}:${x.appleHealthName}=${x.value}${x.unit}`).join(' ');
ok(brief === 'before:Dietary Energy=10kcal before:Caffeine=250mg during:Water=750mL during:Sodium=1000mg after:Dietary Energy=180kcal after:Protein=36g after:Carbohydrates=4.5g after:Total Fat=2.3g', 'a sample per nutrient, water first in during, creatine left out: ' + brief);
ok(hn[0].at === S - 15 * 60_000 && hn[2].at === S + 30 * 60_000 && hn[7].at === E, 'each dated by its timing');
ok(hn[1].supplement?.category === 'Pre-Workout' && hn[1].supplement.name === 'Ghost Legend' && hn[2].supplement === null && hn[5].supplement?.name === 'Optimum Gold Standard Whey', 'named after the supplement (water has none)');
const vw = unitValues('mL', 750), vc = unitValues('mg', 200), ve = unitValues('kcal', 10);
ok(vw['fl oz (US)'] === 25.3605 && vw['pt (US)'] === 1.58503 && vw['pt (Imperial)'] === 1.31982 && vw['fl oz (Imperial)'] === 26.3963 && vw.L === 0.75 && vw.mL === 750, 'water in every volume unit');
ok(vc.mg === 200 && vc.g === 0.2 && vc.kg === 0.0002 && vc.lbs === 0.000440925 && vc.oz === 0.00705479 && vc.st === 0.0000314946, 'mass in every unit');
ok(ve.Cal === 10 && ve.kcal === 10 && ve.cal === 10000 && ve.J === 41840 && ve.kJ === 41.84, 'energy in every unit');
ok(unitValues('g', 25).mg === 25000 && hn[5].values.g === 36, 'grams to milligrams, and values match the amount');
ok(healthNutrients(null, S, E).length === 0 && healthNutrients({ waterMl: 0, items: [] }, S, E).length === 0, 'nothing logged: no samples');
// Every type Apple Health's Log Health Sample offers for nutrition, with the units it offers.
const MASS = ['mg', 'g', 'kg', 'oz', 'lbs', 'st'], MICRO = ['mcg', ...MASS];
const ENERGY = ['Cal', 'kcal', 'cal', 'J', 'kJ'], VOLUME = ['fl oz (US)', 'pt (US)', 'pt (Imperial)', 'fl oz (Imperial)', 'L', 'mL'];
const APPLE: Record<string, string[]> = {
  Biotin: MICRO, Caffeine: MASS, Calcium: MASS, Carbohydrates: MASS, Chloride: MASS, Chromium: MICRO, Copper: MASS, 'Dietary Cholesterol': MASS,
  'Dietary Energy': ENERGY, 'Dietary Sugar': MASS, Fiber: MASS, Folate: MICRO, Iodine: MICRO, Iron: MASS, Magnesium: MASS, Manganese: MASS,
  Molybdenum: MICRO, 'Monounsaturated Fat': MASS, Niacin: MASS, 'Pantothenic Acid': MASS, Phosphorus: MASS, 'Polyunsaturated Fat': MASS,
  Potassium: MASS, Protein: MASS, Riboflavin: MASS, 'Saturated Fat': MASS, Selenium: MICRO, Sodium: MASS, Thiamin: MASS, 'Total Fat': MASS,
  'Vitamin A': MICRO, 'Vitamin B6': MASS, 'Vitamin B12': MICRO, 'Vitamin C': MASS, 'Vitamin D': MICRO, 'Vitamin E': MASS, 'Vitamin K': MICRO,
  Water: VOLUME, Zinc: MASS,
};
const named = NUTRIENTS.filter((n) => n.health);
ok(named.length === Object.keys(APPLE).length && named.every((n) => APPLE[n.health!]), 'every Health nutrition type, by its exact name: ' + named.filter((n) => !APPLE[n.health!]).map((n) => n.health).join(', '));
const wrongUnits = named.filter((n) => Object.keys(unitValues(n.unit, 1)).sort().join() !== [...APPLE[n.health!]].sort().join());
ok(wrongUnits.length === 0, 'values has exactly the units Health offers for each type: ' + wrongUnits.map((n) => n.health).join(', '));
const vb = unitValues('mcg', 30);
ok(vb.mcg === 30 && vb.mg === 0.03 && vb.g === 0.00003, 'micrograms convert down the line');
const multi = healthNutrients({ items: [{ timing: 'after', kind: 'other', brand: 'Thorne', product: 'Basic Nutrients', serving: '2 caps', servings: 2, per: { vitamin_d_mcg: 25, biotin_mcg: 150, zinc_mg: 7.5, water_ml: 250 } }] }, S, E);
ok(multi.map((x) => `${x.appleHealthName}=${x.value}${x.unit}`).join(' ') === 'Water=500mL Biotin=300mcg Vitamin D=50mcg Zinc=15mg', 'vitamins, minerals and a drink\'s water, × servings: ' + multi.map((x) => `${x.appleHealthName}=${x.value}${x.unit}`).join(' '));
ok(multi[0].supplement?.name === 'Thorne Basic Nutrients' && multi[0].values['fl oz (US)'] === 16.907, "a drink's water comes with its supplement");
ok(fmtWater(750, 'ml') === '750 mL' && fmtWater(1500, 'ml') === '1.5 L' && fmtWater(16 * ML_PER_FLOZ, 'floz') === '16 fl oz', 'water shown in mL, L or fl oz');

// ---- storage shape
ok(intakeOut({ items: [] }) === null && intakeOut({ waterMl: 0, items: [] }) === null && isEmpty({ items: [] }), 'nothing logged: stored as null');
const back = intakeIn(JSON.parse(JSON.stringify(intakeOut(intake))));
ok(eq(back, intake), 'stored and read back the same');
const junk = intakeIn({ water_ml: -5, items: [{ timing: 'sometime', kind: 'magic', brand: 7, per: { protein_g: 'lots', caffeine_mg: 1e9, sodium_mg: 200 } }, null, 'x'] });
ok(junk?.items.length === 1 && junk.items[0].timing === 'before' && junk.items[0].kind === 'other' && junk.items[0].brand === '' && JSON.stringify(junk.items[0].per) === '{"sodium_mg":200}' && junk.items[0].servings === 1 && junk.waterMl === undefined, 'anything wrong is dropped or defaulted');
ok(intakeIn(null) === null && intakeIn([]) === null && intakeIn({ items: [] }) === null, 'empty or not an object: null');

// ---- history
const ws = [
  { start: 100, intake: { items: [{ ...pre, per: { caffeine_mg: 200 } }] } },
  { start: 300, intake },
  { start: 200, intake: { items: [{ ...whey, brand: 'optimum', product: 'gold standard whey', servings: 1 }] } },
  { start: 400, intake: null },
];
const prods = pastProducts(ws);
ok(prods.length === 2 && prods[0].product === 'Legend' && prods[0].per.caffeine_mg === 250 && prods[1].servings === 1.5, 'past products: one each (case ignored), as last entered');
const last = lastIntake(ws, 350);
ok(last?.items.length === 2 && last.items[1].product === 'Gold Standard Whey' && last.waterMl === undefined, 'same as last workout: its supplements (not its water)');
ok(lastIntake(ws, 150)?.items[0].per.caffeine_mg === 200 && lastIntake(ws, 50) === null, 'only workouts before this one');
last!.items[0].per.caffeine_mg = 1;
ok(intake.items[0].per.caffeine_mg === 250, 'copying last time leaves the old workout alone');

// ---- round trip through sync_push / save_workout, and the public API leaving it alone
const db = await createDb({ quiet: true });
const U = '11111111-1111-1111-1111-111111111111';
await db.exec(`insert into auth.users values ('${U}', 'a@x'); set role authenticated; select set_config('request.jwt.claim.sub', '${U}', false);`);
const w: Workout = {
  id: crypto.randomUUID(), name: 'Push', notes: '', start: Date.parse('2026-12-10T18:00:00Z'), end: Date.parse('2026-12-10T19:00:00Z'), routineId: null,
  exercises: [{ id: crypto.randomUUID(), exerciseId: 'bench-press-barbell', notes: '', restSec: 90, supersetId: 0, sets: [{ id: crypto.randomUUID(), type: 'normal', weight: 80, reps: 5, done: true }] }],
  exerciseIds: ['bench-press-barbell'], intake,
};
const read = async () => {
  const r = (await db.query(`select to_jsonb(w) || jsonb_build_object('workout_exercises', '[]'::jsonb) j from public.workouts w where id = $1`, [w.id])).rows[0].j;
  return workoutIn(r);
};
await db.query('select sync_push($1)', [{ workouts: [workoutOut(w)] }]);
ok(eq((await read()).intake, intake), 'synced up and back down unchanged');
await db.query('select private.save_workout_as($1, $2)', [U, { ...workoutOut(w), intake: undefined, name: 'Push (API)' }].map((x, i) => (i ? JSON.parse(JSON.stringify(x)) : x)));
const viaApi = await read();
ok(viaApi.name === 'Push (API)' && eq(viaApi.intake, intake), "a save without intake (the public API) keeps what's logged");
await db.query('select sync_push($1)', [{ workouts: [workoutOut({ ...w, intake: null })] }]);
ok((await read()).intake === undefined, 'clearing it syncs too');
let err = '';
try { await db.query('select sync_push($1)', [{ workouts: [{ ...workoutOut(w), intake: [1, 2] }] }]); } catch (e) { err = (e as Error).message; }
ok(/intake must be an object/.test(err), 'not an object: refused');
err = '';
try { await db.query('select sync_push($1)', [{ workouts: [{ ...workoutOut(w), intake: { items: [], pad: 'x'.repeat(40000) } }] }]); } catch (e) { err = (e as Error).message; }
ok(/check constraint/.test(err), 'too big: refused');
const other = '22222222-2222-2222-2222-222222222222';
await db.exec(`reset role; insert into auth.users values ('${other}', 'b@x'); set role authenticated; select set_config('request.jwt.claim.sub', '${other}', false);`);
err = '';
try { await db.query('select sync_push($1)', [{ workouts: [workoutOut(w)] }]); } catch (e) { err = (e as Error).message; }
ok(!!err, `someone else can't write it (${err})`);

// ---- My Supplements: the synced table
const { supplementIn, supplementOut } = await import('../../src/lib/mapping.ts');
await db.exec(`reset role; set role authenticated; select set_config('request.jwt.claim.sub', '${U}', false);`);
const sup = { id: crypto.randomUUID(), kind: 'protein' as const, brand: 'Optimum', product: 'Gold Standard Whey', serving: '1 scoop', servings: 1.5, per: { protein_g: 24, calories_kcal: 120 }, order: 2 };
await db.query('select sync_push($1)', [{ supplements: [supplementOut(sup)] }]);
const sRow = (await db.query('select * from public.supplements where id = $1', [sup.id])).rows[0];
ok(eq(supplementIn({ ...sRow, servings: Number(sRow.servings) }), sup), 'a saved supplement syncs up and back down unchanged');
await db.query('select sync_push($1)', [{ supplements: [supplementOut({ ...sup, servings: 2 })] }]);
ok(Number((await db.query('select servings from public.supplements where id = $1', [sup.id])).rows[0].servings) === 2, 'edits sync');
err = '';
try { await db.query('select sync_push($1)', [{ supplements: [{ ...supplementOut(sup), kind: 'steroids' }] }]); } catch (e) { err = (e as Error).message; }
ok(/check constraint/.test(err), 'unknown type refused');
await db.exec(`reset role; set role authenticated; select set_config('request.jwt.claim.sub', '${other}', false);`);
ok((await db.query('select count(*)::int c from public.supplements')).rows[0].c === 0, "others can't see it");
err = '';
try { await db.query('select sync_push($1)', [{ supplements: [supplementOut({ ...sup, brand: 'Hacked' })] }]); } catch (e) { err = (e as Error).message; }
await db.exec(`reset role`);
ok((await db.query('select brand from public.supplements where id = $1', [sup.id])).rows[0].brand === 'Optimum', `or change it (${err || 'no change'})`);
await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${U}', false);`);
await db.query('select sync_push($1)', [{ supplements: [supplementOut(sup, Date.now())] }]);
ok(!!(await db.query('select deleted_at from public.supplements where id = $1', [sup.id])).rows[0].deleted_at, 'deleting syncs (tombstone)');
