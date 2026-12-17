import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { UserAvatar } from '../components/WorkoutCard';
import { actionSheet, confirmDanger, ExAvatar, Nav } from '../components/ui';
import { MUSCLE_GROUP } from '../data/exercises';
import { db } from '../db';
import { fmtDateTime, fmtDuration, fmtVolume } from '../lib/format';
import { syncWorkoutToHealth } from '../lib/health';
import { useExerciseMap, useWorkouts } from '../lib/hooks';
import { EffortBadge } from '../components/EffortPrompt';
import { fmtSet, SET_TYPE_TAG } from '../lib/setfmt';
import { startWorkout } from '../lib/start';
import { RECORD_LABEL, workingSetNumber, workoutRecords, workoutSetCount, workoutVolume } from '../lib/stats';
import { useSettings } from '../store/settings';
import { fmtNutrients, fmtWater, itemName, KIND, TIMINGS, totals } from '../lib/intake';

export function WorkoutDetail() {
  const { id } = useParams();
  const [search] = useSearchParams();
  const nav = useNavigate();
  const settings = useSettings();
  const exMap = useExerciseMap();
  const history = useWorkouts();
  const w = useLiveQuery(() => db.workouts.get(id!), [id]);

  const prs = useMemo(() => (w ? workoutRecords(w, history, exMap) : []), [w, history, exMap]);
  const split = useMemo(() => {
    if (!w) return [];
    const m = new Map<string, number>();
    for (const we of w.exercises) {
      const ex = exMap.get(we.exerciseId);
      const g = ex ? MUSCLE_GROUP[ex.primary] : 'Other';
      m.set(g, (m.get(g) ?? 0) + we.sets.filter((s) => s.done).length);
    }
    const total = [...m.values()].reduce((a, b) => a + b, 0) || 1;
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ k, v, pct: Math.round((v / total) * 100) }));
  }, [w, exMap]);

  if (w === undefined) return null;
  if (w === null || !w) return <div className="page no-tabs"><Nav back title="Workout" /><div className="empty">This workout was deleted.</div></div>;

  const isNew = search.get('new') === '1';
  const count = history.filter((h) => h.start <= w.start).length;

  const menu = () =>
    actionSheet([
      { label: 'Edit Workout', icon: 'edit', onClick: () => nav(`/workout/${w.id}/edit`) },
      { label: 'Save as Routine', icon: 'list', onClick: () => nav(`/routine/new?from=${w.id}`) },
      { label: 'Repeat Workout', icon: 'play', onClick: () => startWorkout(nav, { name: w.name, exercises: w.exercises, routineId: w.routineId }) },
      ...(settings.healthEnabled
        ? [{ label: w.healthSyncedAt ? 'Send to Apple Health again' : 'Send to Apple Health', icon: 'heart' as const, onClick: () => syncWorkoutToHealth(w, exMap, settings) }]
        : []),
      {
        label: 'Delete Workout',
        icon: 'trash',
        danger: true,
        onClick: async () => {
          if (await confirmDanger('Delete workout?', 'This can\'t be undone.')) {
            await db.workouts.delete(w.id);
            nav('/', { replace: true });
          }
        },
      },
    ]);

  return (
    <div className="page no-tabs">
      <Nav
        back={isNew ? '/' : true}
        title="Workout Detail"
        right={
          <button className="nav-btn" onClick={menu} aria-label="More">
            <Icon name="more" />
          </button>
        }
      />

      {isNew && (
        <div className="tip" style={{ textAlign: 'center', padding: '18px 14px' }}>
          <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--text)' }}>Well done!</div>
          <div style={{ marginTop: 4 }}>
            That's workout number <b>{count}</b>.
            {prs.length > 0 && ` You set ${prs.length} new record${prs.length > 1 ? 's' : ''}.`}
          </div>
        </div>
      )}

      <div className="feed-card" style={{ borderBottom: 0, paddingBottom: 4 }}>
        <div className="who">
          <UserAvatar />
          <div>
            <div className="n">{settings.name || 'You'}</div>
            <div className="d">
              {fmtDateTime(w.start)}
              {w.programWeek ? ` · Week ${w.programWeek}` : ''}
            </div>
          </div>
        </div>
        <h3 style={{ fontSize: 20 }}>{w.name}</h3>
        {w.notes && <p style={{ margin: '0 0 12px', whiteSpace: 'pre-wrap' }}>{w.notes}</p>}
        <div className="kv">
          <div>
            <div className="k">Time</div>
            <div className="v">{fmtDuration((w.end - w.start) / 1000)}</div>
          </div>
          <div>
            <div className="k">Volume</div>
            <div className="v">{fmtVolume(workoutVolume(w, exMap), settings.weightUnit)}</div>
          </div>
          <div>
            <div className="k">Sets</div>
            <div className="v">{workoutSetCount(w)}</div>
          </div>
          {prs.length > 0 && (
            <div>
              <div className="k">Records</div>
              <div className="v pr-badge">
                <Icon name="trophy" size={15} stroke={2.2} /> {prs.length}
              </div>
            </div>
          )}
        </div>
        {w.healthSyncedAt && (
          <div className="muted" style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
            <Icon name="heart" size={15} /> Sent to Apple Health
          </div>
        )}
      </div>

      {split.length > 1 && (
        <>
          <div className="section-label" style={{ marginTop: 4 }}>
            Muscle Split
          </div>
          {split.map((s) => (
            <div className="hbar" key={s.k}>
              <span>{s.k}</span>
              <div className="bar">
                <div style={{ width: s.pct + '%' }} />
              </div>
              <span className="n">{s.pct}%</span>
            </div>
          ))}
        </>
      )}

      {w.intake && (
        <>
          <div className="section-label">Supplements & Water</div>
          <div className="list">
            {!!w.intake.waterMl && (
              <div className="list-row">
                <div className="grow t">Water</div>
                <span className="val">{fmtWater(w.intake.waterMl, settings.volumeUnit)}</span>
              </div>
            )}
            {TIMINGS.flatMap(([timing, label]) =>
              w.intake!.items
                .filter((it) => it.timing === timing)
                .map((it, i) => (
                  <div className="list-row" key={timing + i}>
                    <div className="grow">
                      <div className="t">{itemName(it)}</div>
                      <div className="s">
                        {[`${label} · ${KIND[it.kind].label}`, it.servings !== 1 ? `${it.servings} × ${it.serving || 'serving'}` : it.serving, fmtNutrients(totals({ items: [it] }))]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </div>
                  </div>
                )),
            )}
          </div>
          {w.intake.items.length > 1 && Object.keys(totals(w.intake)).length > 0 && (
            <div className="tip" style={{ marginTop: 10 }}>
              <b>Total:</b> {fmtNutrients(totals(w.intake), 12)}
            </div>
          )}
        </>
      )}

      <div className="section-label">Workout</div>
      {w.exercises.map((we) => {
        const ex = exMap.get(we.exerciseId);
        return (
          <div className="detail-ex" key={we.id}>
            <Link to={`/exercise/${we.exerciseId}`} className="head">
              <ExAvatar ex={ex} />
              <span className="ex-name">{ex?.name ?? 'Deleted exercise'}</span>
            </Link>
            {we.notes && <p className="muted" style={{ margin: '0 0 8px', fontSize: 14 }}>{we.notes}</p>}
            <div className="detail-sets">
              <div className="hd">
                <span>Set</span>
                <span>{ex ? (ex.type.includes('distance') || ex.type.includes('duration') ? 'Result' : 'Weight & Reps') : ''}</span>
                <span />
              </div>
              {we.sets.map((s, i) => {
                const pr = prs.filter((p) => p.setId === s.id);
                return (
                  <div className="r" key={s.id}>
                    <span className={'set-num ' + s.type} style={{ justifyContent: 'flex-start', height: 'auto' }}>
                      {s.type === 'normal' ? workingSetNumber(we.sets, i) : SET_TYPE_TAG[s.type]}
                    </span>
                    <span className="tnum">
                      {ex ? fmtSet(s, ex.type, settings) : ''}
                      <EffortBadge rpe={s.rpe} className="inline" />
                    </span>
                    <span>
                      {pr.length > 0 && (
                        <span className="pr-badge" title={pr.map((p) => RECORD_LABEL[p.key]).join(', ')}>
                          <Icon name="trophy" size={15} stroke={2.2} />
                        </span>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      {prs.length > 0 && (
        <>
          <div className="section-label">Records</div>
          {prs.map((p, i) => (
            <div className="list-row" key={i} style={{ minHeight: 44 }}>
              <span className="pr-badge">
                <Icon name="trophy" size={17} stroke={2.1} />
              </span>
              <div className="grow">
                <div style={{ fontSize: 15 }}>{exMap.get(p.exerciseId)?.name}</div>
                <div className="s">{RECORD_LABEL[p.key]}</div>
              </div>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
