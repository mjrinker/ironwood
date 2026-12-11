// The starting set of Ironwood Official packs, in the pack shorthand. tools/official-packs.ts
// turns new ones into a migration (fixed ids). After that, admins edit them in the app and the
// database copy is the real one; this copy is only shown when the app can't reach the cloud.
// supabase/tests/officialPacks.test.ts checks every exercise name is an exact library name.
//
// Short notes on what to do; no weights (each person works up from where they are).

import { readPack, type Pack } from '../lib/pack.ts';
import type { Exercise } from '../types.ts';

type Ex = { exercise: string; sets: number | { durationSeconds?: number; reps?: number }[]; reps?: string | number; restSeconds?: number; warmupSets?: number; notes?: string; superset?: string; durationSeconds?: number };
export interface OfficialPack {
  id: string;
  title: string;
  description: string;
  goal: 'strength' | 'hypertrophy' | 'general' | 'endurance';
  level: 'beginner' | 'intermediate' | 'advanced';
  daysPerWeek: number;
  equipment: string[];
  routines: { title: string; notes?: string; exercises: Ex[] }[];
}

const e = (exercise: string, sets: number, reps: string | number, restSeconds: number, more: Partial<Ex> = {}): Ex => ({ exercise, sets, reps, restSeconds, ...more });
const hold = (exercise: string, sets: number, seconds: number, restSeconds = 60): Ex => ({ exercise, sets, durationSeconds: seconds, restSeconds });
const GYM = ['barbell', 'dumbbell', 'cable', 'machine', 'bodyweight'];

