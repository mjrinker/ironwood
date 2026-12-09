// @ts-check
// OpenAPI 3.1 description of /api/v1, served at /api/v1/openapi.json and rendered at /api/v1/docs.

const ref = (/** @type {string} */ name) => ({ $ref: `#/components/schemas/${name}` });
const page = (/** @type {string} */ key, /** @type {string} */ item) => ({
  type: 'object',
  properties: { page: { type: 'integer' }, page_count: { type: 'integer' }, [key]: { type: 'array', items: ref(item) } },
});
const ok = (/** @type {any} */ schema, desc = 'OK') => ({ description: desc, content: { 'application/json': { schema } } });
const body = (/** @type {any} */ schema) => ({ required: true, content: { 'application/json': { schema } } });
const errors = {
  400: { $ref: '#/components/responses/BadRequest' },
  401: { $ref: '#/components/responses/Unauthorized' },
  404: { $ref: '#/components/responses/NotFound' },
  429: { $ref: '#/components/responses/RateLimited' },
};
const pageParams = [
  { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
  { name: 'pageSize', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 10 } },
];
const idParam = (/** @type {string} */ what) => [{ name: 'id', in: 'path', required: true, description: `The ${what}'s id`, schema: { type: 'string' } }];
const nullable = (/** @type {string} */ type, extra = {}) => ({ type: [type, 'null'], ...extra });

/** CRUD paths for one resource. */
function resource(/** @type {string} */ path, /** @type {string} */ tag, /** @type {string} */ schema, /** @type {string} */ listKey, /** @type {string} */ bodyKey, /** @type {string} */ inSchema, /** @type {{ del?: boolean, put?: boolean, outKey?: string }} */ o = {}) {
  const what = tag.toLowerCase().replace(/s$/, '');
  const one = { type: 'object', properties: { ...(o.outKey ? { id: { type: 'string' } } : {}), [o.outKey ?? bodyKey]: ref(schema) } };
  const input = { type: 'object', properties: { [bodyKey]: ref(inSchema) }, required: [bodyKey] };
  return {
    [path]: {
      get: { tags: [tag], summary: `List ${tag.toLowerCase()}`, parameters: pageParams, responses: { 200: ok(page(listKey, schema)), ...errors } },
      post: { tags: [tag], summary: `Create a ${what}`, requestBody: body(input), responses: { 201: ok(one, 'Created'), ...errors } },
    },
    [`${path}/{id}`]: {
      get: { tags: [tag], summary: `Get a ${what}`, parameters: idParam(what), responses: { 200: ok(ref(schema)), ...errors } },
      ...(o.put === false ? {} : { put: { tags: [tag], summary: `Replace a ${what}`, parameters: idParam(what), requestBody: body(input), responses: { 200: ok(one), ...errors } } }),
      ...(o.del === false ? {} : { delete: { tags: [tag], summary: `Delete a ${what}`, parameters: idParam(what), responses: { 204: { description: 'Deleted' }, ...errors } } }),
    },
  };
}

