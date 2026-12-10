// Run: npm run test:db
// Set weight rules (src/lib/loads.ts): next-set weights, rounding to equipment steps, labels.
import { fmtReps, loadLabel, loadSentence, myoSentence, nextWeight, stepFor, suggestedWeights, totalReps } from '../../src/lib/loads.ts';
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
