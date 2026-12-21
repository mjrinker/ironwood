// Home in the new look: the week at a glance, the next routine to do, and the log as cards.

import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CheckInSheet } from '../components/CheckIn';
import { Icon } from '../components/Icon';
import { db } from '../db';
import { fmtDuration, fmtVolume } from '../lib/format';
import { useExerciseMap, useWorkoutsLoaded } from '../lib/hooks';
import { exercisesForWeek, inProgramOrder, isProgram, routineWeek, startingWeeks } from '../lib/program';
import { startWorkout } from '../lib/start';
import { startOfWeek, workoutRecords, workoutVolume } from '../lib/stats';
import { useActive } from '../store/active';
import { useSettings } from '../store/settings';
import type { Folder, Routine, Workout } from '../types';

const DAY = 86400000;

export function HomeNew() {
  const nav = useNavigate();
  const { workouts, loaded } = useWorkoutsLoaded();
  const exMap = useExerciseMap();
  const settings = useSettings();
  const active = useActive((s) => s.workout);
  const [limit, setLimit] = useState(15);
  const [checkIn, setCheckIn] = useState(false);
  const folders = useLiveQuery(() => db.folders.orderBy('order').toArray(), []) ?? [];
  const routines = useLiveQuery(() => db.routines.orderBy('order').toArray(), []) ?? [];

  const week = useMemo(() => {
    const from = startOfWeek(Date.now(), settings.weekStartsMonday);
    const ws = workouts.filter((w) => w.start >= from);
    const days = Array.from({ length: 7 }, (_, i) => {
      const start = new Date(from + i * DAY + DAY / 2);
      start.setHours(0, 0, 0, 0);
      const t = start.getTime();
      return { trained: ws.some((w) => w.start >= t && w.start < t + DAY), today: Date.now() >= t && Date.now() < t + DAY };
    });
    return {
      count: ws.length,
      days,
      trainedDays: days.filter((d) => d.trained).length,
      time: ws.reduce((a, w) => a + (w.end - w.start) / 1000, 0),
      volume: ws.reduce((a, w) => a + workoutVolume(w, exMap), 0),
    };
  }, [workouts, exMap, settings.weekStartsMonday]);

  // Next up: the top routine of the first program (a finished routine moves to the bottom).
  const next = useMemo(() => upNext(folders, routines, workouts), [folders, routines, workouts]);
  const shown = workouts.slice(0, limit);

  return (
    <div className={'page home-new' + (active ? ' has-mini' : '')} style={{ paddingTop: 'calc(var(--safe-top) + 8px)' }}>
      <div className="home-head">
        <h1 className="big-title">Home</h1>
        <button className="round-btn" onClick={() => nav('/search')} aria-label="Search workouts">
          <Icon name="search" size={21} />
        </button>
        <button className="round-btn" onClick={() => setCheckIn(true)} aria-label="Gym check-in code">
          <Icon name="qr" size={21} />
        </button>
        <button className="round-btn" onClick={() => nav('/profile/calendar')} aria-label="Calendar">
          <Icon name="calendar" size={21} />
        </button>
      </div>
      <CheckInSheet open={checkIn} onClose={() => setCheckIn(false)} />

      {loaded && workouts.length > 0 && (
        <div className="g-card week-card">
          <Ring done={week.trainedDays} of={7} label={`${week.trainedDays} of 7 days trained this week`} />
          <div className="grow">
            <div className="t">This week</div>
            <div className="s">
              <span>
                <b>{week.count}</b> workout{week.count === 1 ? '' : 's'}
              </span>
              <span>
                <b>{fmtDuration(week.time)}</b>
              </span>
              <span>
                <b>{fmtVolume(week.volume, settings.weightUnit)}</b>
              </span>
            </div>
            <div className="days" aria-hidden>
              {week.days.map((d, i) => (
                <span key={i} className={(d.trained ? 'on' : '') + (d.today ? ' today' : '')} />
              ))}
            </div>
          </div>
        </div>
      )}

      {active ? (
        <div className="g-card up-next">
          <div className="top">
            <span className="k">In progress</span>
          </div>
          <div className="name">{active.name || 'Workout'}</div>
          <button className="btn on-accent" onClick={() => nav('/log')}>
            Resume Workout
          </button>
        </div>
      ) : next ? (
        <div className="g-card up-next">
          <div className="top">
            <span className="k">Up next · {next.folder.name}</span>
            {next.week && <span className="pill">Week {next.week}</span>}
          </div>
          <div className="name">{next.routine.name}</div>
          {next.list.length > 0 && (
            <div className="exs">
              {next.list.slice(0, 3).map((we) => (
                <span key={we.id}>{exMap.get(we.exerciseId)?.name ?? 'Exercise'}</span>
              ))}
              {next.list.length > 3 && <span>+{next.list.length - 3}</span>}
            </div>
          )}
          <button
            className="btn on-accent"
            onClick={() =>
              startWorkout(nav, {
                name: next.routine.name,
                exercises: next.list,
                routineId: next.routine.id,
                programWeek: next.week,
                progression: !!(next.routine.progression || next.program?.progression),
                exMap,
              })
            }
          >
            {next.week ? `Start Week ${next.week}` : 'Start Routine'}
          </button>
        </div>
      ) : (
        loaded && (
          <div className="g-card up-next">
            <div className="name">Ready to train?</div>
            <div className="row">
              <button className="btn on-accent" onClick={() => startWorkout(nav)}>
                Start Empty Workout
              </button>
              <button className="btn on-accent ghost" onClick={() => nav('/workout')}>
                Routines
              </button>
            </div>
          </div>
        )
      )}

      {loaded && workouts.length === 0 && (
        <div className="empty">
          <Icon name="dumbbell" size={44} stroke={1.5} />
          <h3>No workouts yet</h3>
          Your logged workouts show up here.
        </div>
      )}

      {shown.length > 0 && <div className="g-section">History</div>}
      {shown.map((w) => (
        <HistoryCard key={w.id} w={w} records={workoutRecords(w, workouts, exMap).length} volume={fmtVolume(workoutVolume(w, exMap), settings.weightUnit)} />
      ))}

      {workouts.length > limit && (
        <div className="pad" style={{ padding: 16 }}>
          <button className="btn secondary" onClick={() => setLimit((l) => l + 20)}>
            Load more
          </button>
        </div>
      )}
    </div>
  );
}

