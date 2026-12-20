import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ExerciseEditor } from '../components/ExerciseEditor';
import { Icon } from '../components/Icon';
import { ask, toast, Toggle } from '../components/ui';
import { db, uid } from '../db';
import { useExerciseMap, useWorkouts } from '../lib/hooks';
import { cloneExercises } from '../lib/ops';
import { applyWeekEdit, routineWeek, exercisesForWeek, fmtWeeks, isProgram, laterChanges, signature, weekLists, type EditScope } from '../lib/program';
import { fixedCountExercises, movementOf, normalRange, rangeChange, withRanges } from '../lib/progression';
import { RangeOffer, type RangeItem } from '../components/RangeOffer';
import type { Folder, Routine, WorkoutExercise } from '../types';

type Plan = Pick<Routine, 'exercises' | 'variants'>;

const clean = (list: WorkoutExercise[]) => list.map((we) => ({ ...we, sets: we.sets.map((s) => normalRange({ ...s, done: false, target: undefined })) }));

export function RoutineEditor() {
  const { id } = useParams();
  const [search] = useSearchParams();
  const nav = useNavigate();
  const exMap = useExerciseMap();
  const history = useWorkouts();
  const isNew = !id || id === 'new';
  const [loaded, setLoaded] = useState(isNew && !search.get('from'));
  const [routine, setRoutine] = useState<Routine | null>(null);
  const [program, setProgram] = useState<(Folder & { weeks: number }) | null>(null);
  const [name, setName] = useState('');
  // Every week's exercises as saved so far; `exercises` is the week being edited.
  const [plan, setPlan] = useState<Plan>({ exercises: [] });
  const [week, setWeek] = useState(1);
  const [exercises, setExercises] = useState<WorkoutExercise[]>([]);
  const [weekDirty, setWeekDirty] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [progression, setProgression] = useState(false);
  const [rangeOffer, setRangeOffer] = useState<RangeItem[] | null>(null);

  useEffect(() => {
    (async () => {
      if (!isNew) {
        const r = await db.routines.get(id!);
        if (r) {
          const f = r.folderId ? await db.folders.get(r.folderId) : undefined;
          const p = isProgram(f) ? f : null;
          const w = p ? routineWeek(r, p) : 1;
          setRoutine(r);
          setProgram(p);
          setName(r.name);
          setProgression(!!r.progression);
          setPlan({ exercises: r.exercises, variants: r.variants });
          setWeek(w);
          setExercises(p ? exercisesForWeek(r, w) : r.exercises);
        }
      } else if (search.get('from')) {
        // "Save as routine" from a logged workout
        const w = await db.workouts.get(search.get('from')!);
        if (w) {
          setName(w.name);
          setExercises(cloneExercises(w.exercises, 'values'));
        }
      }
      setLoaded(true);
    })();
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Ask which weeks the edits to the current week apply to; null if the user backs out. */
  const askScope = async (): Promise<EditScope | null> => {
    if (!program || program.weeks === 1) return 'all';
    const later = laterChanges(plan, program.weeks, week);
    const buttons = [
      { label: `Week ${week} Only`, kind: 'secondary' as const, value: 'week' },
      ...(week < program.weeks ? [{ label: `Week ${week} Onward`, kind: 'secondary' as const, value: 'onward' }] : []),
      { label: `All ${program.weeks} Weeks`, kind: 'secondary' as const, value: 'all' },
      { label: 'Cancel', kind: 'secondary' as const, value: 'cancel' },
    ];
    const note = later.length
      ? `Week ${fmtWeeks(later)} ${later.length === 1 ? 'has' : 'have'} its own changes: "Onward" and "All" replace them.`
      : undefined;
    const r = await ask(`Apply changes to which weeks?`, note, buttons);
    return r === 'week' || r === 'onward' || r === 'all' ? r : null;
  };

  /** Fold the current week's edits into the plan. */
  const commitWeek = async (): Promise<Plan | null> => {
    if (!program) return { exercises: clean(exercises), variants: plan.variants };
    if (!weekDirty) return plan;
    const scope = await askScope();
    if (!scope) return null;
    const next = applyWeekEdit(plan, program.weeks, week, clean(exercises), scope);
    setPlan(next);
    setWeekDirty(false);
    return next;
  };

  const switchWeek = async (w: number) => {
    if (w === week) return;
    const next = await commitWeek();
    if (!next) return;
    setWeek(w);
    setExercises(exercisesForWeek(next, w));
  };

  const save = async () => {
    if (!name.trim()) return toast('Give the routine a name');
    const next = await commitWeek();
    if (!next) return;
    const now = Date.now();
    if (routine) {
      await db.routines.update(routine.id, { name: name.trim(), progression, exercises: next.exercises, variants: next.variants ?? [], updatedAt: now });
    } else {
      const count = await db.routines.count();
      await db.routines.add({ id: uid(), name: name.trim(), notes: '', folderId: null, order: count, progression, exercises: clean(exercises), createdAt: now, updatedAt: now });
    }
    nav('/workout', { replace: true });
  };

  const cancel = async () => {
    if (dirty) {
      const r = await ask('Discard changes?', undefined, [
        { label: 'Discard', kind: 'danger', value: 'y' },
        { label: 'Keep Editing', kind: 'secondary', value: 'n' },
      ]);
      if (r !== 'y') return;
    }
    nav(-1);
  };

  if (!loaded) return null;

  // Weeks whose exercises differ from week 1, counting this week's unsaved edits.
  const lists = program ? weekLists(plan, program.weeks).map((l, i) => (i + 1 === week && weekDirty ? exercises : l)) : [];
  const differs = (w: number) => signature(lists[w - 1]) !== signature(lists[0]);

  return (
    <div className="page no-tabs">
      <header className="nav">
        <div className="nav-l">
          <button className="nav-btn accent" onClick={cancel}>
            Cancel
          </button>
        </div>
        <div className="nav-title">{routine ? 'Edit Routine' : 'Create Routine'}</div>
        <div className="nav-r">
          <button className="nav-btn fill" onClick={save}>
            Save
          </button>
        </div>
      </header>
      <input
        className="title-input"
        placeholder="Routine title"
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          setDirty(true);
        }}
      />
      <div className="list-row prog-row">
        <Icon name="chart" className="muted" />
        <div className="grow">
          <div className="t">Progressive Overload</div>
          <div className="s">
            {program?.progression
              ? `On for every routine in ${program.name}`
              : 'Hit the top of every rep range and the weight goes up a step next time; miss the bottom on all and it comes down'}
          </div>
        </div>
        {program?.progression ? (
          <span className="val">On</span>
        ) : (
          <Toggle
            on={progression}
            onChange={(v) => {
              setProgression(v);
              setDirty(true);
              if (!v) return;
              const fixed = fixedCountExercises(exercises, (x) => exMap.get(x));
              if (fixed.length)
                setRangeOffer(
                  fixed.map((we) => {
                    const ex = exMap.get(we.exerciseId);
                    return { key: we.id, name: ex?.name ?? 'Exercise', movement: movementOf(ex), ...rangeChange(we, movementOf(ex)) };
                  }),
                );
            }}
          />
        )}
      </div>
      {program && (
        <>
          <div className="chips week-chips" role="tablist" aria-label="Program week">
            {Array.from({ length: program.weeks }, (_, i) => i + 1).map((w) => (
              <button key={w} role="tab" aria-selected={w === week} className={'chip' + (w === week ? ' on' : '')} onClick={() => switchWeek(w)}>
                Week {w}
                {w > 1 && differs(w) && <span className="week-dot" aria-label="has changes" />}
              </button>
            ))}
          </div>
          <div className="week-hint">
            {program.name}: editing week {week}. When you save or switch weeks, you choose which weeks the changes apply to.
          </div>
        </>
      )}
      {exercises.length === 0 && (
        <div className="empty" style={{ paddingBottom: 8 }}>
          <Icon name="dumbbell" size={40} stroke={1.6} />
          <h3>Get started</h3>
          Add an exercise to start your routine
        </div>
      )}
      <ExerciseEditor
        exercises={exercises}
        update={(fn) => {
          setExercises(fn);
          setDirty(true);
          setWeekDirty(true);
        }}
        mode="routine"
        history={history}
        exMap={exMap}
      />
      {rangeOffer && (
        <RangeOffer
          items={rangeOffer}
          onClose={() => setRangeOffer(null)}
          onApply={(keys) => {
            setExercises((list) => list.map((we) => (keys.includes(we.id) ? withRanges(we, movementOf(exMap.get(we.exerciseId))) : we)));
            setWeekDirty(true);
            setRangeOffer(null);
            toast(`Rep ranges set for ${keys.length} exercise${keys.length === 1 ? '' : 's'}`);
          }}
        />
      )}
    </div>
  );
}
