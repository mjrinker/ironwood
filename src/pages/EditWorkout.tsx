import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ExerciseEditor } from '../components/ExerciseEditor';
import { IntakeEditor } from '../components/IntakeEditor';
import { NumInput, toast } from '../components/ui';
import { db } from '../db';
import { useExerciseMap, useWorkouts } from '../lib/hooks';
import { completedOnly } from '../lib/ops';
import type { WorkoutExercise } from '../types';
import { isEmpty, type Intake } from '../lib/intake';
import { useSettings } from '../store/settings';
import { toLocalInput } from './SaveWorkout';

export function EditWorkout() {
  const { id } = useParams();
  const nav = useNavigate();
  const exMap = useExerciseMap();
  const history = useWorkouts();
  const w = useLiveQuery(() => db.workouts.get(id!), [id]);
  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [start, setStart] = useState(0);
  const [minutes, setMinutes] = useState<number | undefined>(0);
  const [exercises, setExercises] = useState<WorkoutExercise[]>([]);
  const [ready, setReady] = useState(false);
  const [intake, setIntake] = useState<Intake>({ items: [] });
  const askIntake = useSettings((s) => s.askIntake);

  useEffect(() => {
    if (w && !ready) {
      setName(w.name);
      setNotes(w.notes);
      setStart(w.start);
      setMinutes(Math.round((w.end - w.start) / 60000));
      setExercises(w.exercises);
      setIntake(w.intake ?? { items: [] });
      setReady(true);
    }
  }, [w, ready]);

  if (!ready || !w) return null;

  const save = async () => {
    const ex = completedOnly(exercises);
    if (!ex.length) return toast('A workout needs at least one completed set');
    await db.workouts.update(w.id, {
      name: name.trim() || 'Workout',
      notes: notes.trim(),
      start,
      end: start + Math.max(1, minutes ?? 1) * 60000,
      exercises: ex,
      exerciseIds: [...new Set(ex.map((e) => e.exerciseId))],
      intake: isEmpty(intake) ? null : intake,
    });
    nav(-1);
  };

  return (
    <div className="page no-tabs">
      <header className="nav">
        <div className="nav-l">
          <button className="nav-btn accent" onClick={() => nav(-1)}>
            Cancel
          </button>
        </div>
        <div className="nav-title">Edit Workout</div>
        <div className="nav-r">
          <button className="nav-btn fill" onClick={save}>
            Save
          </button>
        </div>
      </header>
      <input className="title-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Workout title" />
      <div className="list" style={{ marginTop: 8 }}>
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
            <NumInput value={minutes} onChange={setMinutes} decimals={false} />
          </div>
        </label>
      </div>
      <textarea className="notes-input" style={{ marginTop: 8 }} rows={2} placeholder="Description" value={notes} onChange={(e) => setNotes(e.target.value)} />
      <ExerciseEditor exercises={exercises} update={setExercises} mode="edit" history={history} exMap={exMap} before={w.start} />
      <p className="pad muted" style={{ fontSize: 13, marginTop: 14 }}>
        Unticked sets are removed when you save.
      </p>
      {(askIntake || w.intake) && (
        <>
          <div className="section-label">Supplements & Water</div>
          <IntakeEditor value={intake} onChange={setIntake} before={w.start} />
          <div style={{ height: 24 }} />
        </>
      )}
    </div>
  );
}
