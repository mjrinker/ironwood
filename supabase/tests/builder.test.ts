// Run: npm run test:db
// Checks the API explorer's query builder against the real schema:
// - the query generated for every top-level field validates;
// - nested selections and every kind of input (including lists of input objects) validate;
// - reading generated text back gives the same builder state (round trip);
// - the example queries read back with nothing lost;
// - what the builder can't keep (aliases, comments, directives...) is reported, and fragments
//   and variables are written in.
import { buildSchema, graphqlSync, parse, validate } from 'graphql';
import { typeDefs } from '../../api/_lib/schema.js';
import { EXAMPLES } from '../../src/lib/apiExamples.ts';
import { readQuery } from '../../src/lib/gqlparse.ts';
import { defaultSelection, emptyBuilder, generate, kindOf, type BuilderState, type FullType, type Schema } from '../../src/lib/gqlschema.ts';

const gs = buildSchema(typeDefs);
const intro = graphqlSync({
  schema: gs,
  source: `{ __schema { queryType { name } mutationType { name } types { kind name description
    fields { name description args { ...I } type { ...R } } inputFields { ...I } enumValues { name description } } } }
    fragment I on __InputValue { name description defaultValue type { ...R } }
    fragment R on __Type { kind name ofType { kind name ofType { kind name ofType { kind name ofType { kind name } } } } }`,
}) as any;
const s0 = intro.data.__schema;
const schema: Schema = { query: s0.queryType.name, mutation: s0.mutationType.name, types: new Map(s0.types.map((t: FullType) => [t.name, t])) };

let fails = 0;
const ok = (c: unknown, m: string) => {
  console.log(c ? 'ok  ' : 'FAIL', m);
  if (!c) fails++;
};
const errorsOf = (text: string) => validate(gs, parse(text)).map((e) => e.message);
// Deep equality that ignores key order (the parser returns fields in query order).
const canon = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon((v as any)[k])])) : v;
const same = (a: unknown, b: unknown) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
const roundTrip = (state: BuilderState) => {
  const r = readQuery(schema, generate(schema, state).text, '');
  return 'error' in r ? r.error : same(r.state.sels, state[state.op]) && r.lost.length === 0 ? true : JSON.stringify(r);
};

// ---- every top-level field on its own
let allValid = true;
for (const op of ['query', 'mutation'] as const) {
  for (const f of schema.types.get(op === 'query' ? schema.query : schema.mutation!)!.fields!) {
    const state = { ...emptyBuilder(), op, [op]: { [f.name]: { args: {}, fields: kindOf(schema, f.type) === 'OBJECT' ? defaultSelection(schema, f.type) : {} } } };
    const b = generate(schema, state);
    const errs = errorsOf(b.text);
    // Only missing required values may fail validation, and the builder must have flagged them.
    const fine = errs.length === 0 || (b.missing.length > 0 && errs.every((e) => /required/.test(e)));
    if (!fine) console.log('FAIL', op, f.name, errs);
    allValid &&= fine;
  }
}
ok(allValid, 'every top-level field generates a valid query, or flags what it still needs');

// ---- nested selection with arguments
const nested: BuilderState = {
  op: 'query',
  mutation: {},
  query: {
    me: { args: {}, fields: { name: { args: {}, fields: {} } } },
    workouts: {
      args: { pageSize: '3' },
      fields: {
        totalCount: { args: {}, fields: {} },
        items: { args: {}, fields: { title: { args: {}, fields: {} }, exercises: { args: {}, fields: { sets: { args: {}, fields: { weightKg: { args: {}, fields: {} } } } } } } },
      },
    },
    workoutEvents: { args: { since: '2026-12-01T00:00:00.000Z' }, fields: { totalCount: { args: {}, fields: {} } } },
  },
};
ok(errorsOf(generate(schema, nested).text).length === 0, 'nested query with arguments is valid');
ok(roundTrip(nested) === true, 'nested query reads back to the same state');

// ---- every kind of input, including a workout with exercises and sets as form values
const muts: BuilderState = {
  op: 'mutation',
  query: {},
  mutation: {
    createExercise: { args: { input: { title: 'Sled Push', equipment: 'OTHER', secondaryMuscleGroups: ['GLUTES', 'CALVES'] } }, fields: { id: { args: {}, fields: {} } } },
    createBodyMeasurement: { args: { input: { date: '2026-12-09', weightKg: '81.5' } }, fields: { id: { args: {}, fields: {} } } },
    createWorkout: {
      args: {
        input: {
          title: 'Push "A"',
          startTime: '2026-12-09T17:30:00.000Z',
          exercises: [
            { exerciseId: 'bench-press-barbell', sets: [{ type: 'WARMUP', weightKg: '60', reps: '10' }, { weightKg: '100', reps: '5' }] },
            { exerciseId: 'rear-delt-reverse-fly-machine', notes: 'slow', sets: [{ weightKg: '40', reps: '12' }] },
          ],
        },
      },
      fields: { id: { args: {}, fields: {} }, setCount: { args: {}, fields: {} } },
    },
  },
};
const mb = generate(schema, muts);
ok(errorsOf(mb.text).length === 0 && mb.missing.length === 0, 'mutations with nested inputs are valid ' + errorsOf(mb.text).join('; '));
ok(mb.text.split('\n').every((l) => l.length <= 90), 'long inputs are broken over lines');
ok(roundTrip(muts) === true, 'nested inputs read back to the same state');

const gaps = generate(schema, { ...muts, mutation: { createWorkout: { args: { input: { exercises: [{ sets: [{}] }] } }, fields: {} } } }).missing;
ok(same(gaps, ['createWorkout.input.startTime', 'createWorkout.input.exercises[0].exerciseId']), 'missing values inside lists are named: ' + gaps.join(', '));

// ---- the examples read back with nothing lost
for (const ex of EXAMPLES) {
  const r = readQuery(schema, ex.query, ex.variables?.() ?? '');
  const good = !('error' in r) && r.lost.length === 0 && errorsOf(generate(schema, { ...emptyBuilder(), op: r.state.op, name: r.state.name, [r.state.op]: r.state.sels }).text).length === 0;
  ok(good, `example "${ex.name}" reads back` + ('error' in r ? ': ' + r.error : r.lost.length ? ': lost ' + r.lost.join(', ') : ''));
}

// ---- what can't be kept is reported; fragments and variables are written in
const messy = `# my query
query Mine($n: Int, $missing: ID) @cached {
  mine: me { name }
  workouts(pageSize: $n) { ...W items { title @include(if: true) } }
  workout(id: $missing) { id }
  nope
}
fragment W on WorkoutPage { totalCount }
query Other { workoutCount }`;
const r = readQuery(schema, messy, '{ "n": 2 }');
if ('error' in r) ok(false, 'messy query parses: ' + r.error);
else {
  const lostText = r.lost.join(' | ');
  ok(['comments', 'alias mine', '@cached', '@include', 'Other', '$missing', 'nope', 'fragment W'].every((x) => lostText.includes(x)), 'reports what it drops: ' + lostText);
  ok(same(r.inlined, ['n']) && r.state.sels.workouts.args.pageSize === '2', 'variable values are read into the inputs');
  ok(!!r.state.sels.workouts.fields.totalCount && !!r.state.sels.workouts.fields.items.fields.title, "a fragment's fields are written out in place");
  ok(r.state.name === 'Mine' && !!r.state.sels.me, 'operation name and aliased field are kept');
}
const bad = readQuery(schema, 'query { workouts( }', '');
ok('error' in bad && bad.error.length > 0, 'a syntax error is reported, not thrown');

console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
