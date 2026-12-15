// Run: npm run test:db
// The split builder (src/lib/splitBuilder.ts) over every combination of answers.
import { BUILTIN_EXERCISES } from '../../src/data/exercises.ts';
import { planImport, readPack } from '../../src/lib/pack.ts';
import { buildSplit, FOCUSES, PATTERNS, randomWorkout, splitOptions, swapExercise, type Answers, type RandomOptions, type Setup } from '../../src/lib/splitBuilder.ts';

const ok = (c: unknown, m: string) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) process.exitCode = 1; };
const lib = BUILTIN_EXERCISES;
const names = new Set(lib.map((e) => e.name));
const allCands = Object.values(PATTERNS).flat();
ok(allCands.every(([n]) => names.has(n)), 'every candidate is a library exercise: ' + allCands.filter(([n]) => !names.has(n)).map(([n]) => n).join(', '));

const needsOf = new Map<string, string[][]>();
for (const [n, needs] of allCands) needsOf.set(n, [...(needsOf.get(n) ?? []), needs]);
const HAVE: Record<Setup, string[]> = { gym: ['barbell', 'dumbbell', 'cable', 'machine', 'bar', 'bench'], home: ['barbell', 'dumbbell', 'bar', 'bench'], dumbbells: ['dumbbell', 'bench'], bodyweight: [] };
const DAYS: Record<number, number[]> = { 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 3, 4], 6: [0, 1, 2, 3, 4, 5] };

let runs = 0;
const bad: string[] = [];
for (const setup of ['gym', 'home', 'dumbbells', 'bodyweight'] as Setup[])
  for (const level of ['beginner', 'intermediate', 'advanced'] as const)
    for (const goal of ['strength', 'hypertrophy', 'general', 'endurance'] as const)
      for (const n of [2, 3, 4, 5, 6])
        for (const minutes of [30, 60, 90])
          for (const emphasis of ['balanced', 'arms', 'glutes'] as const) {
            const a: Answers = { setup, level, goal, days: DAYS[n], minutes, emphasis, time: 'evening', pullUpBar: false };
            for (const split of splitOptions(a)) {
              runs++;
              const label = `${setup}/${level}/${goal}/${n}d/${minutes}m/${emphasis}/${split}`;
              const r = buildSplit({ ...a, split }, lib);
              if (r.split !== split) bad.push(label + ': split ignored');
              const have = new Set(HAVE[setup]);
              for (const rt of r.pack.routines) {
                if (rt.exercises.length < 3) bad.push(`${label} ${rt.title}: only ${rt.exercises.length} exercises`);
                const ns = rt.exercises.map((x) => x.exercise);
                if (new Set(ns).size !== ns.length) bad.push(`${label} ${rt.title}: repeats an exercise`);
                for (const x of ns) if (!needsOf.get(x)?.some((needs) => needs.every((k) => have.has(k)))) bad.push(`${label}: ${x} needs equipment not in a ${setup} setup`);
              }
              const back = readPack(JSON.parse(JSON.stringify(r.pack)));
              if (back.warnings.length) bad.push(`${label}: ${back.warnings[0]}`);
              const plan = planImport(back.pack, lib);
              if (plan.newExercises.length) bad.push(`${label}: new exercises ${plan.newExercises.map((e) => e.name)}`);
            }
          }
ok(!bad.length, `${runs} builds: valid, no repeats, right equipment, imports cleanly${bad.length ? '\n  ' + bad.slice(0, 15).join('\n  ') : ''}`);

