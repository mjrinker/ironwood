// Pickers for a set's weight rule and myo-reps, and the myo-rep inputs used while logging.

import { loadLabel } from '../lib/loads';
import type { WeightUnit } from '../store/settings';
import type { LoadRule, MyoRule, WSet } from '../types';
import { Icon } from './Icon';
import { useState } from 'react';
import { NumInput, toast, Toggle } from './ui';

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

/** A titled group of options. */
function Card({ icon, title, sub, children }: { icon: Parameters<typeof Icon>[0]['name']; title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section className="rule-card">
      <header>
        <Icon name={icon} size={18} />
        <div>
          <div className="rule-card-t">{title}</div>
          {sub && <div className="rule-card-s">{sub}</div>}
        </div>
      </header>
      {children}
    </section>
  );
}

/** One row of options with a small label on the left. */
function OptRow({ label, cols, children }: { label?: string; cols?: number; children: React.ReactNode }) {
  return (
    <div className="rule-row">
      {label && <div className="rule-row-l">{label}</div>}
      <div className="rule-grid" style={cols ? { gridTemplateColumns: `repeat(${cols}, 1fr)` } : undefined}>
        {children}
      </div>
    </div>
  );
}

/** The "none" choice at the top: a full-width option with a check when chosen. */
function NoneOption({ on, label, sub, onClick }: { on: boolean; label: string; sub: string; onClick: () => void }) {
  return (
    <button className={'rule-none' + (on ? ' on' : '')} onClick={onClick}>
      <div className="grow">
        <div className="rule-card-t">{label}</div>
        <div className="rule-card-s">{sub}</div>
      </div>
      <span className="rule-radio">{on && <Icon name="check" size={14} stroke={3} />}</span>
    </button>
  );
}

const opt = (on: boolean, label: React.ReactNode, onClick: () => void, key: string | number) => (
  <button key={key} className={'rule-opt' + (on ? ' on' : '')} onClick={onClick}>
    {label}
  </button>
);

export function LoadPicker({ value, unit, first, onPick }: { value?: LoadRule; unit: WeightUnit; first: boolean; onPick: (r: LoadRule | undefined) => void }) {
  const chip = (r: LoadRule, label = loadLabel(r, unit)) => opt(same(r, value), label, () => onPick(r), label);
  const toKg = (v: number) => (unit === 'kg' ? v : v * KG_PER_LB);
  const u = unit === 'kg' ? 'kg' : 'lb';
  const customPct = value?.mode === 'percent' && !PERCENTS.includes(value.value);
  const customAmt = value?.mode === 'delta' && !AMOUNTS[unit].some((a) => Math.abs(toKg(a) - value.value) < 1e-6);
  return (
    <div className="rule-picker">
      <NoneOption on={!value} label="Fixed weight" sub="Use the weight typed in for this set" onClick={() => onPick(undefined)} />
      {first ? (
        <div className="rule-note">The first set has no set before it, so it uses a fixed weight or an effort target.</div>
      ) : (
        <Card icon="swap" title="From the set before" sub="Fills in as you go, rounded to your weight steps">
          <OptRow>{chip({ mode: 'same' }, 'Same weight')}</OptRow>
          <OptRow label="Percent">
            {PERCENTS.map((p) => chip({ mode: 'percent', value: p }))}
            {opt(customPct, customPct ? loadLabel(value!, unit) : 'Other…', () => {
              const n = askNumber('Change by what percent? Use a minus sign to go down (e.g. 15 or -20).', -95, 500);
              if (n != null) onPick({ mode: 'percent', value: n });
            }, 'pct')}
          </OptRow>
          <OptRow label={u === 'kg' ? 'Kilograms' : 'Pounds'} cols={3}>
            {AMOUNTS[unit].map((a) => chip({ mode: 'delta', value: toKg(a) }))}
            {opt(customAmt, customAmt ? loadLabel(value!, unit) : 'Other…', () => {
              const n = askNumber(`Change by how many ${u}? Use a minus sign to go down.`, -1000, 1000);
              if (n != null) onPick({ mode: 'delta', value: toKg(n) });
            }, 'amt')}
          </OptRow>
        </Card>
      )}
      <Card icon="bolt" title="By effort" sub="Rate your sets and the weight is worked out for you">
        <OptRow label="RPE">{RPES.map((v) => chip({ mode: 'rpe', value: v }, String(v)))}</OptRow>
        <OptRow label="Reps left in the tank" cols={6}>{RIRS.map((v) => chip({ mode: 'rir', value: v }, String(v)))}</OptRow>
      </Card>
    </div>
  );
}

