// "How hard was that?" after a set: a 1–10 scale in the rest card. The rating is saved as the set's
// RPE, and when it means the next set's planned weight looks off, a suggestion takes its place.

import { useEffect, useState } from 'react';
import { fmtWeight } from '../lib/format';
import { useExerciseMap } from '../lib/hooks';
import { effortTip, isRelative, loadLabel, suggestedWeights, type EffortTip } from '../lib/loads';
import { dropTip } from '../lib/progression';
import { useInc } from '../lib/gyms';
import { workingSetNumber } from '../lib/stats';
import { useActive } from '../store/active';
import { useSettings } from '../store/settings';
import { Icon } from './Icon';

/** Green at 1, yellow at 5, red at 10. */
export function effortColor(n: number) {
  const hue = n <= 5 ? 130 - ((n - 1) / 4) * 80 : 50 - ((n - 5) / 5) * 50;
  return `hsl(${Math.round(hue)} 72% 46%)`;
}

/** The 1–10 rating logged for a set, as a small colored badge. Nothing when none was logged. */
export function EffortBadge({ rpe, className = '' }: { rpe?: number; className?: string }) {
  if (rpe == null || !Number.isFinite(rpe)) return null;
  const n = Math.round(rpe * 2) / 2;
  return (
    <span className={'set-effort ' + className} style={{ background: effortColor(Math.min(10, Math.max(1, n))) }} title={`Difficulty ${n}/10`} aria-label={`Difficulty ${n} of 10`}>
      {n}
    </span>
  );
}

const WORDS: Record<number, string> = { 1: 'Very easy', 3: 'Easy', 5: 'Moderate', 7: 'Hard', 9: 'Very hard', 10: 'Max effort' };

export function EffortPrompt() {
  const { workout, effort, askEffort, setExercises } = useActive();
  const settings = useSettings();
  const exMap = useExerciseMap();
  const [tip, setTip] = useState<{ tip: EffortTip; rating: number; nextId: string; label: string } | null>(null);

  const we = workout?.exercises.find((x) => x.id === effort?.exId);
  const idx = we?.sets.findIndex((s) => s.id === effort?.setId) ?? -1;
  const ex = we ? exMap.get(we.exerciseId) : undefined;
  const unit = settings.weightUnit;
  const incOf = useInc();
  const inc = ex ? incOf({ id: we!.exerciseId, equipment: ex.equipment }) : undefined;
  // Progressive overload: a set under its rep range suggests a lighter next set first.
  const [drop, setDrop] = useState(() => (workout?.progression && we && ex && idx >= 0 ? dropTip(we.sets, idx, ex, unit, inc) : undefined));
  const nothingToAsk = !drop && !settings.askEffort;
  useEffect(() => {
    if (effort && nothingToAsk) askEffort(null);
  }, [effort, nothingToAsk, askEffort]);
  if (!effort || !we || idx < 0 || nothingToAsk) return null;
  const done = we.sets[idx];
  const close = () => {
    setTip(null);
    askEffort(null);
  };

  if (drop) {
    const next = we.sets[drop.nextIndex];
    const w = fmtWeight(drop.weight, unit);
    const after = () => (settings.askEffort ? setDrop(undefined) : close());
    return (
      <div className="effort tip">
        <span className="effort-badge drop">
          <Icon name="down" size={18} stroke={2.6} />
        </span>
        <div className="grow">
          {done.reps} reps is under your {drop.min}-rep minimum. Drop set {next.type === 'normal' ? workingSetNumber(we.sets, drop.nextIndex) : drop.nextIndex + 1} to <b>{w}</b>?
        </div>
        <div className="effort-actions">
          <button
            className="btn primary sm"
            onClick={() => {
              setExercises((list) =>
                list.map((x) => (x.id === we.id ? { ...x, sets: x.sets.map((s) => (s.id === next.id && s.weight == null ? { ...s, weight: drop.weight } : s)) } : x)),
              );
              after();
            }}
          >
            Use {w}
          </button>
          <button className="btn secondary sm" onClick={after}>
            Keep
          </button>
        </div>
      </div>
    );
  }

  const rate = (rating: number) => {
    const sets = we.sets.map((s) => (s.id === done.id ? { ...s, rpe: rating } : s));
    setExercises((list) => list.map((x) => (x.id === we.id ? { ...x, sets } : x)));
    const j = sets.findIndex((s, k) => k > idx && !s.done && s.type !== 'warmup');
    const next = sets[j];
    if (!ex || !next) return close();
    const rule = next.target?.load ?? next.load;
    const planned = isRelative(rule) ? suggestedWeights(sets, ex.equipment, unit, inc)[j] : next.target?.weight;
    const t = effortTip(sets[idx], rating, next, planned, ex.equipment, unit, inc);
    if (!t) return close();
    setTip({ tip: t, rating, nextId: next.id, label: `Set ${next.type === 'normal' ? workingSetNumber(sets, j) : j + 1}` + (isRelative(rule) ? ` (${loadLabel(rule, unit)})` : '') });
  };

  const accept = () => {
    if (!tip) return;
    setExercises((list) =>
      list.map((x) => (x.id === we.id ? { ...x, sets: x.sets.map((s) => (s.id === tip.nextId && s.weight == null ? { ...s, weight: tip.tip.weight } : s)) } : x)),
    );
    close();
  };

  if (tip) {
    const { tip: t, rating } = tip;
    const w = fmtWeight(t.weight, unit);
    return (
      <div className="effort tip">
        <span className="effort-badge" style={{ background: effortColor(rating) }}>
          {rating}
        </span>
        <div className="grow">
          {t.targetRpe != null ? (
            <>
              {tip.label} targets RPE {t.targetRpe}. From that set, try <b>{w}</b>.
            </>
          ) : (
            <>
              {tip.label} is planned at {fmtWeight(t.planned!, unit)}. That was {t.weight < t.planned! ? 'harder' : 'easier'} than planned; consider <b>{w}</b>.
            </>
          )}
        </div>
        <div className="effort-actions">
          <button className="btn primary sm" onClick={accept}>
            Use {w}
          </button>
          <button className="btn secondary sm" onClick={close}>
            {t.planned != null ? 'Keep' : 'Skip'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="effort">
      <div className="effort-head">
        <span>How hard was that?</span>
        <button aria-label="Don't rate this set" onClick={close}>
          <Icon name="x" size={16} />
        </button>
      </div>
      <div className="effort-scale">
        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
          <button key={n} style={{ background: effortColor(n) }} onClick={() => rate(n)} aria-label={`${n} of 10${WORDS[n] ? `, ${WORDS[n]}` : ''}`}>
            {n}
          </button>
        ))}
      </div>
      <div className="effort-ends">
        <span>Easy</span>
        <span>Max effort</span>
      </div>
    </div>
  );
}
