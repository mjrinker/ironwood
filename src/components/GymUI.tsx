// Gym pieces shared by the gym settings and the workout screens:
// weight-step editor, machine editor, machine picker and the plate calculator.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { uid } from '../db';
import { cleanRule, defaultRule, hasPlates, machineOf, machineSummary, platesFor } from '../lib/gym';
import { saveGymConfig, setMachineFor } from '../lib/gyms';
import { plateValues, ruleValues } from '../lib/ladder';
import { toUnit } from '../lib/loads';
import type { Exercise, Gym, GymConfig, GymMachine, GymStepRule } from '../types';
import { Icon } from './Icon';
import { actionSheet, confirmDanger, NumInput, Sheet } from './ui';

const n = (v: number) => String(Math.round(v * 100) / 100);
export const uLabel = (u: GymConfig['unit']) => (u === 'kg' ? 'kg' : 'lb');

/** "5, 7.5 … 30, 35 … 150 · 35 weights"; open-ended ladders end "… and up". */
export function ladderPreview(all: number[], open = false): string {
  // Open-ended: show the start of it only.
  const values = open ? all.slice(0, 60) : all;
  if (!values.length) return 'No weights';
  const parts: string[] = [];
  let i = 0;
  while (i < values.length && parts.length < 12) {
    parts.push(n(values[i]));
    const step = values[i + 1] - values[i];
    let j = i + 1;
    while (j + 1 < values.length && Math.abs(values[j + 1] - values[j] - step) < 1e-6) j++;
    // A long even run collapses to "a, b … z".
    if (j - i >= 3) {
      parts.push(n(values[i + 1]), '…');
      i = open && j === values.length - 1 ? values.length : j;
    } else i++;
  }
  const out = parts.join(', ').replace(/, …, /g, ' … ').replace(/, …$/, ' …');
  if (open) return `${out.replace(/ …$/, '')} … and up`;
  return `${out}${i < values.length ? ' …' : ''} · ${values.length} weight${values.length === 1 ? '' : 's'}`;
}

/* ---------------- step rule editor ---------------- */

export function StepRuleEditor({ rule, unit, onChange }: { rule: GymStepRule; unit: GymConfig['unit']; onChange: (r: GymStepRule) => void }) {
  const u = uLabel(unit);
  const tiers = rule.tiers.length ? rule.tiers : [{ step: 1 }];
  const setTier = (i: number, patch: Partial<GymStepRule['tiers'][number]>) => onChange({ ...rule, tiers: tiers.map((t, j) => (j === i ? { ...t, ...patch } : t)) });
  const addTier = () => {
    const last = tiers[tiers.length - 1];
    const lo = tiers.length > 1 ? (tiers[tiers.length - 2].upTo ?? rule.min) : rule.min;
    const upTo = Math.max(lo + last.step * 4, rule.min + last.step);
    onChange({ ...rule, tiers: [...tiers.slice(0, -1), { ...last, upTo }, { step: last.step * 2 }] });
  };
  const removeTier = (i: number) => {
    const next = tiers.filter((_, j) => j !== i);
    if (next.length) next[next.length - 1] = { step: next[next.length - 1].step };
    onChange({ ...rule, tiers: next });
  };
  return (
    <div className="rule-ed">
      <div className="rule-ed-row">
        <label>
          Lightest
          <NumInput className="gym-in" value={rule.min} onChange={(v) => onChange({ ...rule, min: v ?? 0 })} placeholder="0" />
        </label>
        <label>
          Heaviest
          <NumInput className="gym-in" value={rule.max ?? undefined} onChange={(v) => onChange({ ...rule, max: v ?? null })} placeholder="No limit" />
        </label>
        <span className="unit">{u}</span>
      </div>
      <div className="tier-list">
        {tiers.map((t, i) => {
          const last = i === tiers.length - 1;
          return (
            <div className="tier" key={i}>
              <span>{i === 0 ? 'Every' : 'then every'}</span>
              <NumInput className="gym-in" value={t.step} onChange={(v) => setTier(i, { step: v ?? 0 })} placeholder="5" />
              <span>{u}</span>
              {last ? (
                <span className="faint">{tiers.length > 1 ? 'after that' : ''}</span>
              ) : (
                <>
                  <span>up to</span>
                  <NumInput className="gym-in" value={t.upTo ?? undefined} onChange={(v) => setTier(i, { upTo: v ?? null })} placeholder="30" />
                </>
              )}
              {tiers.length > 1 && (
                <button className="tier-x" onClick={() => removeTier(i)} aria-label="Remove step">
                  <Icon name="x" size={16} />
                </button>
              )}
            </div>
          );
        })}
      </div>
      <button className="link-btn" onClick={addTier}>
        <Icon name="plus" size={16} /> Bigger steps past a weight
      </button>
      <div className="ladder-preview">{ladderPreview(ruleValues(cleanRule(rule), unit), cleanRule(rule).max == null)}</div>
    </div>
  );
}