const set = {
  type: 'object',
  properties: {
    index: { type: 'integer' },
    type: { type: 'string', enum: ['normal', 'warmup', 'dropset', 'failure'] },
    weight_kg: nullable('number'),
    reps: nullable('integer'),
    distance_meters: nullable('number'),
    duration_seconds: nullable('integer'),
    rpe: nullable('number', { minimum: 1, maximum: 10 }),
  },
};
const { index: _index, ...setInProps } = set.properties;
const setIn = { ...set, properties: { ...setInProps, rep_range: { type: 'object', description: 'Routines only: reps defaults to rep_range.start', properties: { start: { type: 'integer' }, end: { type: 'integer' } } } } };
const exercise = {
  type: 'object',
  properties: {
    index: { type: 'integer' },
    title: { type: 'string' },
    notes: { type: 'string' },
    exercise_template_id: { type: 'string', description: 'An id from /exercise_templates' },
    superset_id: nullable('integer'),
    rest_seconds: nullable('integer'),
    sets: { type: 'array', items: ref('Set') },
  },
};
const exerciseIn = {
  type: 'object',
  required: ['exercise_template_id'],
  properties: {
    exercise_template_id: { type: 'string' },
    notes: { type: 'string' },
    superset_id: nullable('integer'),
    rest_seconds: { type: 'integer', minimum: 0, maximum: 3600 },
    sets: { type: 'array', items: ref('SetInput') },
  },
};
const MUSCLES = ['abdominals', 'abductors', 'adductors', 'biceps', 'calves', 'cardio', 'chest', 'forearms', 'full_body', 'glutes', 'hamstrings', 'lats', 'lower_back', 'neck', 'quadriceps', 'shoulders', 'traps', 'triceps', 'upper_back', 'other'];
const TYPES = ['weight_reps', 'reps_only', 'bodyweight_weighted', 'bodyweight_assisted', 'duration', 'weight_duration', 'distance_duration', 'short_distance_weight'];
const EQUIPMENT = ['none', 'barbell', 'dumbbell', 'kettlebell', 'machine', 'cable', 'plate', 'resistance_band', 'suspension', 'other'];
const MEASURES = ['weight_kg', 'fat_percent', 'neck_cm', 'shoulder_cm', 'chest_cm', 'left_bicep_cm', 'right_bicep_cm', 'left_forearm_cm', 'right_forearm_cm', 'abdomen_cm', 'waist_cm', 'hips_cm', 'left_thigh_cm', 'right_thigh_cm', 'left_calf_cm', 'right_calf_cm'];
const ts = { type: 'string', format: 'date-time' };
const err = (/** @type {string} */ d) => ({ description: d, content: { 'application/json': { schema: { type: 'object', properties: { error: { type: 'string' } } } } } });

