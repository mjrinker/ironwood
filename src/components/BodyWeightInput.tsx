import { fromDisplayBody, KG_PER_LB, stoneParts, toDisplayBody, trimNum } from '../lib/format';
import type { BodyWeightUnit } from '../store/settings';
import { NumInput } from './ui';

/** A body weight in kg, entered in kg, lbs, or stone and pounds (two boxes). */
export function BodyWeightInput({ kg, unit, onChange, width = 90 }: { kg: number | undefined; unit: BodyWeightUnit; onChange: (kg: number | undefined) => void; width?: number }) {
  if (unit !== 'st')
    return (
      <div style={{ width }}>
        <NumInput value={kg != null ? Number(trimNum(toDisplayBody(kg, unit), 1)) : undefined} onChange={(v) => onChange(v == null ? undefined : fromDisplayBody(v, unit))} placeholder={unit} />
      </div>
    );
  const [st, lb] = kg != null ? stoneParts(kg) : [undefined, undefined];
  const set = (s: number | undefined, l: number | undefined) => onChange(s == null && l == null ? undefined : ((s ?? 0) * 14 + (l ?? 0)) * KG_PER_LB);
  return (
    <div style={{ display: 'flex', gap: 6, width: width + 40 }}>
      <NumInput value={st} decimals={false} onChange={(v) => set(v, lb)} placeholder="st" />
      <NumInput value={lb} onChange={(v) => set(st, v)} placeholder="lb" />
    </div>
  );
}
