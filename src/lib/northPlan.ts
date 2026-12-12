// Syncing workout time to a North duration habit: the pure part (no database, no network).
//
// North keeps one entry per habit per day, in seconds. Several workouts can land on one day,
// and the person may also log time there by hand, so we never overwrite an entry: we remember
// what each workout added (`sent`) and change the entry by the difference. Editing a workout
// moves its time; deleting it takes its time back off.

/** What one workout has added to North: seconds per North day (YYYY-MM-DD). */
export type Sent = Record<string, number>;
export type SentMap = Record<string, Sent>;

export interface WorkoutTime {
  id: string;
  start: number;
  end: number;
}

/** "03:30" → 210 minutes; anything unreadable → 0 (midnight). */
export function resetMinutes(resetTime: string | null | undefined): number {
  const m = /^(\d{1,2}):(\d{2})/.exec(resetTime ?? '');
  if (!m) return 0;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : 0;
}

/** The North day a moment belongs to: before the day's reset time, it's still yesterday. */
export function northDate(ms: number, resetTime?: string | null): string {
  const d = new Date(ms - resetMinutes(resetTime) * 60_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Whole minutes, in seconds (North shows minutes; seconds would just be noise). */
export const workoutSeconds = (w: WorkoutTime) => Math.max(0, Math.round((w.end - w.start) / 60_000) * 60);

export interface NorthPlan {
  /** Seconds to add (or take off, when negative) per North day. */
  deltas: Map<string, number>;
  /** The bookkeeping once the days in `done` are written (the rest are tried again next time). */
  next: (done: Set<string>) => SentMap;
}

/** Compare the workouts (from `since` on) with what was sent, per day. */
export function planNorth(workouts: WorkoutTime[], sent: SentMap, since: number, resetTime?: string | null): NorthPlan {
  const want: SentMap = {};
  for (const w of workouts) {
    if (w.start < since || !(w.end > w.start)) continue;
    const seconds = workoutSeconds(w);
    if (seconds > 0) want[w.id] = { [northDate(w.start, resetTime)]: seconds };
  }
  const deltas = new Map<string, number>();
  const ids = new Set([...Object.keys(want), ...Object.keys(sent)]);
  for (const id of ids) {
    const have = sent[id] ?? {};
    const to = want[id] ?? {};
    for (const date of new Set([...Object.keys(have), ...Object.keys(to)])) {
      const d = (to[date] ?? 0) - (have[date] ?? 0);
      if (d) deltas.set(date, (deltas.get(date) ?? 0) + d);
    }
  }
  return {
    deltas,
    next(done) {
      const out: SentMap = {};
      for (const id of ids) {
        const have = sent[id] ?? {};
        const to = want[id] ?? {};
        const parts: Sent = {};
        for (const date of new Set([...Object.keys(have), ...Object.keys(to)])) {
          // A day whose total didn't change needs no write, so it counts as done.
          const v = done.has(date) || !deltas.get(date) ? (to[date] ?? 0) : (have[date] ?? 0);
          if (v) parts[date] = v;
        }
        if (Object.keys(parts).length) out[id] = parts;
      }
      return out;
    },
  };
}