/** Sheet around the step editor; saves on Done. */
export function StepRuleSheet({ open, title, sub, rule, unit, onSave, onClose }: { open: boolean; title: string; sub?: string; rule: GymStepRule; unit: GymConfig['unit']; onSave: (r: GymStepRule) => void; onClose: () => void }) {
  const [draft, setDraft] = useState(rule);
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {sub && <div className="sheet-sub">{sub}</div>}
      <StepRuleEditor rule={draft} unit={unit} onChange={setDraft} />
      <div className="sheet-actions">
        <button
          className="btn primary"
          onClick={() => {
            onSave(cleanRule(draft));
            onClose();
          }}
        >
          Done
        </button>
      </div>
    </Sheet>
  );
}

/* ---------------- machines ---------------- */

export function MachineSheet({ gym, machine, onClose, onSaved }: { gym: Gym; machine: GymMachine | null; onClose: () => void; onSaved?: (m: GymMachine) => void }) {
  const cfg = gym.config;
  const u = uLabel(cfg.unit);
  const [m, setM] = useState<GymMachine>(() => machine ?? { id: uid(), name: '', kind: 'plates', base: 0, sides: 2 });
  const exists = !!machine;
  const save = async () => {
    const name = m.name.trim() || (m.kind === 'plates' ? 'Plate-loaded machine' : 'Stack machine');
    const clean: GymMachine =
      m.kind === 'plates'
        ? { id: m.id, name, kind: 'plates', base: m.base ?? 0, sides: m.sides ?? 2, ...(m.steps?.max != null ? { steps: { min: 0, max: m.steps.max, tiers: [{ step: 1 }] } } : {}) }
        : { id: m.id, name, kind: 'stack', steps: cleanRule(m.steps ?? defaultRule('machine', cfg.unit)) };
    const machines = exists ? cfg.machines.map((x) => (x.id === m.id ? clean : x)) : [...cfg.machines, clean];
    await saveGymConfig(gym, { ...cfg, machines });
    onSaved?.(clean);
    onClose();
  };
  const remove = async () => {
    if (!(await confirmDanger(`Delete ${m.name || 'this machine'}?`, 'Exercises that used it go back to the gym’s usual steps.'))) return;
    const machineFor = Object.fromEntries(Object.entries(cfg.machineFor).filter(([, id]) => id !== m.id));
    await saveGymConfig(gym, { ...cfg, machines: cfg.machines.filter((x) => x.id !== m.id), machineFor });
    onClose();
  };
  const values = m.kind === 'plates' ? plateValues(m.base ?? 0, m.sides ?? 2, cfg.plates, cfg.unit, m.steps?.max) : ruleValues(cleanRule(m.steps ?? defaultRule('machine', cfg.unit)), cfg.unit);
  return (
    <Sheet open onClose={onClose} title={exists ? 'Edit Machine' : 'New Machine'}>
      <div className="gym-form">
        <input className="gym-name" value={m.name} onChange={(e) => setM({ ...m, name: e.target.value })} placeholder="Name, e.g. Leg Press #2" autoFocus={!exists} />
        <div className="seg" role="tablist">
          <button className={m.kind === 'plates' ? 'on' : ''} onClick={() => setM({ ...m, kind: 'plates' })}>
            Plate-loaded
          </button>
          <button className={m.kind === 'stack' ? 'on' : ''} onClick={() => setM({ ...m, kind: 'stack', steps: m.steps?.tiers ? m.steps : defaultRule('machine', cfg.unit) })}>
            Weight stack
          </button>
        </div>
        {m.kind === 'plates' ? (
          <>
            <div className="rule-ed-row">
              <label>
                Starting weight
                <NumInput className="gym-in" value={m.base} onChange={(v) => setM({ ...m, base: v ?? 0 })} placeholder="0" />
              </label>
              <label>
                Heaviest
                <NumInput className="gym-in" value={m.steps?.max ?? undefined} onChange={(v) => setM({ ...m, steps: v == null ? undefined : { min: 0, max: v, tiers: [{ step: 1 }] } })} placeholder="No limit" />
              </label>
              <span className="unit">{u}</span>
            </div>
            <div className="gym-hint">What it weighs empty (sled, arm or bar). It counts toward the weight you log.</div>
            <div className="seg" role="tablist">
              <button className={(m.sides ?? 2) === 2 ? 'on' : ''} onClick={() => setM({ ...m, sides: 2 })}>
                Plates on both sides
              </button>
              <button className={m.sides === 1 ? 'on' : ''} onClick={() => setM({ ...m, sides: 1 })}>
                One side / one peg
              </button>
            </div>
            <div className="ladder-preview">{ladderPreview(values, m.steps?.max == null && cfg.plates.some((p) => p.pairs == null))}</div>
          </>
        ) : (
          <StepRuleEditor rule={m.steps ?? defaultRule('machine', cfg.unit)} unit={cfg.unit} onChange={(steps) => setM({ ...m, steps })} />
        )}
      </div>
      <div className="sheet-actions">
        <button className="btn primary" onClick={save}>
          {exists ? 'Save' : 'Add Machine'}
        </button>
        {exists && (
          <button className="btn danger" onClick={remove}>
            Delete Machine
          </button>
        )}
      </div>
    </Sheet>
  );
}

