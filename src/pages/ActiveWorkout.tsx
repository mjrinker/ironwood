import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { ExerciseEditor, RestPicker } from '../components/ExerciseEditor';
import { Icon } from '../components/Icon';
import { ask, Sheet } from '../components/ui';
import { keepAwake } from '../lib/device';
import { fmtDuration, fmtVolume } from '../lib/format';
import { useExerciseMap, useTick, useWorkouts } from '../lib/hooks';
import { hasValue } from '../lib/ops';
import { workoutSetCount, workoutVolume } from '../lib/stats';
import { useActive } from '../store/active';
import { useSettings } from '../store/settings';

export function ActiveWorkout() {
  const nav = useNavigate();
  const { workout, setExercises, discard, startRest, rest, askEffort } = useActive();
  const askEffortOn = useSettings((x) => x.askEffort);
  const settings = useSettings();
  const history = useWorkouts();
  const exMap = useExerciseMap();
  const [timerSheet, setTimerSheet] = useState(false);
  useTick(1000, !!workout);

  useEffect(() => {
    if (!workout || !settings.keepAwake) return;
    keepAwake(true);
    const onVis = () => document.visibilityState === 'visible' && keepAwake(true);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      keepAwake(false);
    };
  }, [workout?.id, settings.keepAwake]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!workout) return <Navigate to="/workout" replace />;

  const elapsed = (Date.now() - workout.start) / 1000;
  const volume = workoutVolume(workout, exMap);
  const sets = workoutSetCount(workout);

  const finish = async () => {
    const done = workoutSetCount(workout);
    if (!done) {
      await ask('No completed sets', 'Tick off at least one set before finishing, or discard the workout.', [{ label: 'OK', kind: 'primary', value: 'ok' }]);
      return;
    }
    const pending = workout.exercises.some((we) => we.sets.some((s) => !s.done && (hasValue(s) || s.target)));
    if (pending) {
      const r = await ask('Unfinished sets', 'Some sets have values but weren\'t ticked off.', [
        { label: 'Complete them', kind: 'primary', value: 'complete' },
        { label: 'Discard them', kind: 'secondary', value: 'drop' },
        { label: 'Cancel', kind: 'secondary', value: 'cancel' },
      ]);
      if (!r || r === 'cancel') return;
      if (r === 'complete') {
        setExercises((list) =>
          list.map((we) => ({
            ...we,
            sets: we.sets.map((s) => {
              if (s.done || !(hasValue(s) || s.target)) return s;
              return {
                ...s,
                weight: s.weight ?? s.target?.weight,
                reps: s.reps ?? s.target?.reps,
                distance: s.distance ?? s.target?.distance,
                duration: s.duration ?? s.target?.duration,
                done: true,
              };
            }),
          })),
        );
      }
    }
    nav('/log/save');
  };

  const onDiscard = async () => {
    const r = await ask('Discard workout?', 'This workout will be lost. This cannot be undone.', [
      { label: 'Discard Workout', kind: 'danger', value: 'yes' },
      { label: 'Cancel', kind: 'secondary', value: 'no' },
    ]);
    if (r === 'yes') {
      discard();
      nav('/workout', { replace: true });
    }
  };

  return (
    <div className="page no-tabs" style={{ paddingBottom: rest ? 140 : undefined }}>
      <header className="nav">
        <div className="nav-l">
          <button className="nav-btn" onClick={() => nav(-1)} aria-label="Minimise">
            <Icon name="down" size={26} />
          </button>
        </div>
        <div className="nav-title">Log Workout</div>
        <div className="nav-r">
          <button className="nav-btn" onClick={() => setTimerSheet(true)} aria-label="Rest timer">
            <Icon name="timer" size={23} />
          </button>
          <button className="nav-btn fill" onClick={finish}>
            Finish
          </button>
        </div>
      </header>

      <div className="stats-strip">
        <div>
          <div className="k">Duration</div>
          <div className="v accent">{fmtDuration(elapsed, true)}</div>
        </div>
        <div>
          <div className="k">Volume</div>
          <div className="v">{fmtVolume(volume, settings.weightUnit)}</div>
        </div>
        <div>
          <div className="k">Sets</div>
          <div className="v">{sets}</div>
        </div>
      </div>

      {workout.exercises.length === 0 && (
        <div className="empty" style={{ paddingBottom: 12 }}>
          <Icon name="dumbbell" size={40} stroke={1.6} />
          <h3>Get started</h3>
          Add an exercise to start your workout
        </div>
      )}

      <ExerciseEditor
        exercises={workout.exercises}
        update={setExercises}
        mode="log"
        history={history}
        exMap={exMap}
        before={workout.start}
        onSetCompleted={(we, list, set) => {
          // Ask how hard it was (working sets with reps).
          if (askEffortOn && set.type !== 'warmup' && set.reps != null) askEffort({ exId: we.id, setId: set.id });
          // A set's own rest replaces the exercise's.
          const rest = set.rest ?? we.restSec;
          if (!rest) return;
          if (we.supersetId != null) {
            const group = list.filter((x) => x.supersetId === we.supersetId);
            if (group[group.length - 1]?.id !== we.id) return; // rest after the last exercise of the round
          }
          startRest(rest);
        }}
      />

      <div className="row-btns" style={{ marginTop: 10 }}>
        <button className="btn secondary" onClick={() => nav('/settings')}>
          Settings
        </button>
        <button className="btn danger" onClick={onDiscard}>
          Discard Workout
        </button>
      </div>

      <Sheet open={timerSheet} onClose={() => setTimerSheet(false)} title="Rest Timer">
        <div className="sheet-sub">Start a one-off countdown.</div>
        <RestPicker
          value={-1}
          onPick={(s) => {
            startRest(s);
            setTimerSheet(false);
          }}
        />
      </Sheet>
    </div>
  );
}
