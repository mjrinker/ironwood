import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Nav, toast, Toggle } from '../components/ui';
import { BUILTIN_EXERCISES } from '../data/exercises';
import { importPlan } from '../lib/packs';
import { buildSplit, SPLIT_NAMES, WEEKDAYS, type Answers, type Emphasis, type Setup, type TrainTime } from '../lib/splitBuilder';
import type { PackGoal, PackLevel } from '../lib/pack';
import { PlanView, usePackPlan } from './ImportPack';

const KEY = 'ironwood-builder';
const DEFAULTS: Answers = { goal: 'hypertrophy', level: 'intermediate', days: [0, 2, 4], minutes: 60, setup: 'gym', emphasis: 'balanced', time: 'evening' };

type Opt<T> = [T, string, string?];
const GOALS: Opt<PackGoal>[] = [
  ['hypertrophy', 'Build muscle', 'Size and shape: moderate reps, plenty of sets.'],
  ['strength', 'Get stronger', 'Lift heavier: low reps on the big lifts, longer rests.'],
  ['general', 'General fitness', 'A bit of everything, without living in the gym.'],
  ['endurance', 'Muscular endurance', 'Higher reps and short rests.'],
];
const LEVELS: Opt<PackLevel>[] = [
  ['beginner', 'New to lifting', "Under a year, or it's been a long break."],
  ['intermediate', 'Some experience', 'A year or more of steady training.'],
  ['advanced', 'Experienced', 'Several years; progress comes slowly now.'],
];
const SETUPS: Opt<Setup>[] = [
  ['gym', 'Full gym', 'Barbells, dumbbells, cables and machines.'],
  ['home', 'Home gym', 'Barbell and rack, dumbbells, a bench and a pull-up bar.'],
  ['dumbbells', 'Dumbbells', 'Dumbbells and a bench.'],
  ['bodyweight', 'No equipment', 'Bodyweight only.'],
];
const EMPHASES: Opt<Emphasis>[] = [
  ['balanced', 'Balanced', 'Everything equally.'],
  ['upper', 'Upper body'],
  ['lower', 'Legs'],
  ['glutes', 'Glutes'],
  ['arms', 'Arms'],
];
const TIMES: Opt<TrainTime>[] = [
  ['morning', 'Morning', 'Adds a warm-up set to the first lift.'],
  ['midday', 'Midday'],
  ['evening', 'Evening'],
  ['varies', 'It varies'],
];
const MINUTES = [30, 45, 60, 75, 90];

function load(): Answers {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}'), split: undefined };
  } catch {
    return DEFAULTS;
  }
}