/** Which machine an exercise uses at the current gym; shown under the rest timer. */
export function MachineLink({ gym, ex, kg }: { gym: Gym; ex: Exercise; kg?: number }) {
  const nav = useNavigate();
  const [editing, setEditing] = useState<GymMachine | null | false>(false);
  const [plates, setPlates] = useState(false);
  const m = machineOf(gym.config, ex.id);
  const pick = () =>
    actionSheet(
      [
        ...gym.config.machines.map((x) => ({
          label: x.name,
          icon: 'dumbbell' as const,
          tag: x.id === m?.id ? <Icon name="check" size={16} stroke={2.6} /> : undefined,
          onClick: () => void setMachineFor(gym, ex.id, x.id),
        })),
        { label: `${gym.name} default`, icon: 'list' as const, tag: !m ? <Icon name="check" size={16} stroke={2.6} /> : undefined, onClick: () => void setMachineFor(gym, ex.id, null) },
        { label: 'New Machine…', icon: 'plus' as const, onClick: () => setEditing(null) },
        ...(m ? [{ label: `Edit ${m.name}…`, icon: 'edit' as const, onClick: () => setEditing(m) }] : []),
        { label: 'Gym Settings…', icon: 'gear' as const, onClick: () => nav(`/settings/gyms/${gym.id}`) },
      ],
      'Which machine?',
      `Saved for ${ex.name} at ${gym.name}`,
    );
  return (
    <>
      <div className="machine-line">
        <button className="rest-link machine-link" onClick={pick}>
          <Icon name="dumbbell" size={18} />
          {m
            ? `${m.name} · ${machineSummary(m, gym.config.unit).replace(/^(Plate-loaded|Stack) · /, '')}`
            : ex.equipment === 'barbell'
              ? `Bar · ${n(gym.config.bar)} ${uLabel(gym.config.unit)}`
              : 'Machine: gym default'}
        </button>
        {hasPlates(gym.config, ex) && (
          <button className="plates-btn" onClick={() => setPlates(true)}>
            Plates
          </button>
        )}
      </div>
      {plates && <PlateSheet gym={gym} ex={ex} kg={kg} onClose={() => setPlates(false)} />}
      {editing !== false && <MachineSheet gym={gym} machine={editing} onClose={() => setEditing(false)} onSaved={(saved) => void setMachineFor(gym, ex.id, saved.id)} />}
    </>
  );
}

/* ---------------- plate calculator ---------------- */

const PLATE_COLORS = ['#c0392b', '#2e6fd8', '#e0b400', '#2e9e57', '#e8e4dc', '#555'];

export function PlateSheet({ gym, ex, kg, onClose }: { gym: Gym; ex: Pick<Exercise, 'id' | 'equipment' | 'name'>; kg: number | undefined; onClose: () => void }) {
  const cfg = gym.config;
  const u = uLabel(cfg.unit);
  const [total, setTotal] = useState<number | undefined>(() => (kg != null ? Math.round(toUnit(kg, cfg.unit) * 100) / 100 : undefined));
  const load = total != null ? platesFor(cfg, ex, total) : undefined;
  const m = machineOf(cfg, ex.id);
  const baseName = m ? `${m.name} (empty)` : 'Bar';
  const sizes = [...new Set(cfg.plates.map((p) => p.size))].sort((a, b) => b - a);
  const color = (s: number) => PLATE_COLORS[Math.min(sizes.indexOf(s), PLATE_COLORS.length - 1)];
  const maxSize = sizes[0] ?? 1;
  return (
    <Sheet open onClose={onClose} title="Plate Calculator">
      <div className="sheet-sub">
        {ex.name} at {gym.name}
      </div>
      <div className="plate-total">
        <NumInput className="gym-in big" value={total} onChange={setTotal} placeholder="0" />
        <span>{u}</span>
      </div>
      {load ? (
        <>
          {!load.exact && (
            <div className="plate-note">
              Can’t make {n(total!)} {u} with your plates. Closest: <b>{n(load.total)} {u}</b>
            </div>
          )}
          <div className="plate-bar" aria-hidden>
            <div className="sleeve" />
            {load.plates.map((p, i) => (
              <div key={i} className="plate" style={{ height: `${36 + 64 * Math.sqrt(p / maxSize)}px`, background: color(p) }}>
                <span>{n(p)}</span>
              </div>
            ))}
          </div>
          <div className="plate-lines">
            <div>
              <span>{baseName}</span>
              <b>
                {n(load.base)} {u}
              </b>
            </div>
            <div>
              <span>{load.sides === 2 ? 'Each side' : 'Plates'}</span>
              <b>{load.plates.length ? load.plates.map(n).join(' + ') : 'None'}</b>
            </div>
            {load.sides === 2 && (
              <div>
                <span>Plates total</span>
                <b>
                  {n(load.total - load.base)} {u}
                </b>
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="plate-note">{total == null ? 'Enter a weight.' : `${n(total)} ${u} is lighter than the ${baseName.toLowerCase()}.`}</div>
      )}
    </Sheet>
  );
}

export { hasPlates };
