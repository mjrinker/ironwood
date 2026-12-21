import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { fieldsFor, weightHeader, type Field } from '../lib/fields';
import { fmtClock, fmtRest, fromDisplayDistance, fromDisplayWeight, parseClock, toDisplayDistance, toDisplayWeight, trimNum } from '../lib/format';
import { midSuperset } from '../lib/rest';
import { nextExerciseId } from '../lib/nextSet';
import { newSet, newWorkoutExercise, nextSupersetId } from '../lib/ops';
import { fmtSet, SET_TYPE_TAG } from '../lib/setfmt';
import { bestOf, isCounted, matchPrevious, previousSets, recordKeysFor, setMetric, workingSetNumber } from '../lib/stats';
import { unlockAudio } from '../lib/device';
import { isRelative, loadLabel, loadSentence, myoSentence, suggestedWeights } from '../lib/loads';
import { useActive } from '../store/active';
import { useSettings } from '../store/settings';
import type { Exercise, LoadRule, MyoRule, SetType, Workout, WorkoutExercise, WSet } from '../types';
import { EffortBadge } from './EffortPrompt';
import { ExercisePicker } from './ExercisePicker';
import { LoadPicker, MyoInputs, MyoPicker, RangePicker } from './SetRules';
import { isWorking, normalRange } from '../lib/progression';
import { useGym, useInc } from '../lib/gyms';
import { machineOf } from '../lib/gym';
import { hasPlates, MachineLink, PlateSheet } from './GymUI';
import { Icon } from './Icon';
import { actionSheet, ExAvatar, NumInput, Sheet, toast } from './ui';

export type EditorMode = 'log' | 'routine' | 'edit';
type Updater = (fn: (list: WorkoutExercise[]) => WorkoutExercise[]) => void;

export const SS_COLORS = ['#8b6cf0', '#e9a23b', '#26a69a', '#e5689a', '#4f9cf0'];

/** How long a logged set stays ticked before it goes, and how long it takes to go, in next-set mode. */
const SET_HOLD_MS = 450;
const SET_OUT_MS = 250;

/**
 * While a logged set is held on screen (`holding`): how long until it may go, or null to keep it.
 * It stays until its effort rating is in or its rest is over, whichever comes first; with
 * neither to wait for, a moment.
 */
function useHoldDelay(holding: boolean): number | null {
  // Waiting on a rating: asked, and the set has none yet (any weight tip after it doesn't hold the set).
  const effort = useActive((s) => {
    const e = s.effort;
    return !!e && s.workout?.exercises.find((x) => x.id === e.exId)?.sets.find((x) => x.id === e.setId)?.rpe == null;
  });
  const rest = useActive((s) => s.rest != null);
  // What there was to wait for when the set was logged (the rating and rest start with it).
  const [gates, setGates] = useState<{ effort: boolean; rest: boolean } | null>(null);
  useEffect(() => {
    if (!holding) return setGates(null);
    const st = useActive.getState();
    setGates({ effort: st.effort != null, rest: st.rest != null });
  }, [holding]);
  if (!holding || !gates) return null;
  if (!gates.effort && !gates.rest) return SET_HOLD_MS;
  if ((gates.effort && !effort) || (gates.rest && !rest)) return 0;
  return null;
}

const REST_OPTIONS = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 75, 90, 105, 120, 135, 150, 165, 180, 210, 240, 270, 300, 360, 420, 480, 540, 600];

