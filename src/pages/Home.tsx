import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckInSheet } from '../components/CheckIn';
import { Icon } from '../components/Icon';
import { WorkoutCard } from '../components/WorkoutCard';
import { fmtDuration, fmtVolume } from '../lib/format';
import { useExerciseMap, useWorkoutsLoaded } from '../lib/hooks';
import { startWorkout } from '../lib/start';
import { startOfWeek, workoutRecords, workoutVolume } from '../lib/stats';
import { useActive } from '../store/active';
import { useSettings } from '../store/settings';
import { useClassicAllowed, useNewLook } from '../lib/look';
import { HomeNew } from './HomeNew';

export function Home() {
  return useNewLook() ? <HomeNew /> : <HomeClassic />;
}

function HomeClassic() {
  const nav = useNavigate();
  const { workouts, loaded } = useWorkoutsLoaded();
  const exMap = useExerciseMap();
  const settings = useSettings();
  const active = useActive((s) => s.workout);
  const [limit, setLimit] = useState(15);
  const [checkIn, setCheckIn] = useState(false);
  const classicAllowed = useClassicAllowed();

  const week = useMemo(() => {
    const from = startOfWeek(Date.now(), settings.weekStartsMonday);
    const ws = workouts.filter((w) => w.start >= from);
    return {
      count: ws.length,
      time: ws.reduce((a, w) => a + (w.end - w.start) / 1000, 0),
      volume: ws.reduce((a, w) => a + workoutVolume(w, exMap), 0),
    };
  }, [workouts, exMap, settings.weekStartsMonday]);

  const shown = workouts.slice(0, limit);

  return (
    <div className={'page' + (active ? ' has-mini' : '')} style={{ paddingTop: 'calc(var(--safe-top) + 8px)' }}>
      <div style={{ display: 'flex', alignItems: 'center', paddingRight: 8 }}>
        <h1 className="big-title" style={{ flex: 1 }}>
          Home
        </h1>
        <button className="nav-btn" onClick={() => nav('/search')} aria-label="Search workouts">
          <Icon name="search" />
        </button>
        <button className="nav-btn" onClick={() => setCheckIn(true)} aria-label="Gym check-in code">
          <Icon name="qr" />
        </button>
        <button className="nav-btn" onClick={() => nav('/profile/calendar')} aria-label="Calendar">
          <Icon name="calendar" />
        </button>
      </div>
      <CheckInSheet open={checkIn} onClose={() => setCheckIn(false)} />

      {classicAllowed && !settings.newLookOffered && (
        <div className="tip new-look-tip">
          <b>Ironwood has a new look.</b> Try it now; you can switch back any time in Settings.
          <div className="row-btns" style={{ padding: 0, marginTop: 10 }}>
            <button className="btn primary sm" onClick={() => settings.set({ ui: 'new', newLookOffered: true })}>
              Try the New Look
            </button>
            <button className="btn secondary sm" onClick={() => settings.set({ newLookOffered: true })}>
              Not Now
            </button>
          </div>
        </div>
      )}

      {loaded && workouts.length > 0 && (
        <div className="kv" style={{ padding: '0 16px 14px', borderBottom: '8px solid var(--bg-2)', margin: 0 }}>
          <div>
            <div className="k">This week</div>
            <div className="v">
              {week.count} workout{week.count === 1 ? '' : 's'}
            </div>
          </div>
          <div>
            <div className="k">Time</div>
            <div className="v">{fmtDuration(week.time)}</div>
          </div>
          <div>
            <div className="k">Volume</div>
            <div className="v">{fmtVolume(week.volume, settings.weightUnit)}</div>
          </div>
        </div>
      )}

      {loaded && workouts.length === 0 && (
        <div className="empty">
          <Icon name="dumbbell" size={44} stroke={1.5} />
          <h3>No workouts yet</h3>
          Your logged workouts show up here.
          <div style={{ marginTop: 18 }}>
            <button className="btn primary" style={{ maxWidth: 240, margin: '0 auto' }} onClick={() => (active ? nav('/log') : startWorkout(nav))}>
              {active ? 'Resume Workout' : 'Start Empty Workout'}
            </button>
          </div>
        </div>
      )}

      {shown.map((w) => (
        <WorkoutCard key={w.id} w={w} exMap={exMap} prs={workoutRecords(w, workouts, exMap)} />
      ))}

      {workouts.length > limit && (
        <div className="pad" style={{ padding: 16 }}>
          <button className="btn secondary" onClick={() => setLimit((l) => l + 20)}>
            Load more
          </button>
        </div>
      )}
    </div>
  );
}
