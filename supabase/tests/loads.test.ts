// Run: npm run test:db
// Set weight rules (src/lib/loads.ts): next-set weights, rounding to equipment steps, labels.
import { effortTip, fmtReps, loadLabel, loadSentence, myoSentence, nextWeight, stepFor, suggestedWeights, totalReps } from '../../src/lib/loads.ts';
import type { WSet } from '../../src/types.ts';

const ok = (c: unknown, m: string) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) process.exitCode = 1; };
const LB = 0.45359237;
const lb = (kg: number | undefined) => (kg == null ? undefined : Math.round((kg / LB) * 1000) / 1000);
const kgOf = (l: number) => l * LB;

ok(stepFor('barbell', 'lbs') === 5 && stepFor('dumbbell', 'lbs') === 5 && stepFor('barbell', 'kg') === 2.5, 'default steps (barbell is two plates)');
ok(stepFor('barbell', 'lbs', { barbell: 1 }) === 2 && stepFor('bodyweight', 'kg') === 1, 'custom plate; other equipment');

ok(lb(nextWeight(kgOf(30), { mode: 'percent', value: 50 }, 'dumbbell', 'lbs')) === 45, '30 lb +50% = 45 lb');
ok(lb(nextWeight(kgOf(30), { mode: 'percent', value: 100 }, 'dumbbell', 'lbs')) === 60, 'double');
ok(lb(nextWeight(kgOf(135), { mode: 'percent', value: 10 }, 'barbell', 'lbs')) === 150, '135 +10% = 148.5 rounds to 150 (5 lb bar steps)');
ok(lb(nextWeight(kgOf(135), { mode: 'percent', value: 10 }, 'barbell', 'lbs', { barbell: 1.25 })) === 147.5, 'with 1.25 lb plates: 147.5');
ok(lb(nextWeight(kgOf(20), { mode: 'percent', value: 5 }, 'dumbbell', 'lbs')) === 25, 'a small increase still moves one step');
ok(lb(nextWeight(kgOf(20), { mode: 'percent', value: -5 }, 'dumbbell', 'lbs')) === 15, 'a small decrease still moves one step');
ok(lb(nextWeight(kgOf(100), { mode: 'delta', value: kgOf(-10) }, 'machine', 'lbs')) === 90, '−10 lb');
ok(nextWeight(kgOf(5), { mode: 'delta', value: kgOf(-20) }, 'dumbbell', 'lbs') === 0, 'never below zero');
ok(nextWeight(62.5, { mode: 'same' }, 'barbell', 'kg') === 62.5, 'same');
ok(nextWeight(100, { mode: 'percent', value: -20 }, 'barbell', 'kg') === 80, 'kg: 100 −20% = 80');
ok(nextWeight(100, { mode: 'rpe', value: 8 }, 'barbell', 'kg') === undefined, 'effort rules give no weight');

const sets: WSet[] = [
  { id: 'a', type: 'normal', done: true, weight: kgOf(30), reps: 10 },
  { id: 'b', type: 'normal', done: false, target: { load: { mode: 'percent', value: 50 } } },
  { id: 'c', type: 'normal', done: false, target: { load: { mode: 'same' } } },
  { id: 'd', type: 'normal', done: false, target: { load: { mode: 'rir', value: 2 }, weight: 10 } },
  { id: 'e', type: 'normal', done: false, target: { load: { mode: 'delta', value: kgOf(-10) } } },
];
const sw = suggestedWeights(sets, 'dumbbell', 'lbs').map(lb);
ok(sw.join() === ',45,45,' + lb(10) + ',10', 'a chain of rules (22 lb − 10 rounds to a 10 lb dumbbell): ' + sw.join());
sets[1].weight = kgOf(50);
ok(lb(suggestedWeights(sets, 'dumbbell', 'lbs')[2]) === 50, 'an entered weight wins over the suggestion');
ok(suggestedWeights([{ id: 'x', type: 'normal', done: false }], 'barbell', 'kg', undefined, () => 70)[0] === 70, 'fallback for sets without a rule');