export function MyoPicker({ value, onPick }: { value?: MyoRule; onPick: (m: MyoRule | undefined, done?: boolean) => void }) {
  const mini = value?.kind === 'mini' ? value : undefined;
  return (
    <div className="rule-picker">
      <NoneOption on={!value} label="No myo-reps" sub="Just the set" onClick={() => onPick(undefined)} />
      <Card icon="bolt" title="Mini-sets" sub="Short sets after the main one, ~15 s rest between">
        <OptRow label="How many" cols={5}>
          {[1, 2, 3, 4, 5].map((n) => opt(mini?.count === n, n, () => onPick({ kind: 'mini', count: n, ...(mini?.reps ? { reps: mini.reps } : {}) }), n))}
        </OptRow>
        {mini && (
          <>
            <OptRow label="Reps in each" cols={5}>
              {[undefined, 3, 4, 5, 6].map((r) => opt(mini.reps === r, r ?? 'Max', () => onPick({ kind: 'mini', count: mini.count, ...(r ? { reps: r } : {}) }), r ?? 0))}
            </OptRow>
            <button className="btn primary rule-done" onClick={() => onPick(mini, true)}>
              Done
            </button>
          </>
        )}
      </Card>
      <Card icon="plus" title="Extra reps" sub="A few more reps after a short pause">
        <OptRow cols={5}>{[1, 2, 3, 4, 5].map((n) => opt(value?.kind === 'extra' && value.count === n, `+${n}`, () => onPick({ kind: 'extra', count: n }), n))}</OptRow>
      </Card>
    </div>
  );
}

const RANGES: [number, number][] = [[3, 5], [5, 8], [6, 8], [6, 10], [8, 10], [8, 12], [10, 12], [10, 15], [12, 15], [15, 20], [20, 25], [20, 30]];

/** A set's rep range: common ranges, a custom one, or none; for this set or every working set. */
export function RangePicker({ min, max, onPick }: { min?: number; max?: number; onPick: (min: number | undefined, max: number | undefined, all: boolean) => void }) {
  const [all, setAll] = useState(true);
  return (
    <div className="rule-picker">
      <NoneOption on={max == null} label="No range" sub="A single rep target" onClick={() => onPick(min, undefined, all)} />
      <Card icon="sort" title="Rep range" sub="Progressive overload moves the weight up when every working set hits the top">
        <OptRow cols={4}>
          {RANGES.map(([a, b]) => opt(min === a && max === b, `${a}–${b}`, () => onPick(a, b, all), `${a}-${b}`))}
          {opt(max != null && !RANGES.some(([a, b]) => a === min && b === max), 'Other…', () => {
            const v = prompt('Rep range, e.g. 8-12');
            const m = v?.match(/^\s*(\d+)\s*[-–to ]+\s*(\d+)\s*$/);
            if (!m) return v != null && toast('Type a range like 8-12');
            const [a, b] = [Number(m[1]), Number(m[2])].sort((x, y) => x - y);
            if (a < 1 || b > 1000 || a === b) return toast('Type a range like 8-12');
            onPick(a, b, all);
          }, 'other')}
        </OptRow>
      </Card>
      <label className="rule-none rule-check">
        <div className="grow">
          <div className="rule-card-t">All working sets</div>
          <div className="rule-card-s">Use this range for every working set of the exercise</div>
        </div>
        <Toggle on={all} onChange={setAll} />
      </label>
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

