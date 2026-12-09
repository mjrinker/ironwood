import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ExerciseEditor } from '../components/ExerciseEditor';
import { Icon } from '../components/Icon';
import { ask, toast } from '../components/ui';
import { db, uid } from '../db';
import { useExerciseMap, useWorkouts } from '../lib/hooks';
import { cloneExercises } from '../lib/ops';
import type { Routine, WorkoutExercise } from '../types';

export function RoutineEditor() {
  const { id } = useParams();
  const [search] = useSearchParams();
  const nav = useNavigate();
  const exMap = useExerciseMap();
  const history = useWorkouts();
  const isNew = !id || id === 'new';
  const [loaded, setLoaded] = useState(isNew && !search.get('from'));
  const [routine, setRoutine] = useState<Routine | null>(null);
  const [name, setName] = useState('');
  const [exercises, setExercises] = useState<WorkoutExercise[]>([]);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    (async () => {
      if (!isNew) {
        const r = await db.routines.get(id!);
        if (r) {
          setRoutine(r);
          setName(r.name);
          setExercises(r.exercises);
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

  const save = async () => {
    if (!name.trim()) return toast('Give the routine a name');
    const now = Date.now();
    const clean = exercises.map((we) => ({ ...we, sets: we.sets.map((s) => ({ ...s, done: false, target: undefined })) }));
    if (routine) {
      await db.routines.update(routine.id, { name: name.trim(), exercises: clean, updatedAt: now });
    } else {
      const count = await db.routines.count();
      await db.routines.add({ id: uid(), name: name.trim(), notes: '', folderId: null, order: count, exercises: clean, createdAt: now, updatedAt: now });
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
        }}
        mode="routine"
        history={history}
        exMap={exMap}
      />
    </div>
  );
}