export const OFFICIAL_PACKS: OfficialPack[] = [
  {
    id: '0f1c1a00-0000-4000-8000-000000000001',
    title: 'Beginner Basics',
    description:
      'Two short full-body workouts. Alternate A and B three days a week (A, B, A, then B, A, B the next week). ' +
      'Every movement is simple to learn and easy to load. Start light enough that every rep looks the same, and add a little weight once you hit the top of the rep range on every set.',
    goal: 'general',
    level: 'beginner',
    daysPerWeek: 3,
    equipment: ['dumbbell', 'cable', 'machine', 'bodyweight'],
    routines: [
      {
        title: 'Full Body A',
        exercises: [
          e('Goblet Squat', 3, '8-12', 90),
          e('Bench Press (Dumbbell)', 3, '8-12', 90),
          e('Lat Pulldown (Cable)', 3, '10-12', 90),
          e('Romanian Deadlift (Dumbbell)', 3, '10-12', 90),
          hold('Plank', 3, 30),
        ],
      },
      {
        title: 'Full Body B',
        exercises: [
          e('Leg Press (Machine)', 3, '10-12', 90),
          e('Overhead Press (Dumbbell)', 3, '8-12', 90),
          e('Seated Cable Row - V Grip (Cable)', 3, '10-12', 90),
          e('Glute Bridge', 3, '12-15', 60),
          e('Dead Bug', 3, 10, 45),
        ],
      },
    ],
  },
  {
    id: '0f1c1a00-0000-4000-8000-000000000002',
    title: 'Full Body 3x',
    description:
      'Three different full-body days, Monday, Wednesday and Friday. Each day leads with a heavy compound lift for strength, then moves to moderate-rep work for size. ' +
      'Add weight to the first lift whenever every set hits its reps.',
    goal: 'general',
    level: 'intermediate',
    daysPerWeek: 3,
    equipment: ['barbell', 'dumbbell', 'cable', 'bodyweight'],
    routines: [
      {
        title: 'Day A',
        exercises: [
          e('Squat (Barbell)', 3, 5, 180, { warmupSets: 2 }),
          e('Bench Press (Barbell)', 3, 5, 180, { warmupSets: 1 }),
          e('Bent Over Row (Barbell)', 3, '8-10', 120),
          e('Lateral Raise (Dumbbell)', 3, '12-15', 60),
          e('Hammer Curl (Dumbbell)', 2, '10-12', 60),
        ],
      },
      {
        title: 'Day B',
        exercises: [
          e('Deadlift (Barbell)', 3, 5, 180, { warmupSets: 2 }),
          e('Overhead Press (Barbell)', 3, '6-8', 150),
          e('Lat Pulldown (Cable)', 3, '8-12', 90),
          e('Bulgarian Split Squat', 3, '8-10', 90),
          e('Triceps Rope Pushdown', 2, '10-12', 60),
        ],
      },
      {
        title: 'Day C',
        exercises: [
          e('Front Squat', 3, '6-8', 150, { warmupSets: 1 }),
          e('Incline Bench Press (Dumbbell)', 3, '8-10', 120),
          e('Seated Cable Row - V Grip (Cable)', 3, '10-12', 90),
          e('Romanian Deadlift (Barbell)', 3, '8-10', 120),
          e('Face Pull', 3, '15-20', 60),
          e('Hanging Knee Raise', 3, '10-15', 60),
        ],
      },
    ],
  },
  {
    id: '0f1c1a00-0000-4000-8000-000000000003',
    title: 'Upper / Lower 4x',
    description:
      'Four days: Upper A, Lower A, rest, Upper B, Lower B. The A days are heavier (lower reps, longer rest), the B days are lighter with more volume. ' +
      'A good next step after a full-body plan.',
    goal: 'hypertrophy',
    level: 'intermediate',
    daysPerWeek: 4,
    equipment: GYM,
    routines: [
      {
        title: 'Upper A',
        exercises: [
          e('Bench Press (Barbell)', 4, '5-7', 180, { warmupSets: 2 }),
          e('Bent Over Row (Barbell)', 4, '6-8', 150),
          e('Seated Overhead Press (Dumbbell)', 3, '8-10', 120),
          e('Pull Up', 3, '6-10', 120),
          e('Skullcrusher (EZ Bar)', 3, '8-12', 75, { superset: 'A' }),
          e('EZ Bar Biceps Curl', 3, '8-12', 75, { superset: 'A' }),
        ],
      },
      {
        title: 'Lower A',
        exercises: [
          e('Squat (Barbell)', 4, '5-7', 180, { warmupSets: 2 }),
          e('Romanian Deadlift (Barbell)', 3, '6-8', 150),
          e('Leg Press (Machine)', 3, '10-12', 120),
          e('Lying Leg Curl (Machine)', 3, '10-12', 75),
          e('Standing Calf Raise (Machine)', 4, '8-12', 60),
        ],
      },
      {
        title: 'Upper B',
        exercises: [
          e('Incline Bench Press (Dumbbell)', 3, '8-12', 120),
          e('Lat Pulldown (Cable)', 3, '10-12', 90),
          e('Chest Supported Incline Row (Dumbbell)', 3, '10-12', 90),
          e('Cable Fly Crossovers', 3, '12-15', 60),
          e('Lateral Raise (Dumbbell)', 4, '12-20', 60),
          e('Triceps Rope Pushdown', 3, '12-15', 60, { superset: 'A' }),
          e('Incline Curl (Dumbbell)', 3, '10-12', 60, { superset: 'A' }),
        ],
      },
      {
        title: 'Lower B',
        exercises: [
          e('Deadlift (Barbell)', 3, '4-6', 180, { warmupSets: 2 }),
          e('Bulgarian Split Squat', 3, '8-12', 90),
          e('Leg Extension (Machine)', 3, '12-15', 60),
          e('Seated Leg Curl (Machine)', 3, '12-15', 60),
          e('Seated Calf Raise', 4, '12-15', 60),
          e('Cable Crunch', 3, '12-15', 60),
        ],
      },
    ],
  },
  {
    id: '0f1c1a00-0000-4000-8000-000000000004',
    title: 'Push / Pull / Legs',
    description:
      'The classic six-day split: Push, Pull, Legs, then again, then a rest day. Three days a week works too (one round) if you have less time. ' +
      'Each muscle gets hit twice a week with plenty of volume.',
    goal: 'hypertrophy',
    level: 'intermediate',
    daysPerWeek: 6,
    equipment: GYM,
    routines: [
      {
        title: 'Push',
        notes: 'Chest, shoulders and triceps.',
        exercises: [
          e('Bench Press (Barbell)', 4, '6-8', 150, { warmupSets: 2 }),
          e('Seated Overhead Press (Dumbbell)', 3, '8-10', 120),
          e('Incline Bench Press (Dumbbell)', 3, '8-12', 90),
          e('Lateral Raise (Cable)', 3, '12-15', 60),
          e('Triceps Rope Pushdown', 3, '10-12', 60),
          e('Overhead Triceps Extension (Cable)', 3, '10-12', 60),
        ],
      },
      {
        title: 'Pull',
        notes: 'Back, rear delts and biceps.',
        exercises: [
          e('Deadlift (Barbell)', 3, 5, 180, { warmupSets: 2 }),
          e('Pull Up', 3, '6-10', 120),
          e('Seated Cable Row - V Grip (Cable)', 3, '8-12', 90),
          e('Face Pull', 3, '15-20', 60),
          e('Bicep Curl (Barbell)', 3, '8-12', 60),
          e('Hammer Curl (Dumbbell)', 3, '10-12', 60),
        ],
      },
      {
        title: 'Legs',
        notes: 'Quads, hamstrings, glutes and calves.',
        exercises: [
          e('Squat (Barbell)', 4, '6-8', 180, { warmupSets: 2 }),
          e('Romanian Deadlift (Barbell)', 3, '8-10', 150),
          e('Leg Press (Machine)', 3, '10-12', 120),
          e('Lying Leg Curl (Machine)', 3, '10-12', 75),
          e('Leg Extension (Machine)', 3, '12-15', 60),
          e('Standing Calf Raise (Machine)', 4, '10-15', 60),
        ],
      },
    ],
  },
  {
    id: '0f1c1a00-0000-4000-8000-000000000005',
    title: 'Arnold Split',
    description:
      'Chest & Back, Shoulders & Arms, Legs, each twice a week with a rest day after. High volume with antagonist pairings (chest with back, biceps with triceps). ' +
      'Demanding: best once you have a year or more of steady training.',
    goal: 'hypertrophy',
    level: 'advanced',
    daysPerWeek: 6,
    equipment: GYM,
    routines: [
      {
        title: 'Chest & Back',
        exercises: [
          e('Bench Press (Barbell)', 4, '6-10', 150, { warmupSets: 2 }),
          e('Pull Up (Weighted)', 4, '6-10', 150),
          e('Incline Bench Press (Dumbbell)', 3, '8-12', 90, { superset: 'A' }),
          e('Bent Over Row (Barbell)', 3, '8-12', 90, { superset: 'A' }),
          e('Chest Fly (Dumbbell)', 3, '10-12', 75, { superset: 'B' }),
          e('Pullover (Dumbbell)', 3, '10-12', 75, { superset: 'B' }),
          e('Chest Dip', 3, '8-12', 75),
        ],
      },
      {
        title: 'Shoulders & Arms',
        exercises: [
          e('Seated Overhead Press (Barbell)', 4, '6-10', 150, { warmupSets: 1 }),
          e('Arnold Press (Dumbbell)', 3, '8-12', 90),
          e('Lateral Raise (Dumbbell)', 4, '12-15', 60),
          e('Rear Delt Reverse Fly (Dumbbell)', 3, '12-15', 60),
          e('Bicep Curl (Barbell)', 3, '8-12', 60, { superset: 'A' }),
          e('Close Grip Bench Press', 3, '8-12', 60, { superset: 'A' }),
          e('Incline Curl (Dumbbell)', 3, '10-12', 60, { superset: 'B' }),
          e('Overhead Triceps Extension (Dumbbell)', 3, '10-12', 60, { superset: 'B' }),
        ],
      },
      {
        title: 'Legs',
        exercises: [
          e('Squat (Barbell)', 4, '6-10', 180, { warmupSets: 2 }),
          e('Stiff Leg Deadlift', 3, '8-10', 150),
          e('Walking Lunge (Dumbbell)', 3, '10-12', 90, { notes: 'Reps per leg.' }),
          e('Leg Extension (Machine)', 3, '12-15', 60, { superset: 'A' }),
          e('Lying Leg Curl (Machine)', 3, '12-15', 60, { superset: 'A' }),
          e('Standing Calf Raise (Machine)', 5, '10-15', 60),
          e('Crunch', 3, '15-20', 45),
        ],
      },
    ],
  },
  {
    id: '0f1c1a00-0000-4000-8000-000000000006',
    title: 'Bro Split',
    description:
      'One muscle group a day, five days a week: Chest, Back, Shoulders, Legs, Arms. Lots of exercises per muscle and a full week to recover. ' +
      'Simple to follow and easy to fit around a Monday-to-Friday schedule.',
    goal: 'hypertrophy',
    level: 'intermediate',
    daysPerWeek: 5,
    equipment: GYM,
    routines: [
      {
        title: 'Chest',
        exercises: [
          e('Bench Press (Barbell)', 4, '6-10', 150, { warmupSets: 2 }),
          e('Incline Bench Press (Dumbbell)', 3, '8-12', 120),
          e('Chest Press (Machine)', 3, '10-12', 90),
          e('Cable Fly Crossovers', 3, '12-15', 60),
          e('Chest Dip', 3, '8-15', 90, { notes: 'Stop a rep or two short of failure.' }),
        ],
      },
      {
        title: 'Back',
        exercises: [
          e('Deadlift (Barbell)', 3, 5, 180, { warmupSets: 2 }),
          e('Lat Pulldown (Cable)', 3, '8-12', 90),
          e('Bent Over Row (Dumbbell)', 3, '8-12', 90),
          e('Seated Cable Row - V Grip (Cable)', 3, '10-12', 90),
          e('Straight Arm Lat Pulldown (Cable)', 3, '12-15', 60),
          e('Shrug (Dumbbell)', 3, '10-15', 60),
        ],
      },
      {
        title: 'Shoulders',
        exercises: [
          e('Overhead Press (Barbell)', 4, '6-8', 150, { warmupSets: 1 }),
          e('Seated Overhead Press (Dumbbell)', 3, '8-12', 90),
          e('Lateral Raise (Dumbbell)', 4, '12-15', 60),
          e('Lateral Raise (Cable)', 3, '12-15', 60),
          e('Rear Delt Reverse Fly (Machine)', 3, '12-15', 60),
          e('Face Pull', 3, '15-20', 60),
        ],
      },
      {
        title: 'Legs',
        exercises: [
          e('Squat (Barbell)', 4, '6-8', 180, { warmupSets: 2 }),
          e('Leg Press (Machine)', 3, '10-12', 120),
          e('Romanian Deadlift (Barbell)', 3, '8-10', 150),
          e('Leg Extension (Machine)', 3, '12-15', 60),
          e('Seated Leg Curl (Machine)', 3, '12-15', 60),
          e('Standing Calf Raise (Machine)', 4, '10-15', 60),
        ],
      },
      {
        title: 'Arms',
        exercises: [
          e('Close Grip Bench Press', 3, '6-10', 120),
          e('Bicep Curl (Barbell)', 3, '8-12', 75),
          e('Skullcrusher (EZ Bar)', 3, '8-12', 75, { superset: 'A' }),
          e('Incline Curl (Dumbbell)', 3, '10-12', 75, { superset: 'A' }),
          e('Triceps Rope Pushdown', 3, '12-15', 60, { superset: 'B' }),
          e('Hammer Curl (Dumbbell)', 3, '10-12', 60, { superset: 'B' }),
          e('Wrist Curl (Dumbbell)', 2, '15-20', 45),
        ],
      },
    ],
  },
];

/** The stored pack: read through readPack like any import, with each exercise's library id. */
export function officialPack(p: OfficialPack, library: Exercise[]): { pack: Pack; missing: string[] } {
  const ids = new Map(library.filter((x) => !x.custom).map((x) => [x.name, x.id]));
  const missing: string[] = [];
  const routines = p.routines.map((r) => ({
    ...r,
    exercises: r.exercises.map((x) => {
      const id = ids.get(x.exercise);
      if (!id) missing.push(x.exercise);
      return { ...x, ...(id ? { id } : {}) };
    }),
  }));
  const { pack } = readPack({ format: 'ironwood-pack', version: 1, title: p.title, description: p.description, goal: p.goal, level: p.level, daysPerWeek: p.daysPerWeek, equipment: p.equipment, routines });
  return { pack, missing };
}