const base: Answers = { setup: 'gym', level: 'intermediate', goal: 'hypertrophy', days: [0, 1, 3, 4], minutes: 60, emphasis: 'balanced', time: 'evening' };
const count = (a: Answers) => buildSplit(a, lib).pack.routines.reduce((t, r) => t + r.exercises.length, 0);
ok(count({ ...base, minutes: 30 }) < count({ ...base, minutes: 90 }), 'longer sessions get more exercises');
const armSets = (a: Answers) => buildSplit(a, lib).pack.routines.flatMap((r) => r.exercises).filter((x) => /curl|tricep|skull|pushdown/i.test(x.exercise)).reduce((t, x) => t + x.sets.filter((s) => s.type !== 'warmup').length, 0);
ok(armSets({ ...base, emphasis: 'arms' }) > armSets(base), 'an arm emphasis adds arm sets');
ok(buildSplit(base, lib).split === 'upperLower', '4 days: upper/lower');
ok(buildSplit({ ...base, days: [0, 2, 4], level: 'beginner' }, lib).split === 'fullBody2', 'beginner, 3 days: full body A/B');
ok(buildSplit({ ...base, days: [0, 1, 2, 3, 4, 5] }, lib).pack.routines.length === 6, '6 days of PPL: six routines (A and B)');
const ppl = buildSplit({ ...base, days: [0, 1, 2, 3, 4, 5] }, lib).pack.routines;
ok(ppl[0].exercises[0].exercise !== ppl[3].exercises[0].exercise, 'B days differ from A days');
ok(buildSplit({ ...base, days: [0, 1, 3, 4] }, lib).pack.routines[0].notes?.startsWith('Mon'), 'routines say which day');
const fb = buildSplit({ ...base, days: [0, 1, 2], level: 'beginner' }, lib);
ok(fb.notes.some((n) => n.includes('back to back')), 'full body on consecutive days gets a warning');
const bw = buildSplit({ ...base, setup: 'bodyweight' }, lib).pack.routines.flatMap((r) => r.exercises.map((x) => x.exercise));
ok(!bw.includes('Pull Up') && bw.includes('Push Up'), 'bodyweight without a bar: push ups, no pull ups');
const bwBar = buildSplit({ ...base, setup: 'bodyweight', pullUpBar: true }, lib).pack.routines.flatMap((r) => r.exercises.map((x) => x.exercise));
ok(bwBar.includes('Pull Up') || bwBar.includes('Chin Up'), 'with a bar: pull ups');
const strength = buildSplit({ ...base, goal: 'strength' }, lib).pack.routines[0].exercises[0];
ok(strength.sets.filter((s) => s.type !== 'warmup')[0].reps === 3 && strength.restSeconds === 180, 'strength: heavy main lift, long rest');
const morning = buildSplit({ ...base, time: 'morning' }, lib).pack.routines[0].exercises[0].sets.filter((s) => s.type === 'warmup').length;
ok(morning === buildSplit(base, lib).pack.routines[0].exercises[0].sets.filter((s) => s.type === 'warmup').length + 1, 'morning: an extra warm-up set');
const beg = buildSplit({ ...base, level: 'beginner' }, lib).pack.routines.flatMap((r) => r.exercises.map((x) => x.exercise));
ok(!beg.includes('Pull Up') && !beg.includes('Deadlift (Barbell)'), 'beginners get easier variations');
const plank = buildSplit({ ...base, level: 'beginner', days: [0, 2, 4] }, lib).pack.routines.flatMap((r) => r.exercises).find((x) => x.exercise === 'Plank');
ok(!plank || plank.sets.every((s) => s.durationSeconds === 30), 'timed exercises get a time, not reps');

