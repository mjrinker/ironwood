import { db } from '../db';
import type { Settings } from '../store/settings';
import type { Exercise, MeasureKey, Measurement, Workout } from '../types';
import { KG_PER_LB, CM_PER_IN } from './format';
import { fmtSet } from './setfmt';
import { healthNutrients, healthTotals, intakeByTiming } from './intake';
import { workoutSetCount, workoutVolume } from './stats';

/*
 * A PWA can't write to HealthKit. What it *can* do is open a Shortcuts URL,
 * which runs a shortcut the user built once, handing it JSON as text input.
 * The shortcut parses that and uses the Health actions.
 */

function localStamp(ts: number) {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export async function latestBodyweightKg(settings: Pick<Settings, 'bodyweightKg'>): Promise<number | null> {
  const ms = await db.measurements.orderBy('date').reverse().toArray();
  const m = ms.find((x) => x.values.weight != null);
  return m?.values.weight ?? settings.bodyweightKg ?? null;
}

/** Rough estimate: resistance training ≈ 5 METs. Good enough for a ring, not a lab. */
export function estimateCalories(durationSec: number, bodyweightKg: number | null) {
  if (!bodyweightKg) return null;
  return Math.round(5 * bodyweightKg * (durationSec / 3600));
}

export async function workoutPayload(w: Workout, exMap: Map<string, Exercise>, settings: Settings) {
  const dur = Math.round((w.end - w.start) / 1000);
  const bw = await latestBodyweightKg(settings);
  const volume = workoutVolume(w, exMap);
  const lines = w.exercises.map((we) => {
    const ex = exMap.get(we.exerciseId);
    const sets = we.sets.filter((s) => s.done).map((s) => (ex ? fmtSet(s, ex.type, settings) : ''));
    return `${ex?.name ?? 'Exercise'}: ${sets.join(', ')}`;
  });
  return {
    kind: 'workout',
    name: w.name,
    start: localStamp(w.start),
    end: localStamp(w.end),
    startISO: new Date(w.start).toISOString(),
    endISO: new Date(w.end).toISOString(),
    durationMinutes: Math.round(dur / 60),
    durationSeconds: dur,
    calories: estimateCalories(dur, bw),
    sets: workoutSetCount(w),
    volumeKg: Math.round(volume),
    volumeLb: Math.round(volume / KG_PER_LB),
    summary: lines.join('\n'),
    // Supplements and water: one entry per Health sample, naming its type, so the Shortcut logs
    // them all with one Log Health Sample in a loop (new nutrients need no Shortcut changes).
    nutrients: healthNutrients(w.intake, w.start, w.end).map(({ at, ...x }) => ({ ...x, date: localStamp(at), dateISO: new Date(at).toISOString() })),
    // Older layouts, for Shortcuts set up before: one entry per timing (before, during, after) to
    // loop over: when to log it (15 min before the start, the middle, the end) and its totals.
    intakeTimes: intakeByTiming(w.intake, w.start, w.end).map(({ at, ...x }) => ({ ...x, date: localStamp(at), dateISO: new Date(at).toISOString() })),
    // The whole workout's totals at the end, as before, for Shortcuts set up that way.
    intakeDate: localStamp(w.end),
    ...healthTotals(w.intake),
  };
}

/** Measurements Apple Health has a type for (the rest are sent too, for notes or other apps). */
export const HEALTH_KEYS: MeasureKey[] = ['weight', 'bodyFat', 'leanMass', 'waist'];
/** Lengths, by the name they're sent under (neckCm / neckIn …). */
const LENGTHS: MeasureKey[] = ['neck', 'shoulders', 'chest', 'leftBicep', 'rightBicep', 'leftForearm', 'rightForearm', 'abdomen', 'waist', 'hips', 'leftThigh', 'rightThigh', 'leftCalf', 'rightCalf'];
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Lean body mass in kg: as logged, or else worked out from weight and body fat measured together. */
export function leanMassOf(v: Measurement['values']): { kg: number; estimated: boolean } | null {
  if (v.leanMass != null) return { kg: v.leanMass, estimated: false };
  if (v.weight != null && v.bodyFat != null) return { kg: v.weight * (1 - v.bodyFat / 100), estimated: true };
  return null;
}

export function measurementPayload(m: Measurement) {
  const v = m.values;
  const lean = leanMassOf(v);
  return {
    kind: 'measurement',
    date: localStamp(m.date),
    dateISO: new Date(m.date).toISOString(),
    weightKg: v.weight ?? null,
    weightLb: v.weight != null ? r1(v.weight / KG_PER_LB) : null,
    bodyFatPercent: v.bodyFat ?? null,
    leanBodyMassKg: lean ? r1(lean.kg) : null,
    leanBodyMassLb: lean ? r1(lean.kg / KG_PER_LB) : null,
    leanBodyMassEstimated: lean?.estimated ?? false,
    ...Object.fromEntries(LENGTHS.flatMap((k) => [[`${k}Cm`, v[k] ?? null], [`${k}In`, v[k] != null ? r1(v[k]! / CM_PER_IN) : null]])),
  };
}

export function shortcutUrl(name: string, payload: unknown) {
  return `shortcuts://run-shortcut?name=${encodeURIComponent(name)}&input=text&text=${encodeURIComponent(JSON.stringify(payload))}`;
}

export function runShortcut(name: string, payload: unknown) {
  window.location.href = shortcutUrl(name, payload);
}

export async function syncWorkoutToHealth(w: Workout, exMap: Map<string, Exercise>, settings: Settings) {
  const payload = await workoutPayload(w, exMap, settings);
  await db.workouts.update(w.id, { healthSyncedAt: Date.now() });
  runShortcut(settings.healthWorkoutShortcut, payload);
}

export const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
