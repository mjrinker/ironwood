import { BUILTIN_EXERCISES } from '../data/exercises';
import { db, uid } from '../db';
import type { Exercise, ExerciseType, SetType, Workout, WorkoutExercise, WSet } from '../types';
import { KG_PER_LB, KM_PER_MI } from './format';

export function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

const esc = (v: unknown) => {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function hevyDate(ts: number) {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()}, ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** "29 Oct 2024, 18:04" (Hevy) or anything Date can parse. Local time. */
export function parseHevyDate(s: string): number | null {
  const m = s.trim().match(/^(\d{1,2}) (\w{3})\w* (\d{4}),? (\d{1,2}):(\d{2})/);
  if (m) {
    const mon = MON.findIndex((x) => x.toLowerCase() === m[2].slice(0, 3).toLowerCase());
    if (mon >= 0) return new Date(Number(m[3]), mon, Number(m[1]), Number(m[4]), Number(m[5])).getTime();
  }
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : t;
}

const TYPE_OUT: Record<SetType, string> = { normal: 'normal', warmup: 'warmup', drop: 'dropset', failure: 'failure' };
const TYPE_IN: Record<string, SetType> = { normal: 'normal', warmup: 'warmup', dropset: 'drop', drop: 'drop', failure: 'failure' };

/** Same column layout as Hevy's export, so the file works in either direction. */
export function workoutsToCSV(workouts: Workout[], exMap: Map<string, Exercise>) {
  const head = ['title', 'start_time', 'end_time', 'description', 'exercise_title', 'superset_id', 'exercise_notes', 'set_index', 'set_type', 'weight_kg', 'reps', 'distance_km', 'duration_seconds', 'rpe'];
  const lines = [head.join(',')];
  for (const w of [...workouts].sort((a, b) => b.start - a.start))
    for (const we of w.exercises)
      we.sets.forEach((s, i) =>
        lines.push(
          [
            w.name,
            hevyDate(w.start),
            hevyDate(w.end),
            w.notes,
            exMap.get(we.exerciseId)?.name ?? we.exerciseId,
            we.supersetId ?? '',
            we.notes,
            i,
            TYPE_OUT[s.type],
            s.weight != null ? Math.round(s.weight * 100) / 100 : '',
            s.reps ?? '',
            s.distance ?? '',
            s.duration ?? '',
            s.rpe ?? '',
          ]
            .map(esc)
            .join(','),
        ),
      );
  return lines.join('\n');
}

export interface ImportResult {
  workouts: number;
  skipped: number;
  newExercises: number;
}

/** Import a Hevy (or Ironwood) workouts CSV. Existing workouts with the same start time + title are skipped. */
export async function importWorkoutsCSV(text: string): Promise<ImportResult> {
  const rows = parseCSV(text.replace(/^﻿/, ''));
  if (rows.length < 2) throw new Error('That file has no rows.');
  const h = rows[0].map((c) => c.trim().toLowerCase());
  const col = (name: string) => h.indexOf(name);
  const need = ['title', 'start_time', 'exercise_title'];
  for (const n of need) if (col(n) < 0) throw new Error(`Missing column "${n}". Is this a workouts CSV export?`);

  const lbs = col('weight_lbs') >= 0 && col('weight_kg') < 0;
  const miles = col('distance_miles') >= 0 && col('distance_km') < 0;
  const get = (r: string[], n: string) => (col(n) >= 0 ? (r[col(n)] ?? '').trim() : '');
  const num = (s: string) => (s === '' ? undefined : Number(s));

  const custom = await db.exercises.toArray();
  const byName = new Map<string, Exercise>();
  for (const e of [...BUILTIN_EXERCISES, ...custom]) byName.set(e.name.toLowerCase(), e);
  const created: Exercise[] = [];

  const existing = await db.workouts.toArray();
  const existingKeys = new Set(existing.map((w) => `${Math.floor(w.start / 60000)}|${w.name}`));

  const groups = new Map<string, string[][]>();
  for (const r of rows.slice(1)) {
    const k = `${get(r, 'title')}|${get(r, 'start_time')}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }

  const out: Workout[] = [];
  let skipped = 0;
  for (const rs of groups.values()) {
    const first = rs[0];
    const start = parseHevyDate(get(first, 'start_time'));
    if (start == null) {
      skipped++;
      continue;
    }
    const end = parseHevyDate(get(first, 'end_time')) ?? start + 3600000;
    const name = get(first, 'title') || 'Workout';
    if (existingKeys.has(`${Math.floor(start / 60000)}|${name}`)) {
      skipped++;
      continue;
    }
    const exercises: WorkoutExercise[] = [];
    let cur: WorkoutExercise | null = null;
    let curTitle = '';
    for (const r of rs) {
      const title = get(r, 'exercise_title');
      const setIndex = num(get(r, 'set_index'));
      if (!cur || title !== curTitle || setIndex === 0) {
        let ex = byName.get(title.toLowerCase());
        if (!ex) {
          const hasDist = get(r, 'distance_km') || get(r, 'distance_miles');
          const hasDur = get(r, 'duration_seconds');
          const hasW = get(r, 'weight_kg') || get(r, 'weight_lbs');
          const type: ExerciseType = hasDist ? 'distance_duration' : hasDur && !hasW ? 'duration' : hasW ? 'weight_reps' : 'reps_only';
          ex = { id: 'c-' + uid(), name: title, type, equipment: 'other', primary: 'other', secondary: [], custom: true };
          byName.set(title.toLowerCase(), ex);
          created.push(ex);
        }
        const ss = get(r, 'superset_id');
        cur = { id: uid(), exerciseId: ex.id, notes: get(r, 'exercise_notes'), restSec: 90, supersetId: ss === '' ? null : Number(ss), sets: [] };
        curTitle = title;
        exercises.push(cur);
      }
      const w = num(get(r, lbs ? 'weight_lbs' : 'weight_kg'));
      const d = num(get(r, miles ? 'distance_miles' : 'distance_km'));
      const set: WSet = {
        id: uid(),
        type: TYPE_IN[get(r, 'set_type').toLowerCase()] ?? 'normal',
        weight: w == null ? undefined : lbs ? w * KG_PER_LB : w,
        reps: num(get(r, 'reps')),
        distance: d == null ? undefined : miles ? d * KM_PER_MI : d,
        duration: num(get(r, 'duration_seconds')),
        rpe: num(get(r, 'rpe')),
        done: true,
      };
      cur.sets.push(set);
    }
    out.push({ id: uid(), name, notes: get(first, 'description'), start, end, routineId: null, exercises, exerciseIds: [...new Set(exercises.map((e) => e.exerciseId))] });
  }

  await db.transaction('rw', db.workouts, db.exercises, async () => {
    if (created.length) await db.exercises.bulkPut(created);
    await db.workouts.bulkPut(out);
  });
  return { workouts: out.length, skipped, newExercises: created.length };
}

export async function exportBackup() {
  const [workouts, routines, folders, exercises, measurements, gyms, supplements] = await Promise.all([
    db.workouts.toArray(),
    db.routines.toArray(),
    db.folders.toArray(),
    db.exercises.filter((e) => !!e.custom).toArray(),
    db.measurements.toArray(),
    db.gyms.toArray(),
    db.supplements.toArray(),
  ]);
  return JSON.stringify({ app: 'ironwood', version: 1, exportedAt: new Date().toISOString(), workouts, routines, folders, exercises, measurements, gyms, supplements });
}

export async function importBackup(text: string) {
  const data = JSON.parse(text);
  if (data.app !== 'ironwood') throw new Error("That isn't an Ironwood backup file.");
  // Drop sync bookkeeping so restored rows count as new local changes and get uploaded.
  const clean = <T,>(rows: T[] | undefined) => (rows ?? []).map((r) => {
    const { dirty: _d, syncedAt: _s, ...rest } = r as Record<string, unknown>;
    return rest as T;
  });
  await db.transaction('rw', [db.workouts, db.routines, db.folders, db.exercises, db.measurements, db.gyms, db.supplements], async () => {
    await db.workouts.bulkPut(clean(data.workouts));
    await db.routines.bulkPut(clean(data.routines));
    await db.folders.bulkPut(clean(data.folders));
    await db.exercises.bulkPut(clean<Exercise>(data.exercises).filter((e) => e.custom));
    await db.measurements.bulkPut(clean(data.measurements));
    await db.gyms.bulkPut(clean(data.gyms));
    await db.supplements.bulkPut(clean(data.supplements));
  });
  return (data.workouts ?? []).length as number;
}

export function download(name: string, text: string, type: string) {
  const blob = new Blob([text], { type });
  const file = new File([blob], name, { type });
  // On iOS the share sheet is the only sane way to get a file out of a standalone PWA.
  if (navigator.canShare?.({ files: [file] })) {
    navigator.share({ files: [file] }).catch(() => {});
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