/* ---------------- random workout ---------------- */
// A seeded random source, so failures repeat.
const seeded = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const rbad: string[] = [];
let rruns = 0;
for (const setup of ['gym', 'home', 'dumbbells', 'bodyweight'] as Setup[])
  for (const focus of [...FOCUSES, 'any'] as const)
    for (const minutes of [30, 45, 60, 90])
      for (const goal of ['strength', 'hypertrophy', 'general', 'endurance'] as const)
        for (let seed = 1; seed <= 5; seed++) {
          rruns++;
          const o: RandomOptions = { setup, focus, minutes, goal, pullUpBar: seed % 2 === 0 };
          const label = `${setup}/${focus}/${minutes}m/${goal}/#${seed}`;
          const w = randomWorkout(o, lib, seeded(seed));
          if (focus !== 'any' && w.focus !== focus) rbad.push(label + ': wrong focus');
          if (w.exercises.length < 3) rbad.push(`${label}: only ${w.exercises.length} exercises`);
          const ns = w.exercises.map((x) => x.out.exercise);
          if (new Set(ns).size !== ns.length) rbad.push(label + ': repeats an exercise');
          const have = new Set(HAVE[setup]);
          if (o.pullUpBar) have.add('bar');
          for (const x of ns) if (!needsOf.get(x)?.some((needs) => needs.every((k) => have.has(k)))) rbad.push(`${label}: ${x} needs equipment not in a ${setup} setup`);
          // Swapping keeps the slot's pattern, the equipment, and no repeats.
          const s = swapExercise(w, 0, o, lib, seeded(seed + 100));
          const sn = s.exercises.map((x) => x.out.exercise);
          if (new Set(sn).size !== sn.length) rbad.push(label + ': swap made a repeat');
          if (s !== w && sn[0] === ns[0]) rbad.push(label + ': swap kept the same exercise');
          if (s.exercises[0].slot !== w.exercises[0].slot) rbad.push(label + ': swap changed the slot');
          if (!PATTERNS[s.exercises[0].slot[0]].some(([n]) => n === sn[0])) rbad.push(label + ': swap left the pattern');
          if (sn.slice(1).join() !== ns.slice(1).join()) rbad.push(label + ': swap changed other exercises');
          const plan = planImport({ format: 'ironwood-pack', version: 1, title: w.title, routines: [{ title: w.title, exercises: w.exercises.map((x) => x.out) }] }, lib);
          if (plan.newExercises.length) rbad.push(label + ': made custom exercises');
        }
ok(rbad.length === 0, `random workouts: ${rruns} combinations fit the equipment, no repeats, swaps stay in their slot` + (rbad.length ? '\n  ' + rbad.slice(0, 8).join('\n  ') : ''));

const rbase: RandomOptions = { setup: 'gym', focus: 'push', minutes: 60, goal: 'hypertrophy' };
const shuffles = new Set(Array.from({ length: 20 }, (_, i) => randomWorkout(rbase, lib, seeded(i + 1)).exercises.map((x) => x.out.exercise).join()));
ok(shuffles.size >= 8, `shuffling gives different workouts (${shuffles.size} of 20 differ)`);
ok(randomWorkout(rbase, lib, seeded(3)).title === 'Random Push', 'named after the focus');
const legs = randomWorkout({ ...rbase, focus: 'legs' }, lib, seeded(2)).exercises.map((x) => x.out.exercise);
ok(!legs.some((n) => /Bench|Curl \(|Pulldown|Row/.test(n) && !/Leg Curl|Hamstring/.test(n)), 'a legs day has no upper-body lifts: ' + legs.join(', '));
const fresh = randomWorkout(rbase, lib, seeded(4));
const avoid = fresh.exercises.map((x) => x.out.exercise);
const next = randomWorkout({ ...rbase, avoid }, lib, seeded(4)).exercises.map((x) => x.out.exercise);
ok(next.filter((n) => avoid.includes(n)).length < avoid.length / 2, 'leans away from exercises done lately');
const short = randomWorkout({ ...rbase, minutes: 30 }, lib, seeded(5)), long = randomWorkout({ ...rbase, minutes: 90 }, lib, seeded(5));
ok(short.exercises.length < long.exercises.length && short.minutes <= 40, `length fits the time (${short.minutes} vs ${long.minutes} min)`);
const anyFoci = new Set(Array.from({ length: 30 }, (_, i) => randomWorkout({ ...rbase, focus: 'any' }, lib, seeded(i + 7)).focus));
ok(anyFoci.size >= 4, `surprise me picks different focuses (${[...anyFoci].join(', ')})`);