export function ExerciseEditor({
  exercises,
  update,
  mode,
  history,
  exMap,
  before = Infinity,
  onSetCompleted,
}: {
  exercises: WorkoutExercise[];
  update: Updater;
  mode: EditorMode;
  history: Workout[];
  exMap: Map<string, Exercise>;
  before?: number;
  onSetCompleted?: (we: WorkoutExercise, list: WorkoutExercise[], set: WSet) => void;
}) {
  const settings = useSettings();
  const nav = useNavigate();
  const [picker, setPicker] = useState<{ kind: 'add' } | { kind: 'replace'; id: string } | null>(null);
  const [restFor, setRestFor] = useState<string | null>(null);
  const [reorder, setReorder] = useState(false);
  // "Show only the next set": exercises opened to show all their sets, for this workout.
  const nextOnly = mode === 'log' && settings.nextSetOnly;
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  // The exercise with the next set; the rest fold to their headers. After its last set is logged
  // the exercise stays (see useHoldDelay), then fades and the next one opens.
  const liveNext = nextOnly ? nextExerciseId(exercises) : null;
  const [current, setCurrent] = useState(liveNext);
  const [exLeaving, setExLeaving] = useState(false);
  const curExists = exercises.some((w) => w.id === current);
  const exDelay = useHoldDelay(nextOnly && current !== liveNext && current != null && curExists);
  useEffect(() => {
    if (!nextOnly || current === liveNext) return;
    if (current == null || !curExists) return setCurrent(liveNext);
    if (exDelay == null) return;
    const out = setTimeout(() => setExLeaving(true), exDelay);
    const swap = setTimeout(() => {
      setExLeaving(false);
      setCurrent(liveNext);
      // The one just finished folds up, and the next one opens on its next set.
      setExpanded((cur) => {
        const next = new Set(cur);
        next.delete(current);
        if (liveNext) next.delete(liveNext);
        return next;
      });
    }, exDelay + SET_OUT_MS);
    return () => {
      clearTimeout(out);
      clearTimeout(swap);
      setExLeaving(false);
    };
  }, [nextOnly, liveNext, current, curExists, exDelay]);
  useEffect(() => {
    if (nextOnly) setCurrent(liveNext);
  }, [nextOnly]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggleExpanded = (id: string) =>
    setExpanded((cur) => {
      const next = new Set(cur);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const mapEx = (id: string, fn: (we: WorkoutExercise) => WorkoutExercise) => update((list) => list.map((we) => (we.id === id ? fn(we) : we)));

  const addExercises = (picked: Exercise[]) => {
    update((list) => [...list, ...picked.map((ex) => newWorkoutExercise(ex, settings.defaultRest, mode === 'log' ? 1 : 3))]);
    setPicker(null);
  };

  const exerciseMenu = (we: WorkoutExercise, ex?: Exercise) => {
    const others = exercises.filter((o) => o.id !== we.id);
    actionSheet(
      [
        { label: 'Reorder Exercises', icon: 'reorder', onClick: () => setReorder(true) },
        { label: 'Replace Exercise', icon: 'swap', onClick: () => setPicker({ kind: 'replace', id: we.id }) },
        we.supersetId != null
          ? { label: 'Remove From Superset', icon: 'link', onClick: () => mapEx(we.id, (w) => ({ ...w, supersetId: null })) }
          : {
              label: 'Add To Superset',
              icon: 'link',
              onClick: () => {
                if (!others.length) return toast('Add another exercise first');
                actionSheet(
                  others.map((o) => ({
                    label: exMap.get(o.exerciseId)?.name ?? 'Exercise',
                    onClick: () =>
                      update((list) => {
                        const id = o.supersetId ?? nextSupersetId(list);
                        return list.map((x) => (x.id === we.id || x.id === o.id ? { ...x, supersetId: id } : x));
                      }),
                  })),
                  'Superset with',
                );
              },
            },
        ...(ex ? [{ label: 'Exercise Details', icon: 'info' as const, onClick: () => nav(`/exercise/${ex.id}`) }] : []),
        { label: 'Remove Exercise', icon: 'x', danger: true, onClick: () => update((list) => list.filter((x) => x.id !== we.id)) },
      ],
      ex?.name,
    );
  };

  // Mid-superset exercises rest only by their sets' own rest; the label/picker set it on every working set.
  const restForEx = exercises.find((w) => w.id === restFor);
  const roundRest = (we: WorkoutExercise) => {
    const work = we.sets.filter((s) => s.type !== 'warmup');
    const r = work[0]?.rest;
    return r != null && work.every((s) => s.rest === r) ? r : undefined;
  };
  const setRoundRest = (id: string, sec: number | undefined) =>
    mapEx(id, (w) => ({
      ...w,
      sets: w.sets.map((s) => {
        if (s.type === 'warmup') return s;
        const { rest: _r, ...rest } = s;
        return sec == null ? rest : { ...rest, rest: sec };
      }),
    }));

  const gym = useGym();
  // Superset colour is by order of first appearance, so it's stable while editing.
  const ssOrder: number[] = [];
  for (const we of exercises) if (we.supersetId != null && !ssOrder.includes(we.supersetId)) ssOrder.push(we.supersetId);

  return (
    <>
      {exercises.map((we) => {
        const ex = exMap.get(we.exerciseId);
        const ssIdx = we.supersetId != null ? ssOrder.indexOf(we.supersetId) : -1;
        const isCurrent = nextOnly && we.id === current;
        const open = expanded.has(we.id);
        const folded = nextOnly && !isCurrent && !open;
        return (
          <section
            key={we.id}
            className={'ex-block' + (ssIdx >= 0 ? ' superset' : '') + (folded ? ' folded' : '') + (isCurrent ? ' current' + (exLeaving ? ' leaving' : '') : '')}
            style={ssIdx >= 0 ? ({ '--ss': SS_COLORS[ssIdx % SS_COLORS.length] } as CSSProperties) : undefined}
          >
            <div className="ex-head" onClick={folded ? () => toggleExpanded(we.id) : undefined}>
              <ExAvatar ex={ex} />
              <button
                className="ex-name"
                onClick={(e) => {
                  if (folded) return; // the header opens it
                  e.stopPropagation();
                  if (ex) nav(`/exercise/${ex.id}`);
                }}
                aria-expanded={nextOnly ? !folded : undefined}
              >
                {ssIdx >= 0 && <span className="ex-ss-label">Superset {String.fromCharCode(65 + ssIdx)}</span>}
                {ex?.name ?? 'Unknown exercise'}
              </button>
              <button
                className="nav-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  exerciseMenu(we, ex);
                }}
                aria-label="Exercise options"
              >
                <Icon name="more" />
              </button>
            </div>
            {!folded && (
              <div className="ex-body">
                <AutoNotes value={we.notes} onChange={(notes) => mapEx(we.id, (w) => ({ ...w, notes }))} />
                <button className="rest-link" onClick={() => setRestFor(we.id)}>
                  <Icon name="timer" size={18} />
                  Rest Timer:{' '}
                  {midSuperset(we, exercises) ? (roundRest(we) != null ? fmtRest(roundRest(we)!) : 'Off until the round ends') : fmtRest(we.restSec)}
                </button>
                {ex && gym && showMachine(ex, gym) && (
                  <MachineLink
                    gym={gym}
                    ex={ex}
                    kg={(we.sets.find((s) => !s.done && s.weight != null) ?? [...we.sets].reverse().find((s) => s.weight != null))?.weight}
                  />
                )}
                {ex && (
                  <SetTable
                    we={we}
                    ex={ex}
                    mode={mode}
                    midSs={midSuperset(we, exercises)}
                    nextOnly={nextOnly ? isCurrent && !open : undefined}
                    toggleLabel={nextOnly && !isCurrent ? 'Fold up' : undefined}
                    onToggleAll={() => toggleExpanded(we.id)}
                    history={history}
                    before={before}
                    onChange={(sets) => mapEx(we.id, (w) => ({ ...w, sets }))}
                    onCompleted={(sets, i) => {
                      let nextList: WorkoutExercise[] = [];
                      update((list) => (nextList = list.map((x) => (x.id === we.id ? { ...x, sets } : x))));
                      onSetCompleted?.({ ...we, sets }, nextList, sets[i]);
                    }}
                  />
                )}
                <button
                  className="btn secondary sm add-set"
                  onClick={() => mapEx(we.id, (w) => ({ ...w, sets: [...w.sets, { ...newSet(w.sets[w.sets.length - 1]), done: mode === 'edit' }] }))}
                >
                  <Icon name="plus" size={18} /> Add Set
                </button>
              </div>
            )}
          </section>
        );
      })}
      {nextOnly && liveNext == null && current == null && exercises.some((we) => we.sets.length) && (
        <div className="sets-done all">
          <Icon name="check" size={18} stroke={2.6} /> Every set is done
        </div>
      )}

      <div className="pad" style={{ marginTop: 18 }}>
        <button className="btn primary" onClick={() => setPicker({ kind: 'add' })}>
          <Icon name="plus" size={20} /> Add Exercise
        </button>
      </div>

      {picker && (
        <ExercisePicker
          multi={picker.kind === 'add'}
          title={picker.kind === 'add' ? 'Add Exercise' : 'Replace Exercise'}
          onClose={() => setPicker(null)}
          onPick={(picked) => {
            if (picker.kind === 'add') return addExercises(picked);
            const ex = picked[0];
            mapEx(picker.id, (w) => ({
              ...w,
              exerciseId: ex.id,
              sets: w.sets.map((s) => ({ ...s, target: undefined })),
            }));
            setPicker(null);
          }}
        />
      )}

      <Sheet open={restFor != null} onClose={() => setRestFor(null)} title="Rest Timer">
        {restFor != null && restForEx && midSuperset(restForEx, exercises) ? (
          <>
            <div className="sheet-sub">In a superset the rest comes after the last exercise of the round. Pick a time to rest after this one too.</div>
            <RestPicker
              value={roundRest(restForEx) ?? null}
              onDefault={() => {
                setRoundRest(restFor, undefined);
                setRestFor(null);
              }}
              defaultLabel="Off until the round ends"
              onPick={(sec) => {
                setRoundRest(restFor, sec);
                setRestFor(null);
              }}
            />
          </>
        ) : (
          <RestPicker
            value={restForEx?.restSec ?? 0}
            onPick={(sec) => {
              if (restFor) mapEx(restFor, (w) => ({ ...w, restSec: sec }));
              setRestFor(null);
            }}
          />
        )}
      </Sheet>

      <Sheet open={reorder} onClose={() => setReorder(false)} title="Reorder Exercises">
        {exercises.map((we, i) => (
          <div key={we.id} className="list-row" style={{ borderBottom: 0 }}>
            <ExAvatar ex={exMap.get(we.exerciseId)} size="sm" />
            <div className="grow t" style={{ fontSize: 15 }}>
              {exMap.get(we.exerciseId)?.name}
            </div>
            <button className="nav-btn" disabled={i === 0} style={{ opacity: i === 0 ? 0.3 : 1 }} onClick={() => update((l) => move(l, i, i - 1))}>
              <Icon name="up" />
            </button>
            <button
              className="nav-btn"
              disabled={i === exercises.length - 1}
              style={{ opacity: i === exercises.length - 1 ? 0.3 : 1 }}
              onClick={() => update((l) => move(l, i, i + 1))}
            >
              <Icon name="down" />
            </button>
          </div>
        ))}
        <div className="pad" style={{ paddingTop: 8 }}>
          <button className="btn primary" onClick={() => setReorder(false)}>
            Done
          </button>
        </div>
      </Sheet>
    </>
  );
}

function move<T>(list: T[], from: number, to: number) {
  const next = list.slice();
  const [x] = next.splice(from, 1);
  next.splice(to, 0, x);
  return next;
}

export function RestPicker({
  value,
  onPick,
  onDefault,
  defaultLabel,
}: {
  value: number | null;
  onPick: (sec: number) => void;
  /** Offer "use the exercise's rest" as the first choice. */
  onDefault?: () => void;
  defaultLabel?: string;
}) {
  return (
    <div
      className="picker-list"
      ref={(el) => {
        el?.querySelector('.on')?.scrollIntoView({ block: 'center' });
      }}
    >
      {onDefault && (
        <button className={value == null ? 'on' : ''} onClick={onDefault}>
          {defaultLabel ?? 'Default'}
        </button>
      )}
      {REST_OPTIONS.map((s) => (
        <button key={s} className={s === value ? 'on' : ''} onClick={() => onPick(s)}>
          {fmtRest(s)}
        </button>
      ))}
    </div>
  );
}

function AutoNotes({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <textarea
      className="ex-notes"
      rows={1}
      placeholder="Add notes here..."
      value={value}
      onChange={(e) => {
        e.target.style.height = 'auto';
        e.target.style.height = e.target.scrollHeight + 'px';
        onChange(e.target.value);
      }}
    />
  );
}

/* ---------------- set table ---------------- */

function SetTable({
  we,
  ex,
  mode,
  history,
  before,
  onChange,
  onCompleted,
  midSs = false,
  nextOnly,
  toggleLabel,
  onToggleAll,
}: {
  we: WorkoutExercise;
  ex: Exercise;
  mode: EditorMode;
  /** In a superset with exercises after it in the round. */
  midSs?: boolean;
  history: Workout[];
  before: number;
  onChange: (sets: WSet[]) => void;
  onCompleted: (sets: WSet[], index: number) => void;
  /** Show only the next set to do (true), all sets of an exercise opened in that mode (false), or all sets (undefined). */
  nextOnly?: boolean;
  /** The toggle's label when all sets show (default "Show next set only"). */
  toggleLabel?: string;
  onToggleAll?: () => void;
}) {
  const settings = useSettings();
  const focus = !!nextOnly;
  // The set on show in next-set mode. A logged set stays, ticked (see useHoldDelay), then leaves and the next comes in.
  const nextId = we.sets.find((s) => !s.done)?.id ?? null;
  const [shown, setShown] = useState(nextId);
  const [leaving, setLeaving] = useState(false);
  const shownDone = we.sets.find((s) => s.id === shown)?.done ?? false;
  const delay = useHoldDelay(focus && shown !== nextId && shownDone && nextId != null);
  useEffect(() => {
    if (!focus || shown === nextId) return;
    if (!shownDone) return setShown(nextId);
    // The last set: it stays, and the workout moves on to the next exercise.
    if (nextId == null || delay == null) return;
    const out = setTimeout(() => setLeaving(true), delay);
    const swap = setTimeout(() => {
      setLeaving(false);
      setShown(nextId);
    }, delay + SET_OUT_MS);
    return () => {
      clearTimeout(out);
      clearTimeout(swap);
      setLeaving(false);
    };
  }, [focus, nextId, shown, shownDone, delay]);
  // Switching to next-set mode (or closing an exercise) shows the next set straight away.
  useEffect(() => {
    if (focus) setShown(nextId);
  }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps
  const doneCount = we.sets.filter((s) => s.done).length;
  const fields = fieldsFor(ex.type);
  const showCheck = mode !== 'routine';
  const [restIdx, setRestIdx] = useState<number | null>(null);
  const [loadIdx, setLoadIdx] = useState<number | null>(null);
  const [myoIdx, setMyoIdx] = useState<number | null>(null);
  const [rangeIdx, setRangeIdx] = useState<number | null>(null);
  /** Set (or clear) a rep range on one set, or on every working set of the exercise. */
  const setRange = (i: number, min: number | undefined, max: number | undefined, all: boolean) => {
    onChange(
      we.sets.map((s, k) => {
        if (all ? !isWorking(s) : k !== i) return s;
        const { repsMax: _m, ...rest } = s;
        return min == null ? rest : { ...rest, reps: min, ...(max != null && max > min ? { repsMax: max } : {}) };
      }),
    );
    setRangeIdx(null);
  };

  // A set's rules: on routine sets directly, on logged sets as the routine's target.
  const ruleOf = (s: WSet): LoadRule | undefined => (mode === 'routine' ? s.load : (s.target?.load ?? s.load));
  const myoOf = (s: WSet): MyoRule | undefined => (mode === 'routine' ? s.myo : (s.target?.myo ?? s.myo));
  const patchSet = (i: number, patch: (s: WSet) => WSet) => {
    const sets = we.sets.slice();
    sets[i] = patch(sets[i]);
    onChange(sets);
  };
  const setLoad = (i: number, load: LoadRule | undefined) => {
    patchSet(i, (s) => {
      if (mode === 'routine') {
        const { load: _l, ...rest } = s;
        // A weight from the set before replaces a fixed weight.
        return load ? { ...rest, load, ...(isRelative(load) ? { weight: undefined } : {}) } : rest;
      }
      const { load: _l, ...t } = s.target ?? {};
      return { ...s, target: load ? { ...t, load } : t };
    });
    setLoadIdx(null);
  };
  const setMyo = (i: number, myo: MyoRule | undefined, done = false) => {
    patchSet(i, (s) => {
      if (mode === 'routine') {
        const { myo: _m, ...rest } = s;
        return myo ? { ...rest, myo } : rest;
      }
      const { myo: _m, ...t } = s.target ?? {};
      return { ...s, target: myo ? { ...t, myo } : t };
    });
    // Mini-sets: stay open so reps per mini-set can be picked next.
    if (done || myo?.kind !== 'mini') setMyoIdx(null);
  };

  const setRest = (i: number, rest: number | undefined) => {
    const sets = we.sets.slice();
    const { rest: _old, ...s } = sets[i];
    sets[i] = rest == null ? s : { ...s, rest };
    onChange(sets);
    setRestIdx(null);
  };

  const prev = useMemo(() => previousSets(ex.id, history, before), [ex.id, history, before]);

  // Best-ever values before this session, for the live PR trophy.
  const bests = useMemo(() => {
    if (mode !== 'log') return null;
    const sets = history.filter((w) => w.start < before).flatMap((w) => w.exercises.filter((e) => e.exerciseId === ex.id).flatMap((e) => e.sets));
    if (!sets.some(isCounted)) return null;
    return recordKeysFor(ex.type).map((k) => [k, bestOf(sets, k).value] as const);
  }, [mode, history, before, ex.id, ex.type]);

  // Routines: reps are a fixed count or a range (min–max), switched per exercise.
  // Switching to fixed tucks each set's top away so switching back restores it.
  const [rangeOn, setRangeOn] = useState(() => we.sets.some((s) => s.repsMax != null));
  const stash = useRef(new Map<string, number>());
  const rangeMode = mode === 'routine' && fields.includes('reps') && (rangeOn || we.sets.some((s) => s.repsMax != null));
  const setRepsMode = (range: boolean) => {
    if (range === rangeMode) return;
    setRangeOn(range);
    if (range) {
      onChange(we.sets.map((s) => (s.repsMax == null && stash.current.has(s.id) ? normalRange({ ...s, repsMax: stash.current.get(s.id) }) : s)));
    } else {
      for (const s of we.sets) if (s.repsMax != null) stash.current.set(s.id, s.repsMax);
      onChange(we.sets.map(({ repsMax: _m, ...s }) => s));
    }
  };
  const repsMenu = () =>
    actionSheet(
      [
        { label: 'Fixed Reps', icon: 'list', tag: !rangeMode ? <Icon name="check" size={16} stroke={2.6} /> : undefined, onClick: () => setRepsMode(false) },
        { label: 'Rep Range', icon: 'swap', tag: rangeMode ? <Icon name="check" size={16} stroke={2.6} /> : undefined, onClick: () => setRepsMode(true) },
      ],
      'Reps',
    );
  const cols = `34px minmax(0,1fr) ${fields.map((f) => (fields.length === 1 || (f === 'reps' && rangeMode) ? '96px' : '66px')).join(' ')}${showCheck ? ' 34px' : ''}`;

  const label = (f: Field) =>
    f === 'weight' ? weightHeader(ex.type, settings.weightUnit) : f === 'reps' ? 'Reps' : f === 'duration' ? 'Time' : settings.distanceUnit.toUpperCase();

  const setField = (i: number, f: Field, v: number | undefined) => {
    const sets = we.sets.slice();
    let s: WSet = { ...sets[i], [f]: v };
    // In a routine, typing a weight on a set that follows the set before makes it a fixed weight.
    if (mode === 'routine' && f === 'weight' && v != null && isRelative(s.load)) {
      const { load: _l, ...rest } = s;
      s = rest;
    }
    sets[i] = s;
    onChange(sets);
  };

  const incOf = useInc();
  const suggested = useMemo(
    () =>
      fields.includes('weight')
        ? suggestedWeights(
            mode === 'routine' ? we.sets.map((s) => ({ ...s, target: undefined })) : we.sets,
            ex.equipment,
            settings.weightUnit,
            incOf(ex),
            (i) => (mode === 'routine' ? undefined : matchPrevious(prev, we.sets, i)?.weight),
          )
        : [],
    [fields, mode, we.sets, ex, settings.weightUnit, incOf, prev],
  );

  const placeholderFor = (s: WSet, p: WSet | undefined, f: Field): number | undefined => {
    if (f === 'weight') {
      const i = we.sets.indexOf(s);
      if (isRelative(ruleOf(s))) return suggested[i];
      return s.target?.weight ?? p?.weight;
    }
    return s.target?.[f] ?? p?.[f];
  };

  const toggleDone = (i: number) => {
    unlockAudio();
    const s = we.sets[i];
    const sets = we.sets.slice();
    if (s.done) {
      sets[i] = { ...s, done: false };
      return onChange(sets);
    }
    const p = matchPrevious(prev, we.sets, i);
    const filled: WSet = { ...s };
    for (const f of fields) if (filled[f] == null) filled[f] = placeholderFor(s, p, f);
    const required: Field[] =
      ex.type === 'distance_duration' ? [] : fields.filter((f) => f === 'reps' || f === 'duration' || (ex.type === 'weight_distance' && f === 'distance'));
    const missing = required.some((f) => filled[f] == null) || (ex.type === 'distance_duration' && filled.distance == null && filled.duration == null);
    if (missing) {
      toast(`Enter ${required.find((f) => filled[f] == null) ?? 'a value'} first`);
      return;
    }
    sets[i] = { ...filled, done: true };
    if (mode === 'log') onCompleted(sets, i);
    else onChange(sets);
  };

  const gym = useGym();
  const [plateIdx, setPlateIdx] = useState<number | null>(null);
  const typeMenu = (i: number) => {
    const set = (type: SetType) => {
      const sets = we.sets.slice();
      sets[i] = { ...sets[i], type };
      onChange(sets);
    };
    actionSheet(
      [
        { label: 'Warm Up Set', tag: <span style={{ color: 'var(--amber)' }}>W</span>, onClick: () => set('warmup') },
        { label: 'Normal Set', tag: '1', onClick: () => set('normal') },
        { label: 'Failure Set', tag: <span style={{ color: 'var(--red)' }}>F</span>, onClick: () => set('failure') },
        { label: 'Drop Set', tag: <span style={{ color: 'var(--violet)' }}>D</span>, onClick: () => set('drop') },
        ...(fields.includes('weight')
          ? [
              {
                label: 'Weight Rule',
                icon: 'swap' as const,
                tag: <span className="muted">{ruleOf(we.sets[i]) ? loadLabel(ruleOf(we.sets[i])!, settings.weightUnit) : 'Fixed'}</span>,
                onClick: () => setLoadIdx(i),
              },
            ]
          : []),
        ...(fields.includes('reps') && mode === 'routine'
          ? [
              {
                label: 'Rep Range',
                icon: 'sort' as const,
                tag: <span className="muted">{we.sets[i].repsMax != null ? `${we.sets[i].reps ?? '?'}–${we.sets[i].repsMax}` : 'None'}</span>,
                onClick: () => setRangeIdx(i),
              },
            ]
          : []),
        ...(fields.includes('reps')
          ? [
              {
                label: 'Myo-Reps',
                icon: 'bolt' as const,
                tag: (
                  <span className="muted">
                    {myoOf(we.sets[i])
                      ? myoOf(we.sets[i])!.kind === 'extra'
                        ? `+${myoOf(we.sets[i])!.count} reps`
                        : `${myoOf(we.sets[i])!.count} mini`
                      : 'None'}
                  </span>
                ),
                onClick: () => setMyoIdx(i),
              },
            ]
          : []),
        ...(gym && fields.includes('weight') && hasPlates(gym.config, ex)
          ? [
              {
                label: 'Plate Calculator',
                icon: 'dumbbell' as const,
                onClick: () => setPlateIdx(i),
              },
            ]
          : []),
        {
          label: 'Rest After This Set',
          icon: 'timer',
          tag: <span className="muted">{we.sets[i].rest != null ? fmtRest(we.sets[i].rest!) : 'Default'}</span>,
          onClick: () => setRestIdx(i),
        },
        { label: 'Remove Set', icon: 'x', danger: true, onClick: () => onChange(we.sets.filter((_, j) => j !== i)) },
      ],
      'Select Set Type',
    );
  };

  return (
    <div>
      <div className="set-grid set-head" style={{ gridTemplateColumns: cols }}>
        <div>Set</div>
        <div className="prev">Previous</div>
        {fields.map((f) =>
          mode === 'routine' && f === 'reps' ? (
            <button key={f} className="head-pick" onClick={repsMenu}>
              {rangeMode ? 'Rep Range' : 'Reps'}
              <Icon name="down" size={13} stroke={2.6} />
            </button>
          ) : (
            <div key={f}>{label(f)}</div>
          ),
        )}
        {showCheck && (
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <Icon name="check" size={16} stroke={2.6} />
          </div>
        )}
      </div>
      {we.sets.map((s, i) => {
        if (focus && s.id !== shown) return null;
        const p = matchPrevious(prev, we.sets, i);
        const isPR = bests && s.done && s.type !== 'warmup' && bests.some(([k, v]) => setMetric(s, k) > v);
        return (
          <div key={s.id} className={focus ? 'set-one' + (leaving ? ' leaving' : '') : undefined}>
            <SwipeRow onDelete={() => onChange(we.sets.filter((x) => x.id !== s.id))}>
              <div className={'set-grid set-row' + (s.done && showCheck ? ' done' : '')} style={{ gridTemplateColumns: cols }}>
                <button className={'set-num ' + s.type} onClick={() => typeMenu(i)}>
                  {s.type === 'normal' ? workingSetNumber(we.sets, i) : SET_TYPE_TAG[s.type]}
                  {s.done && showCheck && <EffortBadge rpe={s.rpe} className="corner" />}
                </button>
                <button
                  className={'set-prev' + (p ? ' has' : '')}
                  onClick={() => {
                    if (!p) return;
                    const sets = we.sets.slice();
                    sets[i] = { ...sets[i], weight: p.weight, reps: p.reps, distance: p.distance, duration: p.duration };
                    onChange(sets);
                  }}
                >
                  {p ? fmtSet(p, ex.type, settings) : '—'}
                </button>
                {fields.map((f) =>
                  f === 'reps' && rangeMode ? (
                    <div key={f} className="range-box">
                      <NumInput
                        value={s.reps}
                        decimals={false}
                        placeholder="min"
                        className="range-in"
                        enterKeyHint="next"
                        onEnter={focusNext}
                        onChange={(v) => patchSet(i, (x) => ({ ...x, reps: v }))}
                      />
                      <span aria-hidden>–</span>
                      <NumInput
                        value={s.repsMax}
                        decimals={false}
                        placeholder="max"
                        className="range-in"
                        enterKeyHint="next"
                        onEnter={focusNext}
                        onChange={(v) =>
                          patchSet(i, (x) => {
                            const { repsMax: _m, ...rest } = x;
                            return v == null ? rest : { ...rest, repsMax: v };
                          })
                        }
                      />
                    </div>
                  ) : (
                    <FieldInput
                      key={f}
                      field={f}
                      value={s[f]}
                      placeholder={placeholderFor(s, p, f)}
                      hint={
                        f === 'weight' && ruleOf(s)
                          ? loadLabel(ruleOf(s)!, settings.weightUnit)
                          : f === 'reps' && s.target?.repsMax != null
                            ? `${s.target.reps ?? '?'}–${s.target.repsMax}`
                            : undefined
                      }
                      next={mode === 'routine'}
                      onChange={(v) => setField(i, f, v)}
                    />
                  ),
                )}
                {showCheck && (
                  <button className={'chk' + (s.done ? ' on' : '')} onClick={() => toggleDone(i)} aria-label="Complete set">
                    <Icon name="check" size={18} stroke={2.8} />
                  </button>
                )}
                {isPR && (
                  <span className="pr-dot">
                    <Icon name="trophy" size={13} stroke={2.2} />
                  </span>
                )}
              </div>
            </SwipeRow>
            {ruleOf(s) && fields.includes('weight') && (
              <button className="set-rule" onClick={() => setLoadIdx(i)} aria-label={`Weight rule for set ${i + 1}`}>
                <Icon name={isRelative(ruleOf(s)) ? 'swap' : 'bolt'} size={14} />
                {loadSentence(ruleOf(s)!, settings.weightUnit)}
              </button>
            )}
            {myoOf(s) && mode === 'routine' && (
              <button className="set-rule" onClick={() => setMyoIdx(i)} aria-label={`Myo-reps for set ${i + 1}`}>
                <Icon name="bolt" size={14} />
                {myoSentence(myoOf(s)!)}
              </button>
            )}
            {mode !== 'routine' && (myoOf(s) || s.myoReps?.length) ? (
              <MyoInputs set={s} rule={myoOf(s)} onChange={(myoReps) => patchSet(i, (x) => ({ ...x, myoReps }))} />
            ) : null}
            {s.rest != null && (
              <button className="set-rest" onClick={() => setRestIdx(i)} aria-label={`Rest after set ${i + 1}`}>
                <Icon name="timer" size={14} />
                {s.rest ? `${fmtRest(s.rest)} rest` : 'No rest'}
              </button>
            )}
          </div>
        );
      })}
      {focus && shown == null && we.sets.length > 0 && (
        <div className="sets-done">
          <Icon name="check" size={16} stroke={2.6} /> All {we.sets.length} sets done
        </div>
      )}
      {nextOnly !== undefined && we.sets.length > 1 && (
        <button className="sets-toggle" onClick={onToggleAll}>
          {focus ? `Show all ${we.sets.length} sets${doneCount ? ` · ${doneCount} done` : ''}` : (toggleLabel ?? 'Show next set only')}
          <Icon name={focus ? 'down' : 'up'} size={15} stroke={2.4} />
        </button>
      )}
      <Sheet open={loadIdx != null} onClose={() => setLoadIdx(null)} title="Weight Rule">
        {loadIdx != null && (
          <LoadPicker value={ruleOf(we.sets[loadIdx])} unit={settings.weightUnit} first={loadIdx === 0} onPick={(r) => setLoad(loadIdx, r)} />
        )}
      </Sheet>
      {plateIdx != null && gym && (
        <PlateSheet
          gym={gym}
          ex={ex}
          kg={we.sets[plateIdx]?.weight ?? suggested[plateIdx] ?? matchPrevious(prev, we.sets, plateIdx)?.weight}
          onClose={() => setPlateIdx(null)}
        />
      )}
      <Sheet open={rangeIdx != null} onClose={() => setRangeIdx(null)} title="Rep Range">
        {rangeIdx != null && (
          <RangePicker min={we.sets[rangeIdx]?.reps} max={we.sets[rangeIdx]?.repsMax} onPick={(min, max, all) => setRange(rangeIdx, min, max, all)} />
        )}
      </Sheet>
      <Sheet open={myoIdx != null} onClose={() => setMyoIdx(null)} title="Myo-Reps">
        {myoIdx != null && <MyoPicker value={myoOf(we.sets[myoIdx])} onPick={(m, done) => setMyo(myoIdx, m, done)} />}
      </Sheet>
      <Sheet open={restIdx != null} onClose={() => setRestIdx(null)} title="Rest After This Set">
        <div className="sheet-sub">Replaces this exercise's rest timer after this set only.</div>
        <RestPicker
          value={restIdx != null ? (we.sets[restIdx]?.rest ?? null) : null}
          onDefault={() => restIdx != null && setRest(restIdx, undefined)}
          defaultLabel={
            restIdx != null && we.sets[restIdx]?.type === 'warmup'
              ? `Warm-up rest (${fmtRest(settings.warmupRest)})`
              : midSs
                ? 'None until the round ends'
                : `Exercise rest (${fmtRest(we.restSec)})`
          }
          onPick={(sec) => restIdx != null && setRest(restIdx, sec)}
        />
      </Sheet>
    </div>
  );
}

const clockIO = { format: fmtClock, parse: parseClock };

function FieldInput({
  field,
  value,
  placeholder,
  hint,
  next,
  onChange,
}: {
  field: Field;
  value: number | undefined;
  placeholder: number | undefined;
  hint?: string;
  next?: boolean;
  onChange: (v: number | undefined) => void;
}) {
  const { weightUnit, distanceUnit } = useSettings();
  // Routines: the keyboard's Next key (and Enter) moves on to the next box.
  const nx = next ? ({ enterKeyHint: 'next', onEnter: focusNext } as const) : {};
  if (field === 'duration')
    return <NumInput value={value} onChange={onChange} placeholder={placeholder != null ? fmtClock(placeholder) : '0:00'} clock={clockIO} {...nx} />;
  if (field === 'reps')
    return <NumInput {...nx} value={value} onChange={onChange} decimals={false} placeholder={hint ?? (placeholder != null ? String(placeholder) : '0')} />;
  const toD = field === 'weight' ? (v: number) => toDisplayWeight(v, weightUnit) : (v: number) => toDisplayDistance(v, distanceUnit);
  const fromD = field === 'weight' ? (v: number) => fromDisplayWeight(v, weightUnit) : (v: number) => fromDisplayDistance(v, distanceUnit);
  return (
    <NumInput
      {...nx}
      value={value != null ? Number(trimNum(toD(value))) : undefined}
      placeholder={placeholder != null ? trimNum(toD(placeholder)) : (hint ?? '0')}
      onChange={(v) => onChange(v == null ? undefined : fromD(v))}
    />
  );
}

/** Swipe left to delete, like iOS lists. */
function SwipeRow({ children, onDelete }: { children: React.ReactNode; onDelete: () => void }) {
  const [dx, setDx] = useState(0);
  const start = useRef<{ x: number; y: number; active: boolean | null } | null>(null);
  return (
    <div
      className="set-swipe"
      onTouchStart={(e) => {
        start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, active: null };
      }}
      onTouchMove={(e) => {
        const st = start.current;
        if (!st) return;
        const mx = e.touches[0].clientX - st.x;
        const my = e.touches[0].clientY - st.y;
        if (st.active === null && (Math.abs(mx) > 8 || Math.abs(my) > 8)) st.active = Math.abs(mx) > Math.abs(my) && mx < 0;
        if (st.active) setDx(Math.min(0, mx));
      }}
      onTouchEnd={() => {
        if (dx < -110) onDelete();
        setDx(0);
        start.current = null;
      }}
    >
      {dx < 0 && <div className="del">Delete</div>}
      <div style={{ transform: dx ? `translateX(${dx}px)` : undefined, transition: dx ? 'none' : 'transform .2s' }}>{children}</div>
    </div>
  );
}

/** Enter / the keyboard's Next key moves on to the next set input, like Tab. */
function focusNext(el: HTMLInputElement) {
  const all = Array.from(document.querySelectorAll<HTMLInputElement>('input.cell-input, input.range-in'));
  const next = all[all.indexOf(el) + 1];
  if (next) next.focus();
  else el.blur();
}

/** Show the machine picker for equipment a gym machine can stand in for, or once one is picked. */
function showMachine(ex: Exercise, gym: NonNullable<ReturnType<typeof useGym>>) {
  if (machineOf(gym.config, ex.id)) return true;
  if (!['weight_reps', 'weighted_bodyweight', 'assisted_bodyweight'].includes(ex.type)) return false;
  return ex.equipment === 'machine' || ex.equipment === 'cable' || ex.equipment === 'barbell' || ex.equipment === 'other';
}
