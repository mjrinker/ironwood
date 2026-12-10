// Turn a folder of one-routine-per-day routines ("Day 12 (Upper 2)", "Week 3 - Push", "W2D1 Legs")
// into a program: one routine per distinct day of the split, with week changes where the exercises
// differ from week to week.

import type { Folder, Routine, Workout, WorkoutExercise } from '../types';
import { compress, MAX_WEEKS, weekComplete } from './program.ts';

export interface ParsedTitle {
  week: number;
  /** Order within the week, for sorting the program's routines. */
  slot: number;
  label: string;
}

const SEP = /^[\s\-–—:|,·.()[\]]+|[\s\-–—:|,·.()[\]]+$/g;

/** Week and routine name from a title, or null if it has no week or day number. */
export function parseTitle(title: string, daysPerWeek = 7): ParsedTitle | null {
  let week: number | null = null;
  let slot = 0;
  let rest = title;
  const wd = /\bW(?:k|eek)?\s*(\d+)\s*[-/,. ]?\s*D(?:ay)?\s*(\d+)\b/i.exec(title);
  if (wd) {
    week = Number(wd[1]);
    slot = Number(wd[2]);
    rest = title.replace(wd[0], ' ');
  } else {
    const w = /\bweek\s*(\d+)\b/i.exec(title);
    const d = /\bday\s*(\d+)\b/i.exec(title);
    if (w) {
      week = Number(w[1]);
      rest = rest.replace(w[0], ' ');
      if (d) {
        slot = Number(d[1]);
        rest = rest.replace(d[0], ' ');
      }
    } else if (d) {
      const day = Number(d[1]);
      week = Math.ceil(day / daysPerWeek);
      slot = ((day - 1) % daysPerWeek) + 1;
      rest = rest.replace(d[0], ' ');
    }
  }
  if (week == null || week < 1) return null;
  // Any other day numbers ("Upper 1 (Day8/W2D1)") go too, then brackets left empty.
  rest = rest.replace(/\bday\s*\d+\b/gi, ' ').replace(/\(([^)]*)\)/g, (m, inner: string) => (inner.replace(/[\s\-–—:|,·./\\]+/g, '') ? m : ' '));
  // "Day 12 (Upper 2)" -> "Upper 2"; "Week 3 - Push" -> "Push".
  const paren = /\(([^)]+)\)/.exec(rest);
  let label = (paren && !rest.replace(paren[0], '').replace(SEP, '').trim() ? paren[1] : rest).replace(/\s+/g, ' ').replace(SEP, '').trim();
  if (!label) label = slot ? `Day ${slot}` : 'Workout';
  return { week, slot, label };
}

export interface ConversionGroup {
  label: string;
  /** The source routine for each week (index = week - 1); null where that week has none. */
  byWeek: (Routine | null)[];
  firstWeek: number;
  firstSlot: number;
}

export interface ConversionPlan {
  weeks: number;
  groups: ConversionGroup[];
  /** Routines whose titles have no week or day number: carried over unchanged. */
  unmatched: Routine[];
  /** Two routines claiming the same week of the same group: the later one is left out. */
  duplicates: Routine[];
  currentWeek: number;
}