export function SplitBuilder() {
  const nav = useNavigate();
  const [a, setA] = useState<Answers>(load);
  const [step, setStep] = useState(0);
  const [adding, setAdding] = useState(false);
  const set = (p: Partial<Answers>) => setA((x) => ({ ...x, ...p, split: 'split' in p ? p.split : undefined }));

  const choose = <T extends string>(value: T, opts: Opt<T>[], on: (v: T) => void) => (
    <div className="list">
      {opts.map(([v, label, sub]) => (
        <button key={v} className={'list-row' + (v === value ? ' selected' : '')} onClick={() => on(v)}>
          {v === value && <span className="sel-bar" />}
          <div className="grow">
            <div className="t">{label}</div>
            {sub && <div className="s">{sub}</div>}
          </div>
          {v === value && <Icon name="check" size={20} style={{ color: 'var(--accent)' }} />}
        </button>
      ))}
    </div>
  );

  const steps: { title: string; body: React.ReactNode; ok?: boolean; hint?: string }[] = [
    { title: "What's your main goal?", body: choose(a.goal, GOALS, (goal) => set({ goal })) },
    { title: 'How much have you trained?', body: choose(a.level, LEVELS, (level) => set({ level })) },
    {
      title: 'Which days can you train?',
      ok: a.days.length >= 2 && a.days.length <= 6,
      hint: a.days.length < 2 ? 'Pick at least two days.' : a.days.length > 6 ? 'Leave at least one rest day.' : `${a.days.length} days a week`,
      body: (
        <div className="day-pick">
          {WEEKDAYS.map((d, i) => (
            <button key={d} className={'chip' + (a.days.includes(i) ? ' on' : '')} onClick={() => set({ days: a.days.includes(i) ? a.days.filter((x) => x !== i) : [...a.days, i].sort() })}>
              {d}
            </button>
          ))}
        </div>
      ),
    },
    {
      title: 'How long is a session?',
      body: choose(
        String(a.minutes),
        MINUTES.map((m) => [String(m), `${m} minutes`] as Opt<string>),
        (m) => set({ minutes: Number(m) }),
      ),
    },
    {
      title: 'What equipment do you have?',
      body: (
        <>
          {choose(a.setup, SETUPS, (setup) => set({ setup }))}
          {(a.setup === 'dumbbells' || a.setup === 'bodyweight') && (
            <label className="list-row">
              <div className="grow t">I have a pull-up bar</div>
              <Toggle on={!!a.pullUpBar} onChange={(pullUpBar) => set({ pullUpBar })} />
            </label>
          )}
        </>
      ),
    },
    { title: 'Anything to focus on?', body: choose(a.emphasis, EMPHASES, (emphasis) => set({ emphasis })) },
    { title: 'When do you usually train?', body: choose(a.time, TIMES, (time) => set({ time })) },
  ];
  const done = step >= steps.length;
  const result = useMemo(() => (done ? buildSplit(a, BUILTIN_EXERCISES) : null), [done, a]);
  const plan = usePackPlan(result?.pack ?? null);

  const next = () => {
    if (step === steps.length - 1) localStorage.setItem(KEY, JSON.stringify({ ...a, split: undefined }));
    setStep(step + 1);
    window.scrollTo(0, 0);
  };
  const back = () => (step === 0 ? nav(-1) : setStep(step - 1));

  const add = async () => {
    if (!plan || adding) return;
    setAdding(true);
    try {
      const folder = await importPlan(plan);
      toast(`Added to “${folder.name}”`);
      nav('/workout');
    } catch (e) {
      toast((e as Error).message);
      setAdding(false);
    }
  };

  if (done && result)
    return (
      <div className="page no-tabs">
        <Nav back={back} title="Your Split" />
        <div className="pad pack-head">
          <h1>{SPLIT_NAMES[result.split]}</h1>
          <div className="muted">
            {a.days.map((d) => WEEKDAYS[d]).join(', ')} · about {a.minutes} min
          </div>
        </div>
        {result.options.length > 1 && (
          <div className="chips">
            {result.options.map((k, i) => (
              <button key={k} className={'chip' + (k === result.split ? ' on' : '')} onClick={() => set({ split: k })}>
                {SPLIT_NAMES[k]}
                {i === 0 ? ' ★' : ''}
              </button>
            ))}
          </div>
        )}
        <div className="tip">
          {result.notes.map((n, i) => (
            <div key={i} style={i ? { marginTop: 6 } : undefined}>
              {n}
            </div>
          ))}
        </div>
        <div className="pad" style={{ margin: '12px 0' }}>
          <button className="btn primary" onClick={add} disabled={!plan || adding}>
            <Icon name="plus" size={20} /> Add to My Routines
          </button>
        </div>
        {plan && <PlanView plan={plan} />}
        <p className="faint pad" style={{ fontSize: 13, textAlign: 'center', margin: '12px 0 28px' }}>
          Swap or add exercises after adding: these are normal routines.
        </p>
      </div>
    );

  const s = steps[step];
  return (
    <div className="page no-tabs">
      <Nav back={back} title="Build My Split" />
      <div className="builder-progress">
        <div style={{ width: `${((step + 1) / steps.length) * 100}%` }} />
      </div>
      <h2 className="pad builder-q">{s.title}</h2>
      {s.body}
      {s.hint && <p className="pad muted" style={{ marginTop: 10 }}>{s.hint}</p>}
      <div className="pad" style={{ margin: '20px 0' }}>
        <button className="btn primary" onClick={next} disabled={s.ok === false}>
          {step === steps.length - 1 ? 'Build My Split' : 'Next'}
        </button>
      </div>
    </div>
  );
}