ok(loadLabel({ mode: 'percent', value: 50 }, 'lbs') === '+50%' && loadLabel({ mode: 'percent', value: 100 }, 'lbs') === '×2', 'labels: percent');
ok(loadLabel({ mode: 'delta', value: kgOf(-10) }, 'lbs') === '−10 lb' && loadLabel({ mode: 'rir', value: 2 }, 'kg') === '2 left', 'labels: delta, rir');
ok(loadSentence({ mode: 'percent', value: -20 }, 'kg') === '20% less than the set before', 'sentence');
ok(myoSentence({ kind: 'mini', count: 3, reps: 4 }).startsWith('Then 3 myo mini-sets of 4 reps') && myoSentence({ kind: 'extra', count: 1 }) === 'Then 1 extra rep after a short pause', 'myo sentences');
ok(totalReps({ reps: 12, myoReps: [4, 3] }) === 19 && fmtReps({ reps: 12, myoReps: [4, 0, 3] }) === '12+4+3' && fmtReps({ reps: 8 }) === '8', 'myo reps count toward totals');

// How hard was that? 30 lb × 10, next set +50% (planned 45 lb).
const done: WSet = { id: 'd1', type: 'normal', done: true, weight: kgOf(30), reps: 10 };
const plus50: WSet = { id: 'n1', type: 'normal', done: false, target: { load: { mode: 'percent', value: 50 } } };
const tip = (rating: number, next = plus50, planned: number | undefined = kgOf(45), eq: 'dumbbell' | 'barbell' = 'dumbbell') => {
  const t = effortTip(done, rating, next, planned, eq, 'lbs');
  return t ? lb(t.weight) : undefined;
};
ok(tip(7) === undefined && tip(8) === undefined && tip(9) === undefined, 'ratings near a typical hard set keep the plan');
ok(tip(10) === 40, '10/10: one step lighter (40 lb), got ' + tip(10));
ok(tip(1)! > 45 && tip(1)! <= 55, '1/10: heavier, got ' + tip(1));
ok(tip(5) === 50, '5/10: one step up, got ' + tip(5));
ok(effortTip(done, 10, { ...plus50, weight: kgOf(45) }, kgOf(45), 'dumbbell', 'lbs') === undefined, 'no tip when the next weight is already typed');
ok(effortTip({ ...done, target: { load: { mode: 'rpe', value: 6 } } }, 7, plus50, kgOf(45), 'dumbbell', 'lbs') === undefined, 'compares with the set\'s own RPE target');
const rpe8: WSet = { id: 'n2', type: 'normal', done: false, target: { load: { mode: 'rpe', value: 8 }, reps: 10 } };
const t8 = effortTip(done, 8, rpe8, undefined, 'dumbbell', 'lbs');
ok(t8?.targetRpe === 8 && lb(t8.weight) === 30, 'RPE 8 next, same reps, rated 8: same weight (' + lb(t8?.weight) + ')');
const t8b = effortTip(done, 3, rpe8, undefined, 'dumbbell', 'lbs');
ok(lb(t8b?.weight)! > 30, 'rated 3, next at RPE 8: heavier (' + lb(t8b?.weight) + ')');

// Rest after a set.
{
  const { restAfter } = await import('../../src/lib/rest.ts');
  const A = { id: 'A', supersetId: 1, restSec: 30 }, B = { id: 'B', supersetId: 1, restSec: 120 }, C = { id: 'C', supersetId: null, restSec: 90 };
  const list = [A, B, C];
  ok(restAfter({ type: 'normal' }, A, list, 30) === 0, 'mid-superset: no timer by default');
  ok(restAfter({ type: 'normal', rest: 45 }, A, list, 30) === 45, 'mid-superset: a set rest overrides');
  ok(restAfter({ type: 'normal' }, B, list, 30) === 120, 'last of the round: its rest');
  ok(restAfter({ type: 'normal', rest: 0 }, B, list, 30) === 0, 'last of the round: unless set to none');
  ok(restAfter({ type: 'warmup' }, C, list, 30) === 30 && restAfter({ type: 'warmup' }, A, list, 20) === 20, 'warm-ups use the warm-up rest');
  ok(restAfter({ type: 'warmup', rest: 60 }, C, list, 30) === 60, 'a warm-up set rest overrides');
  ok(restAfter({ type: 'normal' }, C, list, 30) === 90, 'normal exercise: its rest');
  ok(restAfter({ type: 'normal' }, { id: 'D', supersetId: 7, restSec: 60 }, [{ id: 'D', supersetId: 7 }], 30) === 60, 'a one-exercise superset rests normally');
}
