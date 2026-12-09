import { useMemo, useState } from 'react';
import { EQUIPMENT_LABEL, MUSCLE_LABEL } from '../data/exercises';
import { useExercises, useWorkouts } from '../lib/hooks';
import type { Equipment, Exercise, Muscle } from '../types';
import { ExerciseForm } from './ExerciseForm';
import { Icon } from './Icon';
import { ExAvatar, Sheet } from './ui';

export function ExercisePicker({
  onClose,
  onPick,
  multi = true,
  title = 'Add Exercise',
}: {
  onClose: () => void;
  onPick: (ex: Exercise[]) => void;
  multi?: boolean;
  title?: string;
}) {
  const all = useExercises();
  const workouts = useWorkouts();
  const [q, setQ] = useState('');
  const [eq, setEq] = useState<Equipment | null>(null);
  const [mu, setMu] = useState<Muscle | null>(null);
  const [sheet, setSheet] = useState<'eq' | 'mu' | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);

  const filtered = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return all.filter(
      (e) =>
        (!eq || e.equipment === eq) &&
        (!mu || e.primary === mu || e.secondary.includes(mu)) &&
        words.every((w) => e.name.toLowerCase().includes(w)),
    );
  }, [all, q, eq, mu]);

  const recent = useMemo(() => {
    if (q || eq || mu) return [];
    const ids: string[] = [];
    for (const w of workouts) for (const we of w.exercises) if (!ids.includes(we.exerciseId)) ids.push(we.exerciseId);
    const byId = new Map(all.map((e) => [e.id, e]));
    return ids
      .slice(0, 8)
      .map((id) => byId.get(id))
      .filter(Boolean) as Exercise[];
  }, [workouts, all, q, eq, mu]);

  const toggle = (ex: Exercise) => {
    if (!multi) return onPick([ex]);
    setSelected((s) => (s.includes(ex.id) ? s.filter((x) => x !== ex.id) : [...s, ex.id]));
  };

  const row = (ex: Exercise) => {
    const on = selected.includes(ex.id);
    return (
      <button key={ex.id} className={'list-row' + (on ? ' selected' : '')} onClick={() => toggle(ex)}>
        {on && <span className="sel-bar" />}
        <ExAvatar ex={ex} />
        <div className="grow">
          <div className="t">{ex.name}</div>
          <div className="s">{MUSCLE_LABEL[ex.primary]}</div>
        </div>
      </button>
    );
  };

  const byId = new Map(all.map((e) => [e.id, e]));

  return (
    <div className="fullscreen">
      <header className="nav">
        <div className="nav-l">
          <button className="nav-btn accent" onClick={onClose}>
            Cancel
          </button>
        </div>
        <div className="nav-title">{title}</div>
        <div className="nav-r">
          <button className="nav-btn accent" onClick={() => setCreating(true)}>
            Create
          </button>
        </div>
      </header>

      <div className="search">
        <Icon name="search" size={19} />
        <input placeholder="Search exercise" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="chips" style={{ paddingTop: 0 }}>
        <button className={'chip' + (eq ? ' on' : '')} onClick={() => setSheet('eq')}>
          {eq ? EQUIPMENT_LABEL[eq] : 'All Equipment'}
        </button>
        <button className={'chip' + (mu ? ' on' : '')} onClick={() => setSheet('mu')}>
          {mu ? MUSCLE_LABEL[mu] : 'All Muscles'}
        </button>
      </div>

      <div style={{ paddingBottom: selected.length ? 96 : 24 }}>
        {recent.length > 0 && (
          <>
            <div className="group-label">Recent Exercises</div>
            {recent.map(row)}
          </>
        )}
        <div className="group-label">{q || eq || mu ? `${filtered.length} results` : 'All Exercises'}</div>
        {filtered.map(row)}
        {filtered.length === 0 && (
          <div className="empty">
            No exercise matches that.
            <div style={{ marginTop: 14 }}>
              <button className="btn secondary sm" style={{ width: 'auto', padding: '0 16px', margin: '0 auto' }} onClick={() => setCreating(true)}>
                Create "{q || 'custom exercise'}"
              </button>
            </div>
          </div>
        )}
      </div>

      {multi && selected.length > 0 && (
        <div style={{ position: 'fixed', left: 0, right: 0, bottom: 0, padding: '10px 16px calc(var(--safe-bottom) + 12px)', background: 'var(--bg)', maxWidth: 560, margin: '0 auto' }}>
          <button className="btn primary" onClick={() => onPick(selected.map((id) => byId.get(id)!).filter(Boolean))}>
            Add {selected.length} exercise{selected.length > 1 ? 's' : ''}
          </button>
        </div>
      )}

      <Sheet open={sheet === 'eq'} onClose={() => setSheet(null)} title="Equipment">
        <button className="sheet-item" onClick={() => (setEq(null), setSheet(null))}>
          All Equipment
        </button>
        {(Object.keys(EQUIPMENT_LABEL) as Equipment[]).map((k) => (
          <button key={k} className="sheet-item" onClick={() => (setEq(k), setSheet(null))} style={k === eq ? { color: 'var(--accent-text)', fontWeight: 600 } : undefined}>
            {EQUIPMENT_LABEL[k]}
          </button>
        ))}
      </Sheet>
      <Sheet open={sheet === 'mu'} onClose={() => setSheet(null)} title="Muscle Group">
        <button className="sheet-item" onClick={() => (setMu(null), setSheet(null))}>
          All Muscles
        </button>
        {(Object.keys(MUSCLE_LABEL) as Muscle[]).map((k) => (
          <button key={k} className="sheet-item" onClick={() => (setMu(k), setSheet(null))} style={k === mu ? { color: 'var(--accent-text)', fontWeight: 600 } : undefined}>
            {MUSCLE_LABEL[k]}
          </button>
        ))}
      </Sheet>

      {creating && (
        <ExerciseForm
          initialName={q}
          onClose={() => setCreating(false)}
          onSaved={(ex) => {
            setCreating(false);
            if (multi) setSelected((s) => [...s, ex.id]);
            else onPick([ex]);
          }}
        />
      )}
    </div>
  );
}