export function planConversion(routines: Routine[], workouts: Workout[], daysPerWeek = 7): ConversionPlan {
  const groups = new Map<string, ConversionGroup>();
  const unmatched: Routine[] = [];
  const duplicates: Routine[] = [];
  const parsed = routines.map((r) => ({ r, p: parseTitle(r.name, daysPerWeek) }));
  const weeks = Math.min(MAX_WEEKS, Math.max(0, ...parsed.map((x) => x.p?.week ?? 0)));
  for (const { r, p } of parsed) {
    if (!p || p.week > MAX_WEEKS) {
      unmatched.push(r);
      continue;
    }
    const key = p.label.toLowerCase();
    let g = groups.get(key);
    if (!g) {
      g = { label: p.label, byWeek: Array(weeks).fill(null), firstWeek: p.week, firstSlot: p.slot };
      groups.set(key, g);
    }
    if (g.byWeek[p.week - 1]) {
      duplicates.push(r);
      continue;
    }
    g.byWeek[p.week - 1] = r;
    if (p.week < g.firstWeek || (p.week === g.firstWeek && p.slot < g.firstSlot)) {
      g.firstWeek = p.week;
      g.firstSlot = p.slot;
    }
  }
  const list = [...groups.values()].sort((a, b) => a.firstSlot - b.firstSlot || a.firstWeek - b.firstWeek || a.label.localeCompare(b.label));

  // The program picks up where you are: the week of the latest workout from these routines,
  // or the one after it if that week is done.
  const weekOf = new Map<string, { group: string; week: number }>();
  for (const g of list) g.byWeek.forEach((r, i) => r && weekOf.set(r.id, { group: g.label, week: i + 1 }));
  const mine = workouts
    .filter((w) => w.routineId && weekOf.has(w.routineId))
    .map((w) => ({ ...w, routineId: weekOf.get(w.routineId!)!.group, programWeek: weekOf.get(w.routineId!)!.week }));
  let currentWeek = 1;
  const latest = mine.sort((a, b) => b.start - a.start)[0];
  if (latest) {
    currentWeek = latest.programWeek;
    if (weekComplete(list.filter((g) => g.byWeek[currentWeek - 1]).map((g) => g.label), mine, currentWeek) && currentWeek < weeks) currentWeek++;
  }
  return { weeks: Math.max(1, weeks), groups: list, unmatched, duplicates, currentWeek };
}

const fresh = (list: WorkoutExercise[]) => list.map((we) => ({ ...we, id: crypto.randomUUID(), sets: we.sets.map((s) => ({ ...s, id: crypto.randomUUID() })) }));

/** Each week's exercises for a group; a week without a routine repeats the nearest earlier one. */
export function groupWeekLists(g: ConversionGroup): WorkoutExercise[][] {
  const first = g.byWeek.find(Boolean)!;
  let last = first.exercises;
  return g.byWeek.map((r) => (r ? (last = r.exercises) : last));
}

/** The program's routines, with new ids throughout (the originals may be kept). */
export function buildProgramRoutines(plan: ConversionPlan, folderId: string, now = Date.now()): { routines: Routine[]; sourceToNew: Map<string, { id: string; week: number }> } {
  const sourceToNew = new Map<string, { id: string; week: number }>();
  const routines: Routine[] = plan.groups.map((g, i) => {
    const id = crypto.randomUUID();
    g.byWeek.forEach((r, w) => r && sourceToNew.set(r.id, { id, week: w + 1 }));
    const { exercises, variants } = compress(groupWeekLists(g).map(fresh));
    return { id, name: g.label, notes: '', folderId, order: i, exercises, ...(variants?.length ? { variants } : {}), createdAt: now, updatedAt: now };
  });
  const extra = plan.unmatched.map((r, i) => ({
    ...r,
    id: crypto.randomUUID(),
    folderId,
    order: routines.length + i,
    exercises: fresh(r.exercises),
    variants: undefined,
    createdAt: now,
    updatedAt: now,
  }));
  return { routines: [...routines, ...extra], sourceToNew };
}

export type ConvertMode = 'replace' | 'copy';

/** What to write: the program folder, its routines, and (when replacing) the history relinked. */
export function conversionChanges(folder: Folder, routines: Routine[], workouts: Workout[], plan: ConversionPlan, mode: ConvertMode, order: number) {
  const programId = mode === 'replace' ? folder.id : crypto.randomUUID();
  const program: Folder = {
    ...(mode === 'replace' ? folder : { id: programId, order, collapsed: false }),
    name: mode === 'replace' ? folder.name : `${folder.name} (Program)`,
    weeks: plan.weeks,
    currentWeek: plan.currentWeek,
  } as Folder;
  const built = buildProgramRoutines(plan, programId);
  const relinked =
    mode === 'replace'
      ? workouts
          .filter((w) => w.routineId && built.sourceToNew.has(w.routineId))
          .map((w) => {
            const to = built.sourceToNew.get(w.routineId!)!;
            return { ...w, routineId: to.id, programWeek: to.week };
          })
      : [];
  const removed = mode === 'replace' ? routines.map((r) => r.id) : [];
  return { program, routines: built.routines, relinked, removed };
}
