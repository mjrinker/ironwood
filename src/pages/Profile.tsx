import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { db } from '../db';
import { Link, useNavigate } from 'react-router-dom';
import { BarChart } from '../components/Charts';
import { Icon } from '../components/Icon';
import { UserAvatar, WorkoutCard } from '../components/WorkoutCard';
import { Seg } from '../components/ui';
import { fmtBodyWeight, fmtDuration, fmtVolume, shortMonth, toDisplayWeight } from '../lib/format';
import { useNewLook } from '../lib/look';
import { HistoryCard } from './HomeNew';
import { useExerciseMap, useWorkouts } from '../lib/hooks';
import { shiftWeek, startOfWeek, weekStreak, workoutRecords, workoutReps, workoutVolume } from '../lib/stats';
import { useActive } from '../store/active';
import { useSettings } from '../store/settings';

type Metric = 'duration' | 'volume' | 'reps';

export function Profile() {
  const nav = useNavigate();
  const workouts = useWorkouts();
  const exMap = useExerciseMap();
  const settings = useSettings();
  const active = useActive((s) => s.workout);
  const [metric, setMetric] = useState<Metric>('duration');
  const [sel, setSel] = useState<number | null>(null);
  const [limit, setLimit] = useState(10);
  const newLook = useNewLook();
  const latestWeight = useLiveQuery(async () => (await db.measurements.orderBy('date').reverse().toArray()).find((m) => m.values.weight != null), []);

  const weeks = useMemo(() => {
    const now = startOfWeek(Date.now(), settings.weekStartsMonday);
    const out = Array.from({ length: 12 }, (_, i) => ({ start: shiftWeek(now, i - 11), duration: 0, volume: 0, reps: 0, count: 0 }));
    for (const w of workouts) {
      const ws = startOfWeek(w.start, settings.weekStartsMonday);
      const b = out.find((o) => o.start === ws);
      if (!b) continue;
      b.count++;
      b.duration += (w.end - w.start) / 3600000;
      b.volume += toDisplayWeight(workoutVolume(w, exMap), settings.weightUnit);
      b.reps += workoutReps(w);
    }
    return out;
  }, [workouts, exMap, settings.weekStartsMonday, settings.weightUnit]);

  const streak = weekStreak(workouts, settings.weekStartsMonday);
  const focus = sel != null ? weeks[sel] : weeks[weeks.length - 1];
  const focusLabel = sel != null ? `Week of ${new Date(focus.start).getDate()} ${shortMonth(new Date(focus.start).getMonth())}` : 'This week';
  const focusValue =
    metric === 'duration' ? fmtDuration(focus.duration * 3600) : metric === 'volume' ? `${Math.round(focus.volume).toLocaleString()} ${settings.weightUnit}` : `${focus.reps} reps`;

  const chart = (
    <BarChart
      key={metric}
      data={weeks.map((w) => {
        const d = new Date(w.start);
        return { label: `${d.getDate()} ${shortMonth(d.getMonth())}`, value: w[metric] };
      })}
      onSelect={setSel}
      format={metric === 'duration' ? (h) => (h >= 1 ? `${Math.round(h * 10) / 10}h` : `${Math.round(h * 60)}m`) : undefined}
    />
  );
  const metricSeg = (
    <Seg
      value={metric}
      onChange={(m) => setMetric(m)}
      options={[
        ['duration', 'Duration'],
        ['volume', 'Volume'],
        ['reps', 'Reps'],
      ]}
    />
  );

  if (newLook) {
    const total = workouts.reduce((a, w) => a + (w.end - w.start) / 1000, 0);
    const since = workouts.length ? new Date(workouts[workouts.length - 1].start) : null;
    const trained = new Set(workouts.flatMap((w) => w.exerciseIds)).size;
    const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
    const thisMonth = workouts.filter((w) => w.start >= monthStart).length;
    const lastWeight = latestWeight ? `${fmtBodyWeight(latestWeight.values.weight!, settings.bodyWeightUnit)} · ${new Date(latestWeight.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : null;
    return (
      <div className={'page profile-new' + (active ? ' has-mini' : '')} style={{ paddingTop: 'calc(var(--safe-top) + 8px)' }}>
        <div className="home-head">
          <h1 className="big-title">Profile</h1>
          <button className="round-btn" onClick={() => nav('/settings')} aria-label="Settings">
            <Icon name="gear" size={21} />
          </button>
        </div>

        <div className="g-card me-card">
          <div className="me">
            <UserAvatar size={56} />
            <div className="grow">
              <div className="name">{settings.name || 'Your name'}</div>
              <div className="sub">
                {since ? `Training since ${since.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}` : (
                  <Link to="/settings">Set your name in Settings</Link>
                )}
              </div>
            </div>
          </div>
          <div className="me-stats">
            <div>
              <div className="v">{workouts.length}</div>
              <div className="k">Workouts</div>
            </div>
            <div>
              <div className="v">{streak}</div>
              <div className="k">Week streak</div>
            </div>
            <div>
              <div className="v">{Math.round(total / 3600)}h</div>
              <div className="k">Trained</div>
            </div>
          </div>
        </div>

        <div className="g-card chart-card">
          <div className="cc-head">
            <div>
              <div className="v">{focusValue}</div>
              <div className="k">{focusLabel}</div>
            </div>
          </div>
          <div className="chart-box">{chart}</div>
          {metricSeg}
        </div>

        <div className="g-card nav-card">
          {[
            { to: '/profile/stats', icon: 'chart' as const, t: 'Statistics', s: 'Muscles, records and trends' },
            { to: '/exercises', icon: 'dumbbell' as const, t: 'Exercises', s: trained ? `${trained} trained so far` : 'Your exercise library' },
            { to: '/profile/measures', icon: 'ruler' as const, t: 'Measures', s: lastWeight ?? 'Body weight and measurements' },
            { to: '/profile/calendar', icon: 'calendar' as const, t: 'Calendar', s: `${thisMonth} workout${thisMonth === 1 ? '' : 's'} in ${new Date().toLocaleDateString(undefined, { month: 'long' })}` },
          ].map((x) => (
            <Link key={x.to} to={x.to} className="nav-row">
              <span className="ic">
                <Icon name={x.icon} size={20} />
              </span>
              <span className="grow">
                <span className="t">{x.t}</span>
                <span className="s">{x.s}</span>
              </span>
              <Icon name="right" size={18} className="chev" />
            </Link>
          ))}
        </div>

        <div className="g-section">Workouts</div>
        {workouts.length === 0 && <div className="muted pad">Nothing logged yet.</div>}
        {workouts.slice(0, limit).map((w) => (
          <HistoryCard key={w.id} w={w} records={workoutRecords(w, workouts, exMap).length} volume={fmtVolume(workoutVolume(w, exMap), settings.weightUnit)} />
        ))}
        {workouts.length > limit && (
          <div style={{ padding: 16 }}>
            <button className="btn secondary" onClick={() => setLimit((l) => l + 20)}>
              Load more
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={'page' + (active ? ' has-mini' : '')} style={{ paddingTop: 'calc(var(--safe-top) + 8px)' }}>
      <div style={{ display: 'flex', alignItems: 'center', paddingRight: 8 }}>
        <h1 className="big-title" style={{ flex: 1 }}>
          Profile
        </h1>
        <button className="nav-btn" onClick={() => nav('/settings')} aria-label="Settings">
          <Icon name="gear" />
        </button>
      </div>

      <div className="profile-head">
        <UserAvatar size={64} />
        <div>
          <div className="name">{settings.name || 'Set your name in Settings'}</div>
          <div className="nums">
            <div>
              <div className="k">Workouts</div>
              <div className="v">{workouts.length}</div>
            </div>
            <div>
              <div className="k">Streak</div>
              <div className="v">
                {streak} week{streak === 1 ? '' : 's'}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="chart-summary" style={{ marginTop: 18 }}>
        <span className="v">{focusValue}</span>
        <span className="k">{focusLabel}</span>
      </div>
      <div className="chart-box">
        <BarChart
          key={metric}
          data={weeks.map((w) => {
            const d = new Date(w.start);
            return { label: `${d.getDate()} ${shortMonth(d.getMonth())}`, value: w[metric] };
          })}
          onSelect={setSel}
          format={metric === 'duration' ? (h) => (h >= 1 ? `${Math.round(h * 10) / 10}h` : `${Math.round(h * 60)}m`) : undefined}
        />
      </div>
      <div style={{ marginTop: 10 }}>
        <Seg
          value={metric}
          onChange={(m) => setMetric(m)}
          options={[
            ['duration', 'Duration'],
            ['volume', 'Volume'],
            ['reps', 'Reps'],
          ]}
        />
      </div>

      <div className="section-label">Dashboard</div>
      <div className="dash-grid">
        <Link to="/profile/stats">
          <Icon name="chart" /> Statistics
        </Link>
        <Link to="/exercises">
          <Icon name="dumbbell" /> Exercises
        </Link>
        <Link to="/profile/measures">
          <Icon name="ruler" /> Measures
        </Link>
        <Link to="/profile/calendar">
          <Icon name="calendar" /> Calendar
        </Link>
      </div>

      <div className="section-label" style={{ marginTop: 26 }}>
        Workouts
      </div>
      {workouts.length === 0 && <div className="muted pad">Nothing logged yet.</div>}
      <div style={{ borderTop: '8px solid var(--bg-2)' }}>
        {workouts.slice(0, limit).map((w) => (
          <WorkoutCard key={w.id} w={w} exMap={exMap} prs={workoutRecords(w, workouts, exMap)} />
        ))}
      </div>
      {workouts.length > limit && (
        <div style={{ padding: 16 }}>
          <button className="btn secondary" onClick={() => setLimit((l) => l + 20)}>
            Load more
          </button>
        </div>
      )}
    </div>
  );
}