export const openapi = {
  openapi: '3.1.0',
  info: {
    title: 'Ironwood API',
    version: '1.0.0',
    description: [
      'Read and write your own Ironwood data. Every request needs an API key from the app (Settings → Account → API Keys), sent in the `api-key` header.',
      '',
      'The shapes follow Hevy\'s public API where they overlap, so tools written for Hevy mostly work here too. Ids are UUIDs, except built-in exercise templates, which use readable ids like `bench-press-barbell`.',
      '',
      `Weights are kilograms, distances meters, lengths centimeters, times ISO 8601. Requests are limited to 120 a minute per key; the \`x-ratelimit-remaining\` header shows what is left.`,
    ].join('\n'),
  },
  servers: [{ url: '/api/v1' }],
  security: [{ apiKey: [] }],
  tags: [{ name: 'User' }, { name: 'Workouts' }, { name: 'Routines' }, { name: 'Routine Folders' }, { name: 'Exercise Templates' }, { name: 'Body Measurements' }],
  paths: {
    '/user/info': { get: { tags: ['User'], summary: 'The key owner\'s profile', responses: { 200: ok({ type: 'object', properties: { data: ref('User') } }), ...errors } } },
    '/workouts/count': { get: { tags: ['Workouts'], summary: 'Number of workouts', responses: { 200: ok({ type: 'object', properties: { workout_count: { type: 'integer' } } }), ...errors } } },
    '/workouts/events': {
      get: {
        tags: ['Workouts'],
        summary: 'Workouts changed or deleted since a time, newest first',
        description: 'Use this to keep a copy in sync: store the time of your last call and pass it as `since`.',
        parameters: [...pageParams, { name: 'since', in: 'query', schema: { ...ts, default: '1970-01-01T00:00:00Z' } }],
        responses: {
          200: ok({
            type: 'object',
            properties: {
              page: { type: 'integer' },
              page_count: { type: 'integer' },
              events: {
                type: 'array',
                items: {
                  oneOf: [
                    { type: 'object', properties: { type: { const: 'updated' }, workout: ref('Workout') } },
                    { type: 'object', properties: { type: { const: 'deleted' }, id: { type: 'string' }, deleted_at: ts } },
                  ],
                },
              },
            },
          }),
          ...errors,
        },
      },
    },
    ...resource('/workouts', 'Workouts', 'Workout', 'workouts', 'workout', 'WorkoutInput'),
    ...resource('/routines', 'Routines', 'Routine', 'routines', 'routine', 'RoutineInput'),
    ...resource('/routine_folders', 'Routine Folders', 'RoutineFolder', 'routine_folders', 'routine_folder', 'RoutineFolderInput'),
    ...resource('/exercise_templates', 'Exercise Templates', 'ExerciseTemplate', 'exercise_templates', 'exercise', 'ExerciseTemplateInput', { del: false, outKey: 'exercise_template' }),
    ...resource('/body_measurements', 'Body Measurements', 'BodyMeasurement', 'body_measurements', 'body_measurement', 'BodyMeasurementInput'),
  },
  components: {
    securitySchemes: { apiKey: { type: 'apiKey', in: 'header', name: 'api-key' } },
    responses: {
      BadRequest: err('The request was not valid; `error` says why.'),
      Unauthorized: err('Missing, malformed, unknown or revoked API key.'),
      NotFound: err('No such item in your account.'),
      RateLimited: err('Too many requests. Wait for the number of seconds in `retry-after`.'),
    },
    schemas: {
      User: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' }, created_at: ts } },
      Set: set,
      SetInput: setIn,
      WorkoutExercise: exercise,
      ExerciseInput: exerciseIn,
      Workout: {
        type: 'object',
        properties: {
          id: { type: 'string' }, title: { type: 'string' }, description: { type: 'string' }, routine_id: nullable('string'),
          start_time: ts, end_time: ts, updated_at: ts, created_at: ts, exercises: { type: 'array', items: ref('WorkoutExercise') },
        },
      },
      WorkoutInput: {
        type: 'object',
        required: ['start_time'],
        properties: {
          title: { type: 'string', maxLength: 120 }, description: { type: 'string' }, routine_id: nullable('string'),
          start_time: ts, end_time: ts, exercises: { type: 'array', items: ref('ExerciseInput') },
        },
      },
      Routine: {
        type: 'object',
        properties: {
          id: { type: 'string' }, title: { type: 'string' }, notes: { type: 'string' }, folder_id: nullable('string'), index: { type: 'integer' },
          updated_at: ts, created_at: ts, exercises: { type: 'array', items: ref('WorkoutExercise') },
        },
      },
      RoutineInput: {
        type: 'object',
        required: ['title'],
        properties: { title: { type: 'string', maxLength: 120 }, notes: { type: 'string' }, folder_id: nullable('string'), index: { type: 'integer' }, exercises: { type: 'array', items: ref('ExerciseInput') } },
      },
      RoutineFolder: { type: 'object', properties: { id: { type: 'string' }, index: { type: 'integer' }, title: { type: 'string' }, updated_at: ts, created_at: ts } },
      RoutineFolderInput: { type: 'object', required: ['title'], properties: { title: { type: 'string', maxLength: 80 }, index: { type: 'integer' } } },
      ExerciseTemplate: {
        type: 'object',
        properties: {
          id: { type: 'string' }, title: { type: 'string' }, type: { type: 'string', enum: TYPES },
          primary_muscle_group: { type: 'string', enum: MUSCLES }, secondary_muscle_groups: { type: 'array', items: { type: 'string', enum: MUSCLES } },
          equipment: { type: 'string', enum: EQUIPMENT }, is_custom: { type: 'boolean' },
        },
      },
      ExerciseTemplateInput: {
        type: 'object',
        required: ['title'],
        properties: {
          title: { type: 'string', maxLength: 120 }, exercise_type: { type: 'string', enum: TYPES }, equipment_category: { type: 'string', enum: EQUIPMENT },
          muscle_group: { type: 'string', enum: MUSCLES }, other_muscles: { type: 'array', items: { type: 'string', enum: MUSCLES } },
        },
      },
      BodyMeasurement: {
        type: 'object',
        properties: { id: { type: 'string' }, date: { type: 'string', format: 'date' }, measured_at: ts, ...Object.fromEntries(MEASURES.map((k) => [k, nullable('number')])), updated_at: ts, created_at: ts },
      },
      BodyMeasurementInput: {
        type: 'object',
        description: 'Send `date` (YYYY-MM-DD) or `measured_at`, and at least one value. Can also be sent bare, without the `body_measurement` wrapper.',
        properties: { date: { type: 'string', format: 'date' }, measured_at: ts, ...Object.fromEntries(MEASURES.map((k) => [k, nullable('number')])) },
      },
    },
  },
};
