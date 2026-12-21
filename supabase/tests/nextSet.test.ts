// Run: npm run test:db
// "Show only the next set": which exercise holds the next set (src/lib/nextSet.ts).
import { nextExerciseId } from '../../src/lib/nextSet.ts';

const ok = (c: unknown, m: string) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) process.exitCode = 1; };
const ex = (id: string, done: boolean[], supersetId: number | null = null) =>
  ({ id, exerciseId: id, notes: '', restSec: 60, supersetId, sets: done.map((d, i) => ({ id: id + i, type: 'normal' as const, reps: 5, done: d })) });

ok(nextExerciseId([ex('a', [true, false]), ex('b', [false])]) === 'a', 'the first exercise with a set to do');
ok(nextExerciseId([ex('a', [true, true]), ex('b', [false])]) === 'b', 'then the next one');
ok(nextExerciseId([ex('a', [false]), ex('b', [true, false])]) === 'a', 'an earlier one left undone comes first');
ok(nextExerciseId([ex('a', [true])]) === null && nextExerciseId([]) === null, 'all done: none');
const ss = (a: boolean[], b: boolean[]) => [ex('x', [true]), ex('a', a, 1), ex('b', b, 1), ex('c', [false])];
ok(nextExerciseId(ss([false, false], [false, false])) === 'a', 'superset: starts with its first exercise');
ok(nextExerciseId(ss([true, false], [false, false])) === 'b', 'then goes across the round');
ok(nextExerciseId(ss([true, false], [true, false])) === 'a', 'and back for round two');
ok(nextExerciseId(ss([true, true], [true, false])) === 'b', 'one side finished: the other carries on');
ok(nextExerciseId(ss([true, true], [true, true])) === 'c', 'superset done: on to the next exercise');
