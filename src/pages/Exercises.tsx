import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExerciseForm } from '../components/ExerciseForm';
import { Icon } from '../components/Icon';
import { ExAvatar, Nav } from '../components/ui';
import { MUSCLE_LABEL } from '../data/exercises';
import { useExercises, useWorkouts } from '../lib/hooks';
import type { Muscle } from '../types';

export function Exercises() {
  const all = useExercises();
  const workouts = useWorkouts();
  const [q, setQ] = useState('');
  const [mu, setMu] = useState<Muscle | null>(null);
  const [creating, setCreating] = useState(false);

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const w of workouts) for (const id of w.exerciseIds) m.set(id, (m.get(id) ?? 0) + 1);
    return m;
  }, [workouts]);

  const list = all.filter((e) => (!mu || e.primary === mu) && q.toLowerCase().split(/\s+/).every((w) => e.name.toLowerCase().includes(w)));
  const muscles = [...new Set(all.map((e) => e.primary))].sort();

  return (
    <div className="page no-tabs">
      <Nav
        back
        title="Exercises"
        right={
          <button className="nav-btn accent" onClick={() => setCreating(true)}>
            Create
          </button>
        }
      />
      <div className="search">
        <Icon name="search" size={19} />
        <input placeholder="Search exercise" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="chips">
        <button className={'chip' + (!mu ? ' on' : '')} onClick={() => setMu(null)}>
          All
        </button>
        {muscles.map((m) => (
          <button key={m} className={'chip' + (m === mu ? ' on' : '')} onClick={() => setMu(m)}>
            {MUSCLE_LABEL[m]}
          </button>
        ))}
      </div>
      <div className="list">
        {list.map((ex) => (
          <Link to={`/exercise/${ex.id}`} className="list-row" key={ex.id}>
            <ExAvatar ex={ex} />
            <div className="grow">
              <div className="t">{ex.name}</div>
              <div className="s">
                {MUSCLE_LABEL[ex.primary]}
                {ex.custom ? ' · Custom' : ''}
              </div>
            </div>
            {counts.get(ex.id) ? <span className="val">{counts.get(ex.id)}×</span> : null}
          </Link>
        ))}
      </div>
      {creating && <ExerciseForm initialName={q} onClose={() => setCreating(false)} onSaved={() => setCreating(false)} />}
    </div>
  );
}