export function HistoryCard({ w, records, volume }: { w: Workout; records: number; volume: string }) {
  const d = new Date(w.start);
  const today = new Date();
  const date =
    d.toDateString() === today.toDateString()
      ? 'Today'
      : d.toDateString() === new Date(Date.now() - DAY).toDateString()
        ? 'Yesterday'
        : d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) });
  return (
    <Link to={`/workout/${w.id}`} className="g-card history-card">
      <div className="top">
        <span className="name">{w.name}</span>
        {w.programWeek ? <span className="week-tag">Week {w.programWeek}</span> : null}
        <span className="date">{date}</span>
      </div>
      <div className="s">
        <span>
          <b>{fmtDuration((w.end - w.start) / 1000)}</b>
        </span>
        <span>
          <b>{volume}</b>
        </span>
        <span>
          {w.exercises.length} exercise{w.exercises.length === 1 ? '' : 's'}
        </span>
        {records > 0 && (
          <span className="rec">
            <Icon name="trophy" size={14} stroke={2.2} /> {records}
          </span>
        )}
      </div>
    </Link>
  );
}

/** A progress ring. */
export function Ring({ done, of, label, size = 76 }: { done: number; of: number; label: string; size?: number }) {
  const r = size / 2 - 7;
  const c = 2 * Math.PI * r;
  const part = of ? Math.min(1, done / of) : 0;
  return (
    <svg className="ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label}>
      <circle cx={size / 2} cy={size / 2} r={r} className="track" />
      {part > 0 && <circle cx={size / 2} cy={size / 2} r={r} className="fill" strokeDasharray={`${c * part} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />}
      <text x="50%" y="50%" dy="0.35em" textAnchor="middle">
        {done}
      </text>
    </svg>
  );
}

/**
 * The next routine to do: in the folder of the routine done last. In a program, the one at the top
 * (earliest week; a finished routine moves to the bottom); in a plain folder, the one after the
 * last one done. With no routine done yet, the first program's top routine.
 */
function upNext(folders: Folder[], routines: Routine[], workouts: Workout[]) {
  const live = folders.filter((f) => !f.archivedAt);
  const byId = new Map(routines.map((r) => [r.id, r]));
  const lastRoutine = workouts.find((w) => w.routineId && byId.get(w.routineId)?.folderId && live.some((f) => f.id === byId.get(w.routineId!)!.folderId));
  const last = lastRoutine ? byId.get(lastRoutine.routineId!)! : null;
  const folder = last ? live.find((f) => f.id === last.folderId)! : live.find((f) => isProgram(f) && routines.some((r) => r.folderId === f.id));
  if (!folder) return null;
  const inside = routines.filter((r) => r.folderId === folder.id);
  if (!inside.length) return null;
  if (isProgram(folder)) {
    const weeks = startingWeeks(folder, inside, workouts);
    const weekOf = (r: Routine) => weeks.get(r.id) ?? routineWeek(r, folder);
    const routine = inProgramOrder(inside, weekOf)[0];
    const week = weekOf(routine);
    return { folder, program: folder as Folder & { weeks: number }, routine, week: week as number | null, list: exercisesForWeek(routine, week) };
  }
  const sorted = [...inside].sort((a, b) => a.order - b.order);
  const routine = last ? sorted[(sorted.findIndex((r) => r.id === last.id) + 1) % sorted.length] : sorted[0];
  return { folder, program: null, routine, week: null, list: routine.exercises };
}
