import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { actionSheet, Nav } from '../components/ui';
import { monthName } from '../lib/format';
import { useWorkouts } from '../lib/hooks';
import { weekStreak } from '../lib/stats';
import { useSettings } from '../store/settings';
import type { Workout } from '../types';

function dayKey(ts: number) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

export function Calendar() {
  const nav = useNavigate();
  const workouts = useWorkouts();
  const monday = useSettings((s) => s.weekStartsMonday);

  const byDay = useMemo(() => {
    const m = new Map<string, Workout[]>();
    for (const w of workouts) {
      const k = dayKey(w.start);
      m.set(k, [...(m.get(k) ?? []), w]);
    }
    return m;
  }, [workouts]);

  const months = useMemo(() => {
    const now = new Date();
    const oldest = workouts.length ? new Date(workouts[workouts.length - 1].start) : now;
    const count = Math.max(3, (now.getFullYear() - oldest.getFullYear()) * 12 + now.getMonth() - oldest.getMonth() + 1);
    return Array.from({ length: Math.min(count, 60) }, (_, i) => new Date(now.getFullYear(), now.getMonth() - i, 1));
  }, [workouts]);

  const todayKey = dayKey(Date.now());
  const dows = monday ? ['M', 'T', 'W', 'T', 'F', 'S', 'S'] : ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  const thisYear = workouts.filter((w) => new Date(w.start).getFullYear() === new Date().getFullYear()).length;

  const open = (ws: Workout[]) => {
    if (ws.length === 1) return nav(`/workout/${ws[0].id}`);
    actionSheet(ws.map((w) => ({ label: w.name, onClick: () => nav(`/workout/${w.id}`) })));
  };

  return (
    <div className="page no-tabs">
      <Nav back title="Calendar" />
      <div className="kv" style={{ padding: '14px 16px 4px', margin: 0 }}>
        <div>
          <div className="k">Streak</div>
          <div className="v">{weekStreak(workouts, monday)} weeks</div>
        </div>
        <div>
          <div className="k">This year</div>
          <div className="v">{thisYear} workouts</div>
        </div>
      </div>
      {months.map((m) => {
        const first = (m.getDay() + (monday ? 6 : 0)) % 7;
        const days = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
        return (
          <div className="cal-month" key={m.getTime()}>
            <h3>
              {monthName(m.getMonth())} {m.getFullYear()}
            </h3>
            <div className="cal-grid">
              {dows.map((d, i) => (
                <div className="dow" key={i}>
                  {d}
                </div>
              ))}
              {Array.from({ length: first }, (_, i) => (
                <div key={'b' + i} />
              ))}
              {Array.from({ length: days }, (_, i) => {
                const k = `${m.getFullYear()}-${m.getMonth()}-${i + 1}`;
                const ws = byDay.get(k);
                return (
                  <button key={k} className={'cal-day' + (ws ? ' on' : '') + (k === todayKey ? ' today' : '')} onClick={() => ws && open(ws)}>
                    {i + 1}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
