import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { ExAvatar, Nav, toast, Toggle } from '../components/ui';
import { BUILTIN_EXERCISES } from '../data/exercises';
import { db } from '../db';
import { useExerciseMap } from '../lib/hooks';
import { PACK_FORMAT, PACK_VERSION, type PackGoal } from '../lib/pack';
import { planPack } from '../lib/packs';
import { FOCUS_NAMES, FOCUSES, randomWorkout, swapExercise, type Focus, type RandomOptions, type RandomWorkout as Generated, type Setup } from '../lib/splitBuilder';
import { startWorkout } from '../lib/start';
import { setLine } from './ImportPack';

const KEY = 'ironwood-random';
const BUILDER_KEY = 'ironwood-builder';

const SETUPS: [Setup, string][] = [
  ['gym', 'Full Gym'],
  ['home', 'Home Gym'],
  ['dumbbells', 'Dumbbells'],
  ['bodyweight', 'No Equipment'],
];
const GOALS: [PackGoal, string][] = [
  ['hypertrophy', 'Muscle'],
  ['strength', 'Strength'],
  ['general', 'General'],
  ['endurance', 'Endurance'],
];
const MINUTES = [30, 45, 60, 75, 90];

/** Last time's choices, else the split builder's answers (equipment, goal, level, length). */
function load(): RandomOptions {
  const read = (k: string) => {
    try {
      return JSON.parse(localStorage.getItem(k) ?? '{}') as Partial<RandomOptions>;
    } catch {
      return {};
    }
  };
  const b = read(BUILDER_KEY);
  const base: RandomOptions = { focus: 'any', minutes: 45, setup: 'gym', goal: 'hypertrophy' };
  for (const k of ['minutes', 'setup', 'goal', 'level', 'pullUpBar'] as const) if (b[k] != null) Object.assign(base, { [k]: b[k] });
  const { avoid: _a, ...saved } = read(KEY);
  return { ...base, ...saved };
}

export function RandomWorkout() {
  const nav = useNavigate();
  const exMap = useExerciseMap();
  const [opts, setOpts] = useState<RandomOptions>(load);
  const [w, setW] = useState<Generated | null>(null);
  const [starting, setStarting] = useState(false);
  const byName = useMemo(() => new Map(BUILTIN_EXERCISES.map((e) => [e.name, e])), []);

  // What the last two workouts had, so a random one leans toward something different.
  const avoid = useLiveQuery(async () => {
    const recent = await db.workouts.orderBy('start').reverse().limit(2).toArray();
    const ids = new Set(recent.flatMap((x) => x.exercises.map((e) => e.exerciseId)));
    return BUILTIN_EXERCISES.filter((e) => ids.has(e.id)).map((e) => e.name);
  }, []);

  const full = useMemo(() => ({ ...opts, avoid: avoid ?? [] }), [opts, avoid]);
  const roll = () => setW(randomWorkout(full, BUILTIN_EXERCISES));
  useEffect(() => {
    if (avoid === undefined) return;
    localStorage.setItem(KEY, JSON.stringify(opts));
    setW(randomWorkout(full, BUILTIN_EXERCISES));
  }, [full, opts, avoid]);

  const set = (p: Partial<RandomOptions>) => setOpts((o) => ({ ...o, ...p }));
  const swap = (i: number) => {
    if (!w) return;
    const next = swapExercise(w, i, full, BUILTIN_EXERCISES);
    if (next === w) toast('Nothing else fits this spot with your equipment');
    setW(next);
  };

  const start = async () => {
    if (!w || starting) return;
    setStarting(true);
    try {
      const plan = await planPack({ format: PACK_FORMAT, version: PACK_VERSION, title: w.title, routines: [{ title: w.title, exercises: w.exercises.map((x) => x.out) }] });
      await startWorkout(nav, { name: w.title, exercises: plan.routines[0].exercises });
    } finally {
      setStarting(false);
    }
  };

  const chips = <T extends string | number>(value: T, list: [T, string][], on: (v: T) => void, label: string) => (
    <div className="chips" role="group" aria-label={label}>
      {list.map(([v, l]) => (
        <button key={String(v)} className={'chip' + (v === value ? ' on' : '')} aria-pressed={v === value} onClick={() => on(v)}>
          {l}
        </button>
      ))}
    </div>
  );

  return (
    <div className="page no-tabs">
      <Nav back up="/workout" title="Random Workout" />

      <div className="section-label">Focus</div>
      {chips<Focus | 'any'>(opts.focus, [['any', 'Surprise Me'], ...FOCUSES.map((f): [Focus, string] => [f, FOCUS_NAMES[f]])], (focus) => set({ focus }), 'Focus')}
      <div className="section-label">Length</div>
      {chips(opts.minutes, MINUTES.map((m): [number, string] => [m, `${m} min`]), (minutes) => set({ minutes }), 'Length')}
      <div className="section-label">Equipment</div>
      {chips(opts.setup, SETUPS, (setup) => set({ setup }), 'Equipment')}
      {(opts.setup === 'dumbbells' || opts.setup === 'bodyweight') && (
        <div className="list" style={{ marginTop: 4 }}>
          <label className="list-row">
            <div className="grow t">I have a pull-up bar</div>
            <Toggle on={!!opts.pullUpBar} onChange={(pullUpBar) => set({ pullUpBar })} />
          </label>
        </div>
      )}
      <div className="section-label">Goal</div>
      {chips(opts.goal, GOALS, (goal) => set({ goal }), 'Goal')}

      {w && (
        <>
          <div className="section-head" style={{ marginTop: 18 }}>
            <h2>
              {w.title.replace(/^Random /, '')}
              <span className="muted" style={{ fontSize: 15, fontWeight: 400 }}>
                {' '}
                · about {w.minutes} min
              </span>
            </h2>
            <button className="nav-btn" onClick={roll} aria-label="Shuffle workout">
              <Icon name="shuffle" />
            </button>
          </div>
          <div className="list random-list">
            {w.exercises.map((x, i) => {
              const ex = (x.out.id && exMap.get(x.out.id)) || byName.get(x.out.exercise);
              const sets = x.out.sets.map((s, k) => ({ id: String(k), type: s.type ?? 'normal', reps: s.reps, repsMax: s.repsMax, duration: s.durationSeconds, done: false }));
              return (
                <div key={i} className="list-row">
                  <ExAvatar ex={ex} size="sm" />
                  <div className="grow">
                    <div className="t">{ex?.name ?? x.out.exercise}</div>
                    <div className="s">{setLine(sets)}</div>
                  </div>
                  <button className="nav-btn" onClick={() => swap(i)} aria-label={`Swap ${ex?.name ?? x.out.exercise}`}>
                    <Icon name="swap" size={20} />
                  </button>
                </div>
              );
            })}
          </div>
          <div className="pad" style={{ display: 'flex', gap: 10, margin: '16px 0 28px' }}>
            <button className="btn secondary" style={{ flex: 1 }} onClick={roll}>
              <Icon name="shuffle" size={20} /> Shuffle
            </button>
            <button className="btn primary" style={{ flex: 2 }} onClick={start} disabled={starting || !w.exercises.length}>
              <Icon name="play" size={20} /> Start Workout
            </button>
          </div>
        </>
      )}
    </div>
  );
}
