// Run: npm run test:db
// Checks the API explorer's query generator against the real schema: every top-level field,
// on its own with its defaults, must validate; and some hand-picked nested selections too.
import { buildSchema, graphqlSync, parse, validate } from 'graphql';
import { typeDefs } from '../../api/_lib/schema.js';
import {
  defaultSelection, emptyBuilder, generate, kindOf, mergeVariables, type BuilderState, type Schema, type FullType,
} from '../../src/lib/gqlschema.ts';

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
const check = (label: string, state: BuilderState, expectMissing = false) => {
  const b = generate(schema, state);
  const errs = validate(gs, parse(b.text));
  const ok = errs.length === 0 || (expectMissing && b.missing.length > 0);
  if (!ok) fails++;
  console.log(ok ? 'ok  ' : 'FAIL', label.padEnd(34), b.missing.length ? `missing: ${b.missing.join(',')}` : '', Object.keys(b.vars).length ? `vars: ${Object.keys(b.vars)}` : '', errs.map((e) => e.message).join('; '));
  return b;
};

for (const op of ['query', 'mutation'] as const) {
  for (const f of schema.types.get(op === 'query' ? schema.query : schema.mutation!)!.fields!) {
    const state = { ...emptyBuilder(), op, [op]: { [f.name]: { args: {}, fields: kindOf(schema, f.type) === 'OBJECT' ? defaultSelection(schema, f.type) : {} } } };
    check(`${op} ${f.name}`, state, f.args.some((a) => a.type.kind === 'NON_NULL'));
  }
}

// Nested selection with arguments of several kinds.
const nested: BuilderState = {
  op: 'query',
  mutation: {},
  query: {
    me: { args: {}, fields: { name: { args: {}, fields: {} } } },
    workouts: {
      args: { pageSize: '3', page: 'x' },
      fields: { totalCount: { args: {}, fields: {} }, items: { args: {}, fields: { title: { args: {}, fields: {} }, exercises: { args: {}, fields: { exercise: { args: {}, fields: {} }, sets: { args: {}, fields: { type: { args: {}, fields: {} }, weightKg: { args: {}, fields: {} } } } } } } } },
    },
    workoutEvents: { args: { since: '2026-12-01T00:00:00.000Z' }, fields: { totalCount: { args: {}, fields: {} } } },
  },
};
const b1 = check('nested query with args', nested);

// Simple input object as form fields, list of enums, and a complex input as a variable.
const muts: BuilderState = {
  op: 'mutation',
  query: {},
  mutation: {
    createExercise: { args: { input: { title: 'Sled Push', equipment: 'OTHER', secondaryMuscleGroups: ['GLUTES', 'CALVES'] } }, fields: { id: { args: {}, fields: {} } } },
    createBodyMeasurement: { args: { input: { weightKg: '81.5', date: '2026-12-09' } }, fields: { id: { args: {}, fields: {} } } },
    createWorkout: { args: {}, fields: { id: { args: {}, fields: {} } } },
  },
};
const b2 = check('mutations: form, enum list, variable', muts);
const vars = mergeVariables('', b2, []);
const run = graphqlSync({ schema: gs, source: b2.text, variableValues: JSON.parse(vars), rootValue: {} }) as any;
const varErrors = (run.errors ?? []).filter((e: any) => /Variable/.test(e.message));
console.log(varErrors.length ? 'FAIL template rejected: ' + varErrors.map((e: any) => e.message).join('; ') : 'ok   template variables are accepted by the schema');
if (varErrors.length) fails++;

// Variables: keeps typed values, drops builder vars no longer used, keeps the user's own.
const kept = mergeVariables(JSON.stringify({ createWorkoutInput: { startTime: 'mine' }, other: 1 }), b2, ['createWorkoutInput']);
const dropped = mergeVariables(JSON.stringify({ createWorkoutInput: {}, other: 1 }), generate(schema, { ...muts, mutation: { createExercise: muts.mutation.createExercise } }), ['createWorkoutInput']);
const okMerge = JSON.parse(kept).createWorkoutInput.startTime === 'mine' && JSON.parse(kept).other === 1 && !('createWorkoutInput' in JSON.parse(dropped)) && JSON.parse(dropped).other === 1;
console.log(okMerge ? 'ok  ' : 'FAIL', 'variables merge');
if (!okMerge) fails++;
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
