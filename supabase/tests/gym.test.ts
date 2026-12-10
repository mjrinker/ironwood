// Run: npm run test:db
// Gyms (src/lib/gym.ts, src/lib/ladder.ts): tiered steps, plate ladders, machines, plate calculator.
import { cleanRule, ladderFor, newGymConfig, platesFor, ruleSummary } from '../../src/lib/gym.ts';
import { plateLoad, plateValues, ruleValues, roundKg, stepKg, uniformLadder } from '../../src/lib/ladder.ts';
import { nextWeight } from '../../src/lib/loads.ts';
import { applyProgression, stepWeight } from '../../src/lib/progression.ts';
import type { GymConfig, Workout, WorkoutExercise } from '../../src/types.ts';

const ok = (c: unknown, m: string) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) process.exitCode = 1; };
const LB = 0.45359237;
const lb = (kg: number | undefined) => (kg == null ? undefined : Math.round((kg / LB) * 1000) / 1000);
const kgOf = (l: number) => l * LB;
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// ---- tiers
const db = { min: 5, max: 150, tiers: [{ upTo: 30, step: 2.5 }, { step: 5 }] };
const vals = ruleValues(db, 'lbs');
ok(vals[0] === 5 && vals.includes(27.5) && vals.includes(30) && !vals.includes(32.5) && vals.includes(35) && vals[vals.length - 1] === 150, 'dumbbells: 2.5 up to 30, then 5, 5–150');
ok(vals.length === 11 + 24, 'right number of dumbbells (11 + 24)');
ok(eq(ruleValues({ min: 10, max: 30, tiers: [{ upTo: 22, step: 5 }, { step: 4 }] }, 'lbs'), [10, 15, 20, 22, 26, 30]), 'a step that would jump past a boundary lands on it');

const cfg: GymConfig = {
  ...newGymConfig('lbs'),
  steps: { dumbbell: db, cable: { min: 10, max: 200, tiers: [{ step: 10 }] } },
  machines: [
    { id: 'lp2', name: 'Leg press #2', kind: 'plates', base: 118, sides: 2 },
    { id: 'tbar', name: 'T-bar', kind: 'plates', base: 0, sides: 1 },
    { id: 'stack', name: 'Pec deck', kind: 'stack', steps: { min: 15, max: 225, tiers: [{ step: 15 }] } },
  ],
  machineFor: { legpress: 'lp2', row: 'tbar', fly: 'stack' },
};
const DB = { id: 'curl', equipment: 'dumbbell' as const };
const d = ladderFor(cfg, DB);
ok(lb(roundKg(d, kgOf(26))) === 25 && lb(roundKg(d, kgOf(31))) === 30 && lb(roundKg(d, kgOf(33))) === 35, 'rounds to the rack');
ok(lb(roundKg(d, kgOf(200))) === 150 && lb(roundKg(d, kgOf(1))) === 5, 'never past the heaviest or below the lightest');
ok(lb(stepKg(d, kgOf(27.5), 1)) === 30 && lb(stepKg(d, kgOf(30), 1)) === 35 && lb(stepKg(d, kgOf(35), -1)) === 30 && lb(stepKg(d, kgOf(30), -1)) === 27.5, 'steps follow the tiers');
ok(lb(stepKg(d, kgOf(150), 1)) === 150, 'no step past the top');
ok(lb(nextWeight(kgOf(20), { mode: 'percent', value: 5 }, 'dumbbell', 'lbs', d)) === 22.5, '20 +5% moves one rung: 22.5 at this gym');
ok(lb(nextWeight(kgOf(40), { mode: 'percent', value: -10 }, 'dumbbell', 'lbs', d)) === 35, '40 −10% = 35 (36 rounds to 35)');
ok(lb(stepWeight(kgOf(25), 1, { equipment: 'dumbbell' }, 'lbs', d)) === 27.5, 'progression steps on the rack');

// ---- barbell: bar + pairs of plates
const bar = ladderFor(cfg, { id: 'bench', equipment: 'barbell' });
ok(lb(roundKg(bar, kgOf(20))) === 45, 'nothing lighter than the bar');
ok(lb(roundKg(bar, kgOf(136))) === 135 && lb(stepKg(bar, kgOf(135), 1)) === 140, 'barbell moves 5 lb (two 2.5s)');
const p225 = platesFor(cfg, { id: 'bench', equipment: 'barbell' }, 225)!;
ok(p225.exact && eq(p225.plates, [45, 45]), '225 = two 45s a side');
const p185 = platesFor(cfg, { id: 'bench', equipment: 'barbell' }, 185)!;
ok(eq(p185.plates, [45, 25]), '185 = 45 + 25 a side');
const p137 = platesFor(cfg, { id: 'bench', equipment: 'barbell' }, 137)!;
ok(!p137.exact && p137.total === 135 && eq(p137.plates, [45]), "137 can't be loaded: nearest is 135");

