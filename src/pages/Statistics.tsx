import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExAvatar, Nav, Seg } from '../components/ui';
import { MUSCLE_LABEL } from '../data/exercises';
import { fmtDuration, fmtVolume } from '../lib/format';
import { useExerciseMap, useWorkouts } from '../lib/hooks';
import { workoutSetCount, workoutVolume } from '../lib/stats';
import { useSettings } from '../store/settings';
import type { Muscle } from '../types';

type Range = '30' | '90' | '365' | 'all';
const DAY = 86400000;

export function Statistics() {
  const workouts = useWorkouts();
  const exMap = useExerciseMap();
  const settings = useSettings();
  const [range, setRange] = useState<Range>('30');

  const data = useMemo(() => {
    const from = range === 'all' ? 0 : Date.now() - Number(range) * DAY;
    const ws = workouts.filter((w) => w.start >= from);
    const muscles = new Map<Muscle, number>();
    const exCount = new Map<string, number>();
    for (const w of ws)
      for (const we of w.exercises) {
        const ex = exMap.get(we.exerciseId);
        const n = we.sets.filter((s) => s.done && s.type !== 'warmup').length;
        exCount.set(we.exerciseId, (exCount.get(we.exerciseId) ?? 0) + n);
        if (!ex) continue;
        muscles.set(ex.primary, (muscles.get(ex.primary) ?? 0) + n);
        for (const m of ex.secondary) muscles.set(m, (muscles.get(m) ?? 0) + n * 0.5);
      }
    const mList = [...muscles.entries()].filter(([m]) => m !== 'cardio' && m !== 'other').sort((a, b) => b[1] - a[1]);
    const mMax = mList[0]?.[1] ?? 1;
    return {
      count: ws.length,
      time: ws.reduce((a, w) => a + (w.end - w.start) / 1000, 0),
      volume: ws.reduce((a, w) => a + workoutVolume(w, exMap), 0),
      sets: ws.reduce((a, w) => a + workoutSetCount(w), 0),
      muscles: mList.map(([m, v]) => ({ m, v, pct: (v / mMax) * 100 })),
      top: [...exCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8),
    };
  }, [workouts, exMap, range]);

  return (
    <div className="page no-tabs">
      <Nav back title="Statistics" />
      <div style={{ marginTop: 12 }}>
        <Seg
          value={range}
          onChange={setRange}
          options={[
            ['30', '30 days'],
            ['90', '3 months'],
            ['365', '1 year'],
            ['all', 'All time'],
          ]}
        />
      </div>

      <div className="kv" style={{ padding: '18px 16px 0', flexWrap: 'wrap', rowGap: 12 }}>
        <div>
          <div className="k">Workouts</div>
          <div className="v">{data.count}</div>
        </div>
        <div>
          <div className="k">Duration</div>
          <div className="v">{fmtDuration(data.time)}</div>
        </div>
        <div>
          <div className="k">Volume</div>
          <div className="v">{fmtVolume(data.volume, settings.weightUnit)}</div>
        </div>
        <div>
          <div className="k">Sets</div>
          <div className="v">{data.sets}</div>
        </div>
      </div>

      <div className="section-label">Sets per muscle group</div>
      {data.muscles.length === 0 && <div className="pad muted">No sets in this period.</div>}
      {data.muscles.map(({ m, v, pct }) => (
        <div className="hbar" key={m}>
          <span>{MUSCLE_LABEL[m]}</span>
          <div className="bar">
            <div style={{ width: pct + '%' }} />
          </div>
          <span className="n">{Math.round(v)}</span>
        </div>
      ))}
      <p className="pad faint" style={{ fontSize: 12, marginTop: 6 }}>
        Working sets. Secondary muscles count as half a set.
      </p>

      <div className="section-label">Most trained exercises</div>
      <div className="list">
        {data.top.map(([id, n]) => {
          const ex = exMap.get(id);
          return (
            <Link to={`/exercise/${id}`} className="list-row" key={id}>
              <ExAvatar ex={ex} size="sm" />
              <div className="grow t" style={{ fontSize: 15 }}>
                {ex?.name ?? 'Deleted exercise'}
              </div>
              <span className="val">{n} sets</span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
