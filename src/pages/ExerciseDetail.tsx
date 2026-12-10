import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { LineChart } from '../components/Charts';
import { ExerciseForm } from '../components/ExerciseForm';
import { Icon } from '../components/Icon';
import { actionSheet, confirmDanger, ExAvatar, ExerciseMotion, Nav, Seg, toast } from '../components/ui';
import { exerciseMedia } from '../data/exerciseMedia';
import { EQUIPMENT_LABEL, MUSCLE_LABEL, TYPE_LABEL } from '../data/exercises';
import { db } from '../db';
import { fmtClock, fmtDate, toDisplayDistance, toDisplayWeight, trimNum } from '../lib/format';
import { useExerciseMap, useWorkouts } from '../lib/hooks';
import { fmtSet, SET_TYPE_TAG } from '../lib/setfmt';
import { bestOf, isCounted, RECORD_LABEL, recordKeysFor, setVolume, workingSetNumber, type RecordKey } from '../lib/stats';
import { useSettings } from '../store/settings';
import type { WSet } from '../types';

type ChartKey = RecordKey | 'sessionVolume' | 'totalReps';

export function ExerciseDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const exMap = useExerciseMap();
  const workouts = useWorkouts();
  const settings = useSettings();
  const ex = exMap.get(id!);
  const [tab, setTab] = useState<'summary' | 'history'>('summary');
  const [editing, setEditing] = useState(false);

  const sessions = useMemo(
    () =>
      workouts
        .filter((w) => w.exerciseIds.includes(id!))
        .map((w) => ({ w, sets: w.exercises.filter((e) => e.exerciseId === id).flatMap((e) => e.sets.filter((s) => s.done)) }))
        .filter((s) => s.sets.length),
    [workouts, id],
  );

  const chartKeys: ChartKey[] = useMemo(() => {
    if (!ex) return [];
    const base: ChartKey[] = recordKeysFor(ex.type);
    if (ex.type === 'weight_reps' || ex.type === 'weighted_bodyweight') return [...base, 'sessionVolume', 'totalReps'];
    if (ex.type === 'reps_only' || ex.type === 'assisted_bodyweight') return [...base, 'totalReps'];
    return base;
  }, [ex]);
  const [chartKey, setChartKey] = useState<ChartKey | null>(null);
  const ck = chartKey ?? chartKeys[0];

  if (!ex) return <div className="page no-tabs"><Nav back up="/exercises" title="Exercise" /><div className="empty">Exercise not found.</div></div>;

  const fmtMetric = (k: ChartKey, v: number) => {
    if (k === 'heaviest' || k === 'oneRm' || k === 'setVolume' || k === 'sessionVolume') return `${trimNum(toDisplayWeight(v, settings.weightUnit), 1)} ${settings.weightUnit}`;
    if (k === 'longestDistance') return `${trimNum(toDisplayDistance(v, settings.distanceUnit))} ${settings.distanceUnit}`;
    if (k === 'longestDuration') return fmtClock(v);
    return `${v} reps`;
  };
  const sessionValue = (k: ChartKey, sets: WSet[]) => {
    if (k === 'sessionVolume') return sets.filter(isCounted).reduce((a, s) => a + setVolume(s, ex.type), 0);
    if (k === 'totalReps') return sets.filter(isCounted).reduce((a, s) => a + (s.reps ?? 0), 0);
    return bestOf(sets, k).value;
  };
  const chartLabel = (k: ChartKey) => (k === 'sessionVolume' ? 'Session Volume' : k === 'totalReps' ? 'Total Reps' : RECORD_LABEL[k]);

  const series = sessions
    .slice(0, 60)
    .reverse()
    .map(({ w, sets }) => {
      const v = sessionValue(ck, sets);
      const disp = ck === 'longestDuration' || ck === 'totalReps' || ck === 'mostReps' ? v : ck === 'longestDistance' ? toDisplayDistance(v, settings.distanceUnit) : toDisplayWeight(v, settings.weightUnit);
      return { label: fmtDate(w.start), sub: fmtDate(w.start), value: Number(trimNum(disp, 1)) };
    })
    .filter((p) => p.value > 0);
  const fmtAxis = (v: number) => {
    if (ck === 'longestDuration') return fmtClock(v);
    if (ck === 'totalReps' || ck === 'mostReps') return `${Math.round(v)} reps`;
    if (ck === 'longestDistance') return `${trimNum(v)} ${settings.distanceUnit}`;
    return `${Math.round(v)} ${settings.weightUnit}`;
  };

  // Oldest first, so a tied record is dated to when you first hit it.
  const oldestFirst = sessions.slice().reverse();
  const allSets = oldestFirst.flatMap((s) => s.sets);
  const records = recordKeysFor(ex.type).map((k) => {
    const b = bestOf(allSets, k);
    const sess = oldestFirst.find((s) => s.sets.includes(b.set!));
    return { k, value: b.value, date: sess?.w.start };
  });

  // Best weight for each rep count, Hevy's "Set Records".
  const repRecords = (() => {
    if (ex.type !== 'weight_reps' && ex.type !== 'weighted_bodyweight') return [];
    const best = new Map<number, { weight: number; date: number }>();
    for (const { w, sets } of oldestFirst)
      for (const s of sets)
        if (isCounted(s) && s.reps && s.weight != null) {
          const cur = best.get(s.reps);
          if (!cur || s.weight > cur.weight) best.set(s.reps, { weight: s.weight, date: w.start });
        }
    return [...best.entries()].sort((a, b) => a[0] - b[0]).slice(0, 15);
  })();

  const menu = () =>
    actionSheet(
      [
        { label: 'Edit Exercise', icon: 'edit', onClick: () => setEditing(true) },
        {
          label: 'Delete Exercise',
          icon: 'trash',
          danger: true,
          onClick: async () => {
            if (sessions.length) return toast(`Used in ${sessions.length} workout${sessions.length > 1 ? 's' : ''} — can't delete`);
            if (await confirmDanger('Delete exercise?', ex.name)) {
              await db.exercises.delete(ex.id);
              nav(-1);
            }
          },
        },
      ],
      ex.name,
    );

  return (
    <div className="page no-tabs">
      <Nav
        back
        up="/exercises"
        title={ex.name}
        right={
          ex.custom ? (
            <button className="nav-btn" onClick={menu}>
              <Icon name="more" />
            </button>
          ) : undefined
        }
      />
      <ExerciseMotion ex={ex} />
      <div style={{ display: 'flex', gap: 14, alignItems: 'center', padding: '16px 16px 6px' }}>
        {!exerciseMedia(ex.id) && <ExAvatar ex={ex} size="lg" />}
        <div>
          <div style={{ fontSize: 19, fontWeight: 600 }}>{ex.name}</div>
          <div className="muted" style={{ fontSize: 14, marginTop: 2 }}>
            Primary: {MUSCLE_LABEL[ex.primary]}
            {ex.secondary.length > 0 && <> · Secondary: {ex.secondary.map((m) => MUSCLE_LABEL[m]).join(', ')}</>}
          </div>
          <div className="faint" style={{ fontSize: 13, marginTop: 2 }}>
            {EQUIPMENT_LABEL[ex.equipment]} · {TYPE_LABEL[ex.type]}
          </div>
        </div>
      </div>

      <div style={{ margin: '12px 0 4px' }}>
        <Seg
          value={tab}
          onChange={setTab}
          options={[
            ['summary', 'Summary'],
            ['history', 'History'],
          ]}
        />
      </div>

      {tab === 'summary' && (
        <>
          {sessions.length === 0 ? (
            <div className="empty">You haven't logged this exercise yet.</div>
          ) : (
            <>
              <div className="chart-box" style={{ marginTop: 12 }}>
                <LineChart key={ck} data={series} format={fmtAxis} />
              </div>
              <div className="chips" style={{ paddingTop: 10 }}>
                {chartKeys.map((k) => (
                  <button key={k} className={'chip' + (k === ck ? ' on' : '')} onClick={() => setChartKey(k)}>
                    {chartLabel(k)}
                  </button>
                ))}
              </div>

              <div className="section-label">Personal Records</div>
              <div className="list">
                {records.map((r) => (
                  <div className="list-row" key={r.k}>
                    <span className="pr-badge">
                      <Icon name="trophy" size={18} stroke={2} />
                    </span>
                    <div className="grow">
                      <div style={{ fontSize: 15 }}>{RECORD_LABEL[r.k]}</div>
                      {r.date && <div className="s">{fmtDate(r.date)}</div>}
                    </div>
                    <span style={{ fontWeight: 600 }} className="tnum">
                      {fmtMetric(r.k, r.value)}
                    </span>
                  </div>
                ))}
              </div>

              {repRecords.length > 0 && (
                <>
                  <div className="section-label">Set Records</div>
                  <div className="detail-sets" style={{ padding: '0 8px' }}>
                    <div className="hd" style={{ gridTemplateColumns: '1fr 1fr auto' }}>
                      <span>Reps</span>
                      <span>Best Weight</span>
                      <span>Date</span>
                    </div>
                    {repRecords.map(([reps, r]) => (
                      <div className="r" key={reps} style={{ gridTemplateColumns: '1fr 1fr auto' }}>
                        <span>{reps}</span>
                        <span className="tnum">{fmtMetric('heaviest', r.weight)}</span>
                        <span className="muted" style={{ fontSize: 13 }}>
                          {fmtDate(r.date)}
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </>
          )}
        </>
      )}

      {tab === 'history' && (
        <div style={{ marginTop: 8 }}>
          {sessions.length === 0 && <div className="empty">No history yet.</div>}
          {sessions.map(({ w, sets }) => (
            <Link to={`/workout/${w.id}`} className="detail-ex" key={w.id} style={{ display: 'block' }}>
              <div style={{ fontWeight: 600 }}>{w.name}</div>
              <div className="muted" style={{ fontSize: 13, marginBottom: 6 }}>
                {fmtDate(w.start)}
              </div>
              <div className="detail-sets">
                {sets.map((s, i) => (
                  <div className="r" key={s.id}>
                    <span className={'set-num ' + s.type} style={{ justifyContent: 'flex-start', height: 'auto' }}>
                      {s.type === 'normal' ? workingSetNumber(sets, i) : SET_TYPE_TAG[s.type]}
                    </span>
                    <span className="tnum">{fmtSet(s, ex.type, settings)}</span>
                    <span className="faint tnum" style={{ fontSize: 13 }}>
                      {ex.type === 'weight_reps' && s.reps ? `1RM ${trimNum(toDisplayWeight(bestOf([s], 'oneRm').value, settings.weightUnit), 0)}` : ''}
                    </span>
                  </div>
                ))}
              </div>
            </Link>
          ))}
        </div>
      )}

      {editing && <ExerciseForm existing={ex} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />}
    </div>
  );
}