// ---- counts
const few = [{ size: 45, pairs: 2 }, { size: 25, pairs: 1 }, { size: 10, pairs: 1 }, { size: 5, pairs: 1 }];
const v = plateValues(45, 2, few, 'lbs');
ok(v[v.length - 1] === 45 + 2 * (90 + 25 + 10 + 5), 'counts cap the heaviest load (305)');
const l1 = plateLoad(185, 45, 2, [{ size: 45, pairs: 1 }, { size: 35, pairs: 2 }, { size: 10, pairs: 2 }, { size: 5, pairs: 2 }], 'lbs')!;
ok(l1.exact && eq(l1.plates, [35, 35]), 'one pair of 45s: 185 = two 35s a side (fewest plates)');
const l2 = plateLoad(135, 45, 2, [{ size: 25, pairs: 1 }, { size: 10, pairs: 1 }], 'lbs')!;
ok(!l2.exact && l2.total === 115, 'not enough plates: the closest you can load (115)');

// ---- machines
const lp = ladderFor(cfg, { id: 'legpress', equipment: 'machine' });
ok(lb(roundKg(lp, kgOf(100))) === 118 && lb(stepKg(lp, kgOf(118), 1)) === 123, 'plate-loaded sled: starts at 118, 5 lb steps');
const plp = platesFor(cfg, { id: 'legpress', equipment: 'machine' }, 298)!;
ok(plp.exact && eq(plp.plates, [45, 45]), 'leg press 298 = sled + two 45s a side');
const tb = platesFor(cfg, { id: 'row', equipment: 'barbell' }, 70)!;
ok(tb.exact && eq(tb.plates, [45, 25]) && tb.sides === 1, 'one-sided T-bar: 70 = 45 + 25 on the peg');
const st = ladderFor(cfg, { id: 'fly', equipment: 'machine' });
ok(lb(roundKg(st, kgOf(100))) === 105 && lb(stepKg(st, kgOf(225), 1)) === 225, 'stack: 15 lb pins, tops out at 225');
ok(platesFor(cfg, { id: 'fly', equipment: 'machine' }, 100) === undefined && platesFor(cfg, DB, 30) === undefined, 'no plate calculator for stacks or dumbbells');
const cab = ladderFor(cfg, { id: 'pushdown', equipment: 'cable' });
ok(lb(roundKg(cab, kgOf(44))) === 40, 'cable steps from the gym');

// ---- progression uses each exercise's ladder
const plan: WorkoutExercise = { id: 'p', exerciseId: 'curl', restSec: 60, notes: '', sets: [1, 2].map((i) => ({ id: 's' + i, type: 'normal' as const, done: false, reps: 8, repsMax: 12 })) };
const hist: Workout[] = [{ id: 'w', name: '', start: 1, end: 2, routineId: 'r', notes: '', exercises: [{ ...plan, sets: plan.sets.map((s) => ({ ...s, done: true, weight: kgOf(27.5), reps: 12 })) }] } as Workout];
const res = applyProgression([plan], hist, 'r', new Map([['curl', { type: 'weight_reps' as const, equipment: 'dumbbell' as const }]]), 'lbs', (id) => ladderFor(cfg, { id, equipment: 'dumbbell' }));
ok(lb(res.changes[0]?.to) === 30, 'progressive overload: 27.5 → 30 on this rack');

// ---- defaults and cleanup
const legacy = newGymConfig('lbs', { dumbbell: 2.5, barbell: 1.25 });
ok(legacy.steps.dumbbell?.tiers[0].step === 2.5 && legacy.plates.some((p) => p.size === 1.25) && legacy.bar === 45, 'a new gym keeps the old step settings');
ok(eq(cleanRule({ min: -3, max: 2, tiers: [{ step: 5 }, { upTo: 30, step: 2.5 }, { step: 0 }] }), { min: 0, max: 2, tiers: [{ upTo: 30, step: 2.5 }, { step: 5 }] }), 'tiers are sorted, empty ones dropped');
ok(ruleSummary(db, 'lbs') === '2.5 up to 30, then 5 · 5–150 lb', 'summary reads like the settings');
ok(lb(roundKg(uniformLadder('lbs', 5), kgOf(12.5))) === 15, 'old even steps still round ties up');
ok(lb(nextWeight(kgOf(25), { mode: 'percent', value: 50 }, 'dumbbell', 'lbs', d)) === 40, '25 +50% = 37.5, halfway between 35 and 40: rounds up despite float noise');
