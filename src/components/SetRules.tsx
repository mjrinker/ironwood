// Pickers for a set's weight rule and myo-reps, and the myo-rep inputs used while logging.

import { loadLabel } from '../lib/loads';
import type { WeightUnit } from '../store/settings';
import type { LoadRule, MyoRule, WSet } from '../types';
import { Icon } from './Icon';
import { NumInput, toast } from './ui';

const KG_PER_LB = 0.45359237;
const PERCENTS = [-30, -20, -10, 10, 25, 50, 100];
const AMOUNTS: Record<WeightUnit, number[]> = { lbs: [-10, -5, 5, 10, 20], kg: [-5, -2.5, 2.5, 5, 10] };
const RPES = [6, 7, 7.5, 8, 8.5, 9, 9.5, 10];
const RIRS = [0, 1, 2, 3, 4, 5];

const same = (a?: LoadRule, b?: LoadRule) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function askNumber(message: string, min: number, max: number): number | null {
  const v = prompt(message);
  if (v == null || !v.trim()) return null;
  const n = Number(v.replace(',', '.').replace('%', ''));
  if (!Number.isFinite(n) || n < min || n > max || n === 0) {
    toast(`Enter a number from ${min} to ${max}, not 0`);
    return null;
  }
  return n;
}

export function LoadPicker({ value, unit, first, onPick }: { value?: LoadRule; unit: WeightUnit; first: boolean; onPick: (r: LoadRule | undefined) => void }) {
  const chip = (r: LoadRule, label = loadLabel(r, unit)) => (
    <button key={label} className={'chip' + (same(r, value) ? ' on' : '')} onClick={() => onPick(r)}>
      {label}
    </button>
  );
  const toKg = (v: number) => (unit === 'kg' ? v : v * KG_PER_LB);
  const customPct = value?.mode === 'percent' && !PERCENTS.includes(value.value);
  const customAmt = value?.mode === 'delta' && !AMOUNTS[unit].some((a) => Math.abs(toKg(a) - value.value) < 1e-6);
  return (
    <div className="rule-picker">
      <div className="picker-list">
        <button className={!value ? 'on' : ''} onClick={() => onPick(undefined)}>
          Fixed weight
        </button>
      </div>
      {first ? (
        <div className="rule-note">The first set can't follow a set before it; use a fixed weight or an effort.</div>
      ) : (
        <>
          <div className="rule-sec">From the set before</div>
          <div className="chips wrap">
            {chip({ mode: 'same' }, 'Same weight')}
            {PERCENTS.map((p) => chip({ mode: 'percent', value: p }))}
            <button
              className={'chip' + (customPct ? ' on' : '')}
              onClick={() => {
                const n = askNumber('Change by what percent? Use a minus sign to go down (e.g. 15 or -20).', -95, 500);
                if (n != null) onPick({ mode: 'percent', value: n });
              }}
            >
              {customPct ? loadLabel(value!, unit) : 'Other %…'}
            </button>
          </div>
          <div className="chips wrap">
            {AMOUNTS[unit].map((a) => chip({ mode: 'delta', value: toKg(a) }))}
            <button
              className={'chip' + (customAmt ? ' on' : '')}
              onClick={() => {
                const n = askNumber(`Change by how many ${unit === 'kg' ? 'kg' : 'lb'}? Use a minus sign to go down.`, -1000, 1000);
                if (n != null) onPick({ mode: 'delta', value: toKg(n) });
              }}
            >
              {customAmt ? loadLabel(value!, unit) : `Other ${unit === 'kg' ? 'kg' : 'lb'}…`}
            </button>
          </div>
        </>
      )}
      <div className="rule-sec">By effort: RPE</div>
      <div className="chips wrap">{RPES.map((v) => chip({ mode: 'rpe', value: v }))}</div>
      <div className="rule-sec">By effort: reps left in the tank</div>
      <div className="chips wrap">{RIRS.map((v) => chip({ mode: 'rir', value: v }, `${v} left`))}</div>
      <div className="rule-note">
        Rules from the set before fill in the weight as you go, rounded to your equipment's steps (Settings › Weight Steps). Effort rules show as a reminder; any
        weight you set is the suggestion.
      </div>
    </div>
  );
}

export function MyoPicker({ value, onPick }: { value?: MyoRule; onPick: (m: MyoRule | undefined, done?: boolean) => void }) {
  const mini = value?.kind === 'mini' ? value : undefined;
  return (
    <div className="rule-picker">
      <div className="picker-list">
        <button className={!value ? 'on' : ''} onClick={() => onPick(undefined)}>
          No myo-reps
        </button>
      </div>
      <div className="rule-sec">Mini-sets after the main set (~15 s rest each)</div>
      <div className="chips wrap">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} className={'chip' + (mini?.count === n ? ' on' : '')} onClick={() => onPick({ kind: 'mini', count: n, ...(mini?.reps ? { reps: mini.reps } : {}) })}>
            {n} mini-set{n > 1 ? 's' : ''}
          </button>
        ))}
      </div>
      {mini && (
        <div className="chips wrap">
          {[undefined, 3, 4, 5, 6].map((r) => (
            <button key={r ?? 0} className={'chip' + (mini.reps === r ? ' on' : '')} onClick={() => onPick({ kind: 'mini', count: mini.count, ...(r ? { reps: r } : {}) })}>
              {r ? `${r} reps each` : 'As many as you can'}
            </button>
          ))}
        </div>
      )}
      {mini && (
        <button className="btn primary" onClick={() => onPick(mini, true)}>
          Done
        </button>
      )}
      <div className="rule-sec">Extra reps after a short pause</div>
      <div className="chips wrap">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} className={'chip' + (value?.kind === 'extra' && value.count === n ? ' on' : '')} onClick={() => onPick({ kind: 'extra', count: n })}>
            +{n} rep{n > 1 ? 's' : ''}
          </button>
        ))}
      </div>
    </div>
  );
}

/** While logging: one input per mini-set (or one for the extra reps). */
export function MyoInputs({ set, rule, onChange }: { set: WSet; rule?: MyoRule; onChange: (reps: number[] | undefined) => void }) {
  const kind = rule?.kind ?? 'mini';
  const vals = set.myoReps ?? [];
  const n = kind === 'extra' ? 1 : Math.max(rule?.count ?? 0, vals.length, 1);
  const put = (i: number, v: number | undefined) => {
    const next = Array.from({ length: n }, (_, k) => (k === i ? (v ?? 0) : (vals[k] ?? 0)));
    while (next.length && !next[next.length - 1]) next.pop();
    onChange(next.length ? next : undefined);
  };
  return (
    <div className="myo-row">
      <span className="myo-tag">{kind === 'extra' ? 'Extra' : 'Myo'}</span>
      {Array.from({ length: n }, (_, i) => (
        <div className="myo-in" key={i}>
          <span>+</span>
          <NumInput
            value={vals[i] || undefined}
            decimals={false}
            placeholder={kind === 'extra' ? String(rule?.count ?? '') : rule?.reps ? String(rule.reps) : '0'}
            onChange={(v) => put(i, v)}
          />
        </div>
      ))}
      {kind === 'mini' && n < 10 && (
        <button className="myo-add" aria-label="Add mini-set" onClick={() => onChange([...Array.from({ length: n }, (_, k) => vals[k] ?? 0), 0])}>
          <Icon name="plus" size={16} />
        </button>
      )}
    </div>
  );
}

