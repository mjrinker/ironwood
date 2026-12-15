import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { create } from 'zustand';
import { Icon } from '../components/Icon';
import { Nav, toast } from '../components/ui';
import { useExerciseMap } from '../lib/hooks';
import { packSummary, type ImportPlan, type Pack } from '../lib/pack';
import { importPlan, planPack } from '../lib/packs';
import type { WSet } from '../types';

/** A pack waiting to be reviewed and added; set it, then go to /import. */
export const usePendingPack = create<{
  pack: Pack | null;
  warnings: string[];
  /** Where it came from, for the button and for counting adds. */
  source?: { kind: 'discover'; id: string } | { kind: 'builder' } | { kind: 'file' };
  onAdded?: () => void;
}>(() => ({ pack: null, warnings: [] }));

export function reviewPack(nav: (to: string) => void, pack: Pack, warnings: string[] = [], extra: Partial<ReturnType<typeof usePendingPack.getState>> = {}) {
  usePendingPack.setState({ pack, warnings, source: undefined, onAdded: undefined, ...extra });
  nav('/import');
}

export const setLine = (sets: WSet[]) => {
  const work = sets.filter((s) => s.type !== 'warmup');
  const warm = sets.length - work.length;
  const reps = (s: WSet) => (s.repsMax != null ? `${s.reps ?? '?'}–${s.repsMax}` : s.reps != null ? String(s.reps) : s.duration != null ? `${s.duration}s` : '');
  const kinds = [...new Set(work.map(reps))];
  const main = work.length ? `${work.length} × ${kinds.length === 1 ? kinds[0] || '—' : kinds.join(', ')}` : '';
  return [warm ? `${warm} warm-up` : '', main].filter(Boolean).join(' + ');
};

/** The import plan for a pack (matching against this device's library). */
export function usePackPlan(pack: Pack | null) {
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  useEffect(() => {
    setPlan(null);
    if (pack) void planPack(pack).then(setPlan);
  }, [pack]);
  return plan;
}

/** What adding a pack would create: notes about new or renamed exercises, then each routine. */
export function PlanView({ plan, warnings = [] }: { plan: ImportPlan; warnings?: string[] }) {
  const exMap = useExerciseMap();
  const created = new Map(plan.newExercises.map((e) => [e.id, e]));
  const nameOf = (id: string) => created.get(id)?.name ?? exMap.get(id)?.name ?? 'Exercise';
  return (
    <>
      {(plan.newExercises.length > 0 || plan.renamed.length > 0 || warnings.length > 0) && (
        <div className="tip pack-notes">
          {plan.newExercises.length > 0 && (
            <div>
              <b>New custom exercises</b> ({plan.newExercises.length}): {plan.newExercises.map((e) => e.name).join(', ')}
            </div>
          )}
          {plan.renamed.length > 0 && (
            <div>
              <b>Matched to your library:</b> {plan.renamed.map((r) => `${r.from} → ${r.to}`).join('; ')}
            </div>
          )}
          {warnings.map((w, i) => (
            <div key={i} className="muted">
              {w}
            </div>
          ))}
        </div>
      )}

      {plan.routines.map((r, i) => (
        <div className="routine-card" key={i}>
          <div className="top">
            <h3>{r.name}</h3>
          </div>
          {r.notes && <div className="muted" style={{ fontSize: 14, margin: '4px 0' }}>{r.notes}</div>}
          <ul className="pack-ex">
            {r.exercises.map((we) => (
              <li key={we.id} className={we.supersetId != null ? 'ss' : ''}>
                <span>
                  {nameOf(we.exerciseId)}
                  {created.has(we.exerciseId) && <span className="new-tag">new</span>}
                </span>
                <span className="muted">{setLine(we.sets)}</span>
              </li>
            ))}
          </ul>
          {r.variants?.length ? <div className="muted" style={{ fontSize: 13 }}>Changes in weeks {r.variants.map((v) => (v.from === v.to ? v.from : `${v.from}–${v.to}`)).join(', ')}</div> : null}
        </div>
      ))}
    </>
  );
}

export function ImportPack() {
  const nav = useNavigate();
  const { pack, warnings, onAdded } = usePendingPack();
  const plan = usePackPlan(pack);
  const [busy, setBusy] = useState(false);

  if (!pack)
    return (
      <div className="page no-tabs">
        <Nav back title="Add Routines" />
        <p className="pad muted">Nothing to add.</p>
      </div>
    );

  const add = async () => {
    if (!plan) return;
    setBusy(true);
    try {
      const folder = await importPlan(plan);
      onAdded?.();
      usePendingPack.setState({ pack: null, warnings: [] });
      toast(`Added ${plan.routines.length} routine${plan.routines.length === 1 ? '' : 's'} to “${folder.name}”`);
      nav('/workout', { replace: true });
    } catch (e) {
      toast((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="page no-tabs">
      <Nav back title="Add Routines" />
      <div className="pad pack-head">
        <h1>{pack.title}</h1>
        <div className="muted">{packSummary(pack)}</div>
        {pack.description && <p className="pack-desc">{pack.description}</p>}
      </div>

      {plan && (
        <>
          <PlanView plan={plan} warnings={warnings} />
          <div className="pad" style={{ margin: '14px 0 28px' }}>
            <button className="btn primary" onClick={add} disabled={busy}>
              <Icon name="plus" size={20} /> Add to My Routines
            </button>
            <p className="faint" style={{ fontSize: 13, textAlign: 'center', marginTop: 10 }}>
              They go in a new folder{plan.weeks ? ' as a program' : ''}. You can edit them like any routine.
            </p>
          </div>
        </>
      )}
    </div>
  );
}
