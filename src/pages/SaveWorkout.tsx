import { useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { IntakeEditor } from '../components/IntakeEditor';
import { Nav, NumInput, toast, Toggle } from '../components/ui';
import { db, isUuid, uid } from '../db';
import { fmtDuration, fmtVolume } from '../lib/format';
import { syncWorkoutToHealth } from '../lib/health';
import { useExerciseMap } from '../lib/hooks';
import { cloneExercises, completedOnly } from '../lib/ops';
import { compress, currentWeek, isProgram, signature, weekComplete, weekLists } from '../lib/program';
import { workoutSetCount, workoutVolume } from '../lib/stats';
import { useActive } from '../store/active';
import { useSettings } from '../store/settings';
import type { Workout } from '../types';
import { isEmpty, type Intake } from '../lib/intake';
import { useLiveQuery } from 'dexie-react-hooks';

export function toLocalInput(ts: number) {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function SaveWorkout() {
  const nav = useNavigate();
  const { workout, discard } = useActive();
  const settings = useSettings();
  const exMap = useExerciseMap();
  const [now] = useState(Date.now());
  const [name, setName] = useState(workout?.name ?? '');
  const [notes, setNotes] = useState(workout?.notes ?? '');
  const [start, setStart] = useState(workout?.start ?? now);
  const [minutes, setMinutes] = useState<number | undefined>(workout ? Math.max(1, Math.round((now - workout.start) / 60000)) : 1);
  const [updateRoutine, setUpdateRoutine] = useState(false);
  const [intake, setIntake] = useState<Intake>({ items: [] });
  const saved = useRef(false);
  const routine = useLiveQuery(() => (workout?.routineId ? db.routines.get(workout.routineId) : undefined), [workout?.routineId]);

  if (!workout) return saved.current ? null : <Navigate to="/workout" replace />;
  const exercises = completedOnly(workout.exercises);
  const draft = { exercises };

  const save = async () => {
    const dur = Math.max(1, minutes ?? 1) * 60000;
    const w: Workout = {
      id: isUuid(workout.id) ? workout.id : uid(),
      name: name.trim() || 'Workout',
      notes: notes.trim(),
      start,
      end: start + dur,
      routineId: workout.routineId && isUuid(workout.routineId) ? workout.routineId : null,
      ...(workout.programWeek ? { programWeek: workout.programWeek } : {}),
      exercises: exercises.map((we) => ({
        ...we,
        id: isUuid(we.id) ? we.id : uid(),
        sets: we.sets.map(({ target: _t, ...s }) => ({ ...s, id: isUuid(s.id) ? s.id : uid() })),
      })),
      exerciseIds: [...new Set(exercises.map((e) => e.exerciseId))],
      ...(isEmpty(intake) ? {} : { intake }),
    };
    await db.workouts.put(w);
    const folder = routine?.folderId ? await db.folders.get(routine.folderId) : undefined;
    const program = isProgram(folder) && w.programWeek ? folder : null;
    if (routine && updateRoutine) {
      const values = cloneExercises(w.exercises, 'values');
      if (program) {
        // In a program: this week, and later weeks that were the same as it, get the new values.
        const lists = weekLists(routine, program.weeks);
        const was = signature(lists[w.programWeek! - 1] ?? []);
        const next = lists.map((l, i) => (i + 1 >= w.programWeek! && signature(l) === was ? values : l));
        await db.routines.update(routine.id, { ...compress(next), updatedAt: Date.now() });
      } else {
        await db.routines.update(routine.id, { exercises: values, updatedAt: Date.now() });
      }
    }
    if (program && w.programWeek === currentWeek(program)) {
      const inProgram = await db.routines.where('folderId').equals(program.id).primaryKeys();
      const recent = await db.workouts.where('routineId').anyOf(inProgram).toArray();
      if (weekComplete(inProgram, recent, w.programWeek)) {
        if (w.programWeek < program.weeks) {
          await db.folders.update(program.id, { currentWeek: w.programWeek + 1 });
          toast(`Week ${w.programWeek} done. On to week ${w.programWeek + 1}!`);
        } else toast(`${program.name} complete!`);
      }
    }
    saved.current = true;
    discard();
    nav(`/workout/${w.id}?new=1`, { replace: true });
    if (settings.healthEnabled && settings.healthAutoRun) {
      // Give the route a beat to render so the app is in a sane state when you come back from Shortcuts.
      setTimeout(() => syncWorkoutToHealth(w, exMap, settings), 400);
    }
  };

  return (
    <div className="page no-tabs">
      <Nav
        back
        title="Save Workout"
        right={
          <button className="nav-btn fill" onClick={save}>
            Save
          </button>
        }
      />
      <input className="title-input" value={name} placeholder="Workout title" onChange={(e) => setName(e.target.value)} />

      <div className="stats-strip" style={{ borderBottom: 0 }}>
        <div>
          <div className="k">Duration</div>
          <div className="v accent">{fmtDuration((minutes ?? 0) * 60)}</div>
        </div>
        <div>
          <div className="k">Volume</div>
          <div className="v">{fmtVolume(workoutVolume(draft, exMap), settings.weightUnit)}</div>
        </div>
        <div>
          <div className="k">Sets</div>
          <div className="v">{workoutSetCount(draft)}</div>
        </div>
      </div>

      <div className="list" style={{ marginTop: 6 }}>
        <label className="list-row">
          <div className="grow t">When</div>
          <input
            type="datetime-local"
            value={toLocalInput(start)}
            onChange={(e) => e.target.value && setStart(new Date(e.target.value).getTime())}
            style={{ border: 0, background: 'none', color: 'var(--accent-text)', fontSize: 15, textAlign: 'right' }}
          />
        </label>
        <label className="list-row">
          <div className="grow t">Duration (min)</div>
          <div style={{ width: 80 }}>
            <NumInput value={minutes} onChange={setMinutes} decimals={false} placeholder="0" />
          </div>
        </label>
        {routine && (
          <div className="list-row">
            <div className="grow">
              <div className="t">Update "{routine.name}"</div>
              <div className="s">
                {workout.programWeek
                  ? `Save today's exercises and sets to week ${workout.programWeek}, and later weeks that match it`
                  : "Save today's exercises and sets back to the routine"}
              </div>
            </div>
            <Toggle on={updateRoutine} onChange={setUpdateRoutine} />
          </div>
        )}
        {settings.healthEnabled && (
          <div className="list-row">
            <div className="grow">
              <div className="t">Apple Health</div>
              <div className="s">{settings.healthAutoRun ? `Runs "${settings.healthWorkoutShortcut}" after saving` : 'Sync manually from the workout page'}</div>
            </div>
          </div>
        )}
      </div>

      <div className="section-label">Description</div>
      <textarea className="field" style={{ margin: '0 16px', width: 'calc(100% - 32px)' }} placeholder="How did it go? Leave some notes here..." value={notes} onChange={(e) => setNotes(e.target.value)} />

      {settings.askIntake && (
        <>
          <div className="section-label">Supplements & Water</div>
          <IntakeEditor value={intake} onChange={setIntake} before={start} />
          <div style={{ height: 24 }} />
        </>
      )}

    </div>
  );
}
