import { useState } from 'react';
import { EQUIPMENT_LABEL, MUSCLE_LABEL, TYPE_LABEL } from '../data/exercises';
import { db, uid } from '../db';
import type { Equipment, Exercise, ExerciseType, Muscle } from '../types';
import { Icon } from './Icon';
import { Sheet, toast } from './ui';

export function ExerciseForm({
  existing,
  initialName = '',
  onClose,
  onSaved,
}: {
  existing?: Exercise;
  initialName?: string;
  onClose: () => void;
  onSaved: (ex: Exercise) => void;
}) {
  const [name, setName] = useState(existing?.name ?? initialName);
  const [equipment, setEquipment] = useState<Equipment>(existing?.equipment ?? 'none');
  const [primary, setPrimary] = useState<Muscle | null>(existing?.primary ?? null);
  const [secondary, setSecondary] = useState<Muscle[]>(existing?.secondary ?? []);
  const [type, setType] = useState<ExerciseType>(existing?.type ?? 'weight_reps');
  const [sheet, setSheet] = useState<'eq' | 'pri' | 'sec' | 'type' | null>(null);

  const save = async () => {
    if (!name.trim() || !primary) return;
    const ex: Exercise = {
      id: existing?.id ?? 'c-' + uid(),
      name: name.trim(),
      equipment,
      primary,
      secondary: secondary.filter((m) => m !== primary),
      type,
      custom: true,
    };
    await db.exercises.put(ex);
    toast(existing ? 'Exercise updated' : 'Exercise created');
    onSaved(ex);
  };

  const row = (label: string, value: string, which: typeof sheet) => (
    <button className="list-row" onClick={() => setSheet(which)}>
      <div className="grow">
        <div className="s">{label}</div>
        <div className="t" style={{ color: value === 'Select' ? 'var(--text-3)' : undefined }}>
          {value}
        </div>
      </div>
      <Icon name="right" size={18} className="chev" />
    </button>
  );

  const pick = <T,>(items: [T, string][], cur: T | null, set: (v: T) => void) =>
    items.map(([k, l]) => (
      <button
        key={String(k)}
        className="sheet-item"
        style={k === cur ? { color: 'var(--accent-text)', fontWeight: 600 } : undefined}
        onClick={() => {
          set(k);
          setSheet(null);
        }}
      >
        {l}
      </button>
    ));

  return (
    <div className="fullscreen" style={{ zIndex: 55 }}>
      <header className="nav">
        <div className="nav-l">
          <button className="nav-btn accent" onClick={onClose}>
            Cancel
          </button>
        </div>
        <div className="nav-title">{existing ? 'Edit Exercise' : 'Create Exercise'}</div>
        <div className="nav-r">
          <button className="nav-btn accent" style={{ fontWeight: 600, opacity: name.trim() && primary ? 1 : 0.4 }} onClick={save}>
            Save
          </button>
        </div>
      </header>

      <input className="title-input" placeholder="Exercise Name" value={name} autoFocus={!existing} onChange={(e) => setName(e.target.value)} />
      <div style={{ height: 12 }} />
      <div className="list">
        {row('Equipment', EQUIPMENT_LABEL[equipment], 'eq')}
        {row('Primary Muscle Group', primary ? MUSCLE_LABEL[primary] : 'Select', 'pri')}
        {row('Other Muscles', secondary.length ? secondary.map((m) => MUSCLE_LABEL[m]).join(', ') : 'Optional', 'sec')}
        {row('Exercise Type', TYPE_LABEL[type], 'type')}
      </div>
      {existing && (
        <p className="pad muted" style={{ fontSize: 13, marginTop: 14 }}>
          Changing the exercise type keeps your logged sets, but fields that no longer apply won't be shown.
        </p>
      )}

      <Sheet open={sheet === 'eq'} onClose={() => setSheet(null)} title="Equipment">
        {pick(Object.entries(EQUIPMENT_LABEL) as [Equipment, string][], equipment, setEquipment)}
      </Sheet>
      <Sheet open={sheet === 'pri'} onClose={() => setSheet(null)} title="Primary Muscle Group">
        {pick(Object.entries(MUSCLE_LABEL) as [Muscle, string][], primary, setPrimary)}
      </Sheet>
      <Sheet open={sheet === 'type'} onClose={() => setSheet(null)} title="Exercise Type">
        {pick(Object.entries(TYPE_LABEL) as [ExerciseType, string][], type, setType)}
      </Sheet>
      <Sheet open={sheet === 'sec'} onClose={() => setSheet(null)} title="Other Muscles">
        {(Object.entries(MUSCLE_LABEL) as [Muscle, string][])
          .filter(([k]) => k !== primary)
          .map(([k, l]) => {
            const on = secondary.includes(k);
            return (
              <button key={k} className="sheet-item" onClick={() => setSecondary((s) => (on ? s.filter((x) => x !== k) : [...s, k]))}>
                <span style={{ flex: 1 }}>{l}</span>
                {on && <Icon name="check" className="accent" />}
              </button>
            );
          })}
        <div className="pad" style={{ paddingTop: 8 }}>
          <button className="btn primary" onClick={() => setSheet(null)}>
            Done
          </button>
        </div>
      </Sheet>
    </div>
  );
}
