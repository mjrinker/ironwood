// @ts-check
// The Ironwood GraphQL schema. Served as text at /api/graphql?sdl.

export const typeDefs = /* GraphQL */ `
"""
An ISO 8601 date and time, e.g. 2026-12-09T17:30:00Z.
"""
scalar DateTime

"""
A calendar date, e.g. 2026-12-09.
"""
scalar Date

type Query {
  "The owner of the API key."
  me: User!

  "Your workouts, newest first. Narrow them with \`filter\`."
  workouts(page: Int = 1, pageSize: Int = 10, filter: WorkoutFilter): WorkoutPage!
  workout(id: ID!): Workout
  workoutCount(filter: WorkoutFilter): Int!
  """
  Workouts changed or deleted after \`since\`, most recent change first.
  Keep a copy in sync by storing the time of your last call and passing it next time.
  """
  workoutEvents(since: DateTime!, page: Int = 1, pageSize: Int = 10): WorkoutEventPage!

  "Your routines, in the order the app shows them."
  routines(page: Int = 1, pageSize: Int = 10, filter: RoutineFilter): RoutinePage!
  routine(id: ID!): Routine

  routineFolders(page: Int = 1, pageSize: Int = 10, filter: RoutineFolderFilter): RoutineFolderPage!
  routineFolder(id: ID!): RoutineFolder

  "The built-in exercise library plus your custom exercises, by name."
  exercises(page: Int = 1, pageSize: Int = 10, filter: ExerciseFilter): ExercisePage!
  exercise(id: ID!): Exercise

  "Your gyms, in the order the app shows them."
  gyms(page: Int = 1, pageSize: Int = 10, filter: GymFilter): GymPage!
  gym(id: ID!): Gym

  "Your body measurements, newest first."
  bodyMeasurements(page: Int = 1, pageSize: Int = 10, filter: BodyMeasurementFilter): BodyMeasurementPage!
  bodyMeasurement(id: ID!): BodyMeasurement
}

type Mutation {
  createWorkout(input: WorkoutInput!): Workout!
  "Replaces the workout: exercises and sets not in \`input\` are removed."
  updateWorkout(id: ID!, input: WorkoutInput!): Workout!
  deleteWorkout(id: ID!): Boolean!

  createRoutine(input: RoutineInput!): Routine!
  "Replaces the routine: exercises and sets not in \`input\` are removed."
  updateRoutine(id: ID!, input: RoutineInput!): Routine!
  deleteRoutine(id: ID!): Boolean!

  createRoutineFolder(input: RoutineFolderInput!): RoutineFolder!
  updateRoutineFolder(id: ID!, input: RoutineFolderInput!): RoutineFolder!
  "Deletes the folder. Its routines stay, unfiled."
  deleteRoutineFolder(id: ID!): Boolean!

  createExercise(input: ExerciseInput!): Exercise!
  "Only your custom exercises can be changed."
  updateExercise(id: ID!, input: ExerciseInput!): Exercise!

  "\`title\` is required; anything else left out gets the app's defaults for \`unit\`."
  createGym(input: GymInput!): Gym!
  "Fields left out of \`input\` keep their current values; lists you send replace the whole list."
  updateGym(id: ID!, input: GymInput!): Gym!
  deleteGym(id: ID!): Boolean!

  createBodyMeasurement(input: BodyMeasurementInput!): BodyMeasurement!
  "Replaces the measurement: values not in \`input\` are cleared."
  updateBodyMeasurement(id: ID!, input: BodyMeasurementInput!): BodyMeasurement!
  deleteBodyMeasurement(id: ID!): Boolean!
}

type User {
  id: ID!
  name: String!
  createdAt: DateTime!
}

# ---------------------------------------------------------------- workouts

type Workout {
  id: ID!
  title: String!
  description: String!
  startTime: DateTime!
  endTime: DateTime!
  durationSeconds: Int!
  "The routine this workout was started from, if it still exists."
  routine: Routine
  routineId: ID
  "The program week this workout was for, when started from a program."
  programWeek: Int
  exercises: [WorkoutExercise!]!
  "Total weight × reps over completed sets, in kilograms. Warm-up sets are excluded."
  volumeKg: Float!
  setCount: Int!
  createdAt: DateTime!
  updatedAt: DateTime!
}

type WorkoutExercise {
  index: Int!
  exercise: Exercise!
  notes: String!
  "Exercises sharing a superset id are done back to back."
  supersetId: Int
  restSeconds: Int!
  sets: [ExerciseSet!]!
}

type ExerciseSet {
  index: Int!
  type: SetType!
  weightKg: Float
  reps: Int
  distanceMeters: Float
  durationSeconds: Int
  "Rate of perceived exertion, 1–10."
  rpe: Float
  "Rest after this set, in place of the exercise's restSeconds. Null means the exercise's rest."
  restSeconds: Int
  "Workouts: reps done in each myo-rep mini-set after this set (or the extra reps, as one entry)."
  myoReps: [Int!]
  "Routines: top of the rep range; reps is the bottom."
  repsMax: Int
  "Routines: how this set's weight is chosen. Null means the fixed weightKg."
  load: SetLoad
  "Routines: myo-reps to do after this set."
  myo: MyoTarget
}

"""
SAME, PERCENT and DELTA_KG follow the weight of the set before (PERCENT +50 means 1.5×; DELTA_KG is a
change in kg); the app rounds to the user's equipment steps. RPE and RIR are effort targets
(RIR: reps left in reserve).
"""
type SetLoad {
  mode: LoadMode!
  "Percent change, kg change, RPE (1–10) or reps in reserve (0–10). Null for SAME."
  value: Float
}

enum LoadMode {
  SAME
  PERCENT
  DELTA_KG
  RPE
  RIR
}

type MyoTarget {
  kind: MyoKind!
  "Number of mini-sets, or the number of extra reps for EXTRA_REPS."
  count: Int!
  "Target reps in each mini-set."
  reps: Int
}

enum MyoKind {
  "Short mini-sets after the main set, ~15 s rest each."
  MINI_SETS
  "A few extra reps after a short pause."
  EXTRA_REPS
}

enum SetType {
  NORMAL
  WARMUP
  DROPSET
  FAILURE
}

type WorkoutPage {
  page: Int!
  pageCount: Int!
  totalCount: Int!
  items: [Workout!]!
}

enum WorkoutEventType {
  UPDATED
  DELETED
}

type WorkoutEvent {
  type: WorkoutEventType!
  id: ID!
  "Set when type is UPDATED."
  workout: Workout
  "Set when type is DELETED."
  deletedAt: DateTime
}

type WorkoutEventPage {
  page: Int!
  pageCount: Int!
  totalCount: Int!
  items: [WorkoutEvent!]!
}

input WorkoutInput {
  title: String
  description: String
  startTime: DateTime!
  "Defaults to startTime."
  endTime: DateTime
  routineId: ID
  "The program week this workout is for (1–104)."
  programWeek: Int
  exercises: [ExerciseEntryInput!]
}

input ExerciseEntryInput {
  "An id from \`exercises\`, e.g. bench-press-barbell."
  exerciseId: ID!
  notes: String
  supersetId: Int
  restSeconds: Int
  sets: [ExerciseSetInput!]
}

input ExerciseSetInput {
  type: SetType = NORMAL
  weightKg: Float
  reps: Int
  distanceMeters: Float
  durationSeconds: Int
  rpe: Float
  "Rest after this set in seconds (0–3600), in place of the exercise's restSeconds."
  restSeconds: Int
  "Workouts only: reps done in each myo-rep mini-set (at most 20)."
  myoReps: [Int!]
  "Routines only: top of the rep range (reps is the bottom); at least reps."
  repsMax: Int
  "Routines only: how this set's weight is chosen."
  load: SetLoadInput
  "Routines only: myo-reps to do after this set."
  myo: MyoTargetInput
}

input SetLoadInput {
  mode: LoadMode!
  "PERCENT −95 to 500, DELTA_KG −500 to 500, RPE 1–10, RIR 0–10. Leave out for SAME."
  value: Float
}

input MyoTargetInput {
  kind: MyoKind!
  "1–20."
  count: Int!
  "MINI_SETS only: target reps in each, 1–100."
  reps: Int
}

# ---------------------------------------------------------------- routines

type Routine {
  id: ID!
  title: String!
  notes: String!
  folder: RoutineFolder
  folderId: ID
  "Position in the app's list."
  index: Int!
  """
  Progressive overload: when every working set reached the top of its rep range (reps..repsMax)
  last time, the app raises the weight a step; when every one fell short, it lowers it. A program
  folder's \`progression\` turns it on for all its routines.
  """
  progression: Boolean!
  "In a program: the week this routine starts on next (each routine moves on by itself). Null: the folder's currentWeek."
  currentWeek: Int
  """
  Sets here are targets. Without \`week\`, the routine's usual list (week 1 of a program);
  with it, the list for that program week.
  """
  exercises(week: Int): [WorkoutExercise!]!
  "In a program: the weeks that use a different list from the usual one."
  weekChanges: [RoutineWeekChange!]!
  createdAt: DateTime!
  updatedAt: DateTime!
}

type RoutineWeekChange {
  fromWeek: Int!
  toWeek: Int!
  exercises: [WorkoutExercise!]!
}

type RoutinePage {
  page: Int!
  pageCount: Int!
  totalCount: Int!
  items: [Routine!]!
}

"""
\`exercises\` replaces the routine's usual list. Changes for particular program weeks are
kept; edit those in the app.
"""
input RoutineInput {
  title: String!
  notes: String
  folderId: ID
  index: Int
  "Leave out to keep the current setting."
  progression: Boolean
  exercises: [ExerciseEntryInput!]
}

"""
A folder of routines. A program is a folder with a number of weeks: its routines can change
from week to week, and the app keeps track of the current week.
"""
type RoutineFolder {
  id: ID!
  title: String!
  index: Int!
  "Set for programs: how many weeks it runs."
  weeks: Int
  "Set for programs: the week the app is on."
  currentWeek: Int
  "When the folder was archived in the app; null if it isn't."
  archivedAt: DateTime
  "Programs: progressive overload for every routine in it."
  progression: Boolean!
  createdAt: DateTime!
  updatedAt: DateTime!
}

type RoutineFolderPage {
  page: Int!
  pageCount: Int!
  totalCount: Int!
  items: [RoutineFolder!]!
}

input RoutineFolderInput {
  title: String!
  index: Int
}

# ---------------------------------------------------------------- gyms

"""
What a gym has, so weights round to what you can actually load there: how its dumbbells and
other equipment go up, its bar and plates, and its machines. Every weight in a gym is in the
gym's own \`unit\`, not in kilograms like the rest of the API.
"""
type Gym {
  id: ID!
  title: String!
  index: Int!
  unit: GymUnit!
  barWeight: Float!
  "Plate sizes, heaviest first."
  plates: [GymPlate!]!
  "Steps for equipment set up at this gym. Equipment not listed goes up in one even step."
  weightSteps: [GymWeightSteps!]!
  machines: [GymMachine!]!
  "Which machine each exercise uses at this gym."
  exerciseMachines: [GymExerciseMachine!]!
  createdAt: DateTime!
  updatedAt: DateTime!
}

enum GymUnit {
  KG
  LB
}

type GymPlate {
  size: Float!
  "Pairs available; null means plenty."
  pairs: Int
}

"Equipment with its own weight steps (barbells use the bar and plates instead)."
enum GymEquipment {
  DUMBBELL
  KETTLEBELL
  MACHINE
  CABLE
  "Plates held on their own: plate raises, carries."
  PLATE
  OTHER
}

type GymWeightSteps {
  equipment: GymEquipment!
  steps: GymSteps!
}

"""
Every weight you can pick: from \`min\` to \`max\`, going up by each tier's \`step\` until its
\`upTo\`. Dumbbells that go 5, 7.5 … 30, then 35 … 150 are
{ min: 5, max: 150, tiers: [{ step: 2.5, upTo: 30 }, { step: 5 }] }.
"""
type GymSteps {
  min: Float!
  "null: no limit."
  max: Float
  tiers: [GymStepTier!]!
}

type GymStepTier {
  step: Float!
  "This step applies below this weight; null on the last tier."
  upTo: Float
}

enum GymMachineKind {
  "Plates on a sled, arm or bar with a starting weight."
  PLATE_LOADED
  "A pin-selected weight stack."
  STACK
}

type GymMachine {
  id: ID!
  title: String!
  kind: GymMachineKind!
  "Plate-loaded: what it weighs empty. It counts toward the weight you log."
  startingWeight: Float
  "Plate-loaded: 2 when plates go on both sides, 1 for one side or a single peg."
  sides: Int
  "Plate-loaded: the most it takes, when limited."
  maxWeight: Float
  "Stack: its steps."
  steps: GymSteps
}

type GymExerciseMachine {
  exerciseId: ID!
  machineId: ID!
}

type GymPage {
  page: Int!
  pageCount: Int!
  totalCount: Int!
  items: [Gym!]!
}

input GymInput {
  title: String
  index: Int
  "Changing it keeps the numbers as they are; send new ones to match."
  unit: GymUnit
  barWeight: Float
  plates: [GymPlateInput!]
  weightSteps: [GymWeightStepsInput!]
  "Give a machine's id to keep it (and the exercises using it); leave it out for a new one."
  machines: [GymMachineInput!]
  exerciseMachines: [GymExerciseMachineInput!]
}

input GymPlateInput {
  size: Float!
  pairs: Int
}

input GymWeightStepsInput {
  equipment: GymEquipment!
  steps: GymStepsInput!
}

input GymStepsInput {
  min: Float!
  max: Float
  tiers: [GymStepTierInput!]!
}

input GymStepTierInput {
  step: Float!
  upTo: Float
}

input GymMachineInput {
  id: ID
  title: String!
  kind: GymMachineKind!
  startingWeight: Float
  sides: Int
  maxWeight: Float
  "Stack machines: required."
  steps: GymStepsInput
}

input GymExerciseMachineInput {
  exerciseId: ID!
  "One of the gym's machines."
  machineId: ID!
}

# ---------------------------------------------------------------- exercises

type Exercise {
  "Built-in exercises have readable ids like bench-press-barbell; custom ones are UUIDs."
  id: ID!
  title: String!
  type: ExerciseType!
  equipment: Equipment!
  primaryMuscleGroup: MuscleGroup!
  secondaryMuscleGroups: [MuscleGroup!]!
  isCustom: Boolean!
}

enum ExerciseType {
  WEIGHT_REPS
  REPS_ONLY
  WEIGHTED_BODYWEIGHT
  ASSISTED_BODYWEIGHT
  DURATION
  WEIGHT_DURATION
  DISTANCE_DURATION
  WEIGHT_DISTANCE
}

enum Equipment {
  NONE
  BARBELL
  DUMBBELL
  KETTLEBELL
  MACHINE
  CABLE
  PLATE
  BAND
  SUSPENSION
  OTHER
}

enum MuscleGroup {
  ABDOMINALS
  ABDUCTORS
  ADDUCTORS
  BICEPS
  CALVES
  CARDIO
  CHEST
  FOREARMS
  FULL_BODY
  GLUTES
  HAMSTRINGS
  LATS
  LOWER_BACK
  NECK
  QUADRICEPS
  SHOULDERS
  TRAPS
  TRICEPS
  UPPER_BACK
  OTHER
}

type ExercisePage {
  page: Int!
  pageCount: Int!
  totalCount: Int!
  items: [Exercise!]!
}

input ExerciseInput {
  title: String!
  type: ExerciseType = WEIGHT_REPS
  equipment: Equipment = NONE
  primaryMuscleGroup: MuscleGroup = OTHER
  secondaryMuscleGroups: [MuscleGroup!] = []
}

# ---------------------------------------------------------------- measurements

type BodyMeasurement {
  id: ID!
  date: Date!
  measuredAt: DateTime!
  weightKg: Float
  bodyFatPercent: Float
  leanBodyMassKg: Float
  neckCm: Float
  shouldersCm: Float
  chestCm: Float
  leftBicepCm: Float
  rightBicepCm: Float
  leftForearmCm: Float
  rightForearmCm: Float
  abdomenCm: Float
  waistCm: Float
  hipsCm: Float
  leftThighCm: Float
  rightThighCm: Float
  leftCalfCm: Float
  rightCalfCm: Float
  createdAt: DateTime!
  updatedAt: DateTime!
}

type BodyMeasurementPage {
  page: Int!
  pageCount: Int!
  totalCount: Int!
  items: [BodyMeasurement!]!
}

input BodyMeasurementInput {
  "Give either measuredAt or date. Defaults to now."
  measuredAt: DateTime
  date: Date
  weightKg: Float
  bodyFatPercent: Float
  leanBodyMassKg: Float
  neckCm: Float
  shouldersCm: Float
  chestCm: Float
  leftBicepCm: Float
  rightBicepCm: Float
  leftForearmCm: Float
  rightForearmCm: Float
  abdomenCm: Float
  waistCm: Float
  hipsCm: Float
  leftThighCm: Float
  rightThighCm: Float
  leftCalfCm: Float
  rightCalfCm: Float
}

# ---------------------------------------------------------------- filters
# Every field is optional; give several and an item must match all of them.
# Text searches ignore case and match anywhere in the text.

input WorkoutFilter {
  "Matches the title, the description, or any exercise's notes."
  search: String
  "Started at or after this time."
  fromDate: DateTime
  "Started before this time."
  beforeDate: DateTime
  "Started from this routine."
  routineId: ID
  "Includes this exercise."
  exerciseId: ID
}

input RoutineFilter {
  "Matches the title or notes."
  search: String
  "In this folder."
  folderId: ID
  "Only routines in no folder."
  unfiled: Boolean
}

input RoutineFolderFilter {
  "Matches the title."
  search: String
  "true: only archived folders; false: only folders in use. Leave out for both."
  archived: Boolean
}

input ExerciseFilter {
  "Matches the title."
  search: String
  type: ExerciseType
  equipment: Equipment
  "Matches the primary or a secondary muscle group."
  muscleGroup: MuscleGroup
  "true for only your custom exercises, false for only the built-in library."
  isCustom: Boolean
}

input GymFilter {
  "Matches the title."
  search: String
}

input BodyMeasurementFilter {
  "Measured at or after this time."
  fromDate: DateTime
  "Measured before this time."
  beforeDate: DateTime
}
`;
