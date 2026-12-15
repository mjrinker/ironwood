import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { db } from '../db';
import {
  KIND,
  KINDS,
  NUTRIENT,
  NUTRIENTS,
  TIMINGS,
  WATER_STEPS,
  fmtNutrients,
  fmtWater,
  fromDisplayVolume,
  itemName,
  lastIntake,
  pastProducts,
  toDisplayVolume,
  totals,
  type Intake,
  type IntakeItem,
  type IntakeTiming,
  type NutrientKey,
  type Product,
  type SupplementKind,
} from '../lib/intake';
import { useSettings } from '../store/settings';
import { Icon } from './Icon';
import { NumInput, Seg, Sheet } from './ui';

const inputStyle = { border: 0, background: 'none', textAlign: 'right' as const, outline: 'none', fontSize: 15, color: 'var(--text-2)', width: '60%' };
const trim1 = (n: number) => Math.round(n * 10) / 10;

/** Supplements and water for one workout: used when saving a workout and when editing one. */
export function IntakeEditor({ value, onChange, before }: { value: Intake; onChange: (i: Intake) => void; before?: number }) {
  const unit = useSettings((s) => s.volumeUnit);
  const history = useLiveQuery(() => db.workouts.filter((w) => !!w.intake?.items.length).toArray(), []);
  const products = useMemo(() => pastProducts((history ?? []).filter((w) => before == null || w.start < before)), [history, before]);
  const last = useMemo(() => lastIntake(history ?? [], before), [history, before]);
  const [editing, setEditing] = useState<{ index: number | null; timing: IntakeTiming } | null>(null);

  const water = value.waterMl ?? 0;
  const setWater = (ml: number | undefined) => onChange({ ...value, waterMl: ml && ml > 0 ? Math.min(ml, 20_000) : undefined });
  const steps = WATER_STEPS[unit];
  const all = totals(value);

  return (
    <div className="intake">
      <div className="list">
        <label className="list-row">
          <div className="grow">
            <div className="t">Water</div>
            <div className="s">Before, during and after</div>
          </div>
          <div style={{ width: 70 }}>
            <NumInput
              value={water ? trim1(toDisplayVolume(water, unit)) : undefined}
              onChange={(v) => setWater(v == null ? undefined : fromDisplayVolume(v, unit))}
              decimals={unit === 'floz'}
              placeholder="0"
            />
          </div>
          <span className="muted" style={{ fontSize: 14, minWidth: 34 }}>
            {unit === 'floz' ? 'fl oz' : 'mL'}
          </span>
        </label>
      </div>
      <div className="chips">
        {steps.map((ml) => (
          <button key={ml} className="chip" onClick={() => setWater(water + ml)}>
            + {fmtWater(ml, unit)}
          </button>
        ))}
        {water > 0 && (
          <button className="chip" onClick={() => setWater(undefined)}>
            Clear
          </button>
        )}
      </div>

      {!value.items.length && last && (
        <div className="pad" style={{ margin: '6px 0 2px' }}>
          <button className="btn secondary" onClick={() => onChange({ ...value, items: last.items })}>
            Same as Last Workout
          </button>
          <div className="muted" style={{ fontSize: 13, marginTop: 6, textAlign: 'center' }}>
            {last.items.map(itemName).join(', ')}
          </div>
        </div>
      )}

      {TIMINGS.map(([timing, label]) => {
        const items = value.items.map((it, index) => ({ it, index })).filter((x) => x.it.timing === timing);
        return (
          <div key={timing}>
            <div className="group-label">{label} Workout</div>
            <div className="list">
              {items.map(({ it, index }) => {
                const t = totals({ items: [it] });
                return (
                  <button key={index} className="list-row" onClick={() => setEditing({ index, timing })}>
                    <div className="grow">
                      <div className="t">{itemName(it)}</div>
                      <div className="s">
                        {[KIND[it.kind].label, it.serving ? `${it.servings === 1 ? '' : `${it.servings} × `}${it.serving}` : it.servings !== 1 ? `${it.servings} servings` : '', fmtNutrients(t)]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </div>
                    <Icon name="right" size={18} className="chev" />
                  </button>
                );
              })}
              <button className="list-row" onClick={() => setEditing({ index: null, timing })} aria-label={`Add supplement ${label.toLowerCase()} workout`}>
                <Icon name="plus" className="accent" />
                <div className="grow t accent">Add Supplement</div>
              </button>
            </div>
          </div>
        );
      })}

      {value.items.length > 0 && Object.keys(all).length > 0 && (
        <div className="tip" style={{ marginTop: 12 }}>
          <b>Total:</b> {fmtNutrients(all, 12)}
        </div>
      )}

      {editing && (
        <ItemSheet
          initial={editing.index != null ? value.items[editing.index] : null}
          timing={editing.timing}
          products={products}
          onClose={() => setEditing(null)}
          onSave={(it) => {
            const items = [...value.items];
            if (editing.index != null) items[editing.index] = it;
            else items.push(it);
            onChange({ ...value, items });
            setEditing(null);
          }}
          onDelete={
            editing.index != null
              ? () => {
                  onChange({ ...value, items: value.items.filter((_, i) => i !== editing.index) });
                  setEditing(null);
                }
              : undefined
          }
        />
      )}
    </div>
  );
}

function ItemSheet({
  initial,
  timing,
  products,
  onClose,
  onSave,
  onDelete,
}: {
  initial: IntakeItem | null;
  timing: IntakeTiming;
  products: Product[];
  onClose: () => void;
  onSave: (it: IntakeItem) => void;
  onDelete?: () => void;
}) {
  const [item, setItem] = useState<IntakeItem | null>(initial);
  const [extra, setExtra] = useState<NutrientKey[]>([]);
  const [more, setMore] = useState(false);

  // Step 1: what kind of supplement (or one you've had before).
  if (!item) {
    const start = (kind: SupplementKind) => setItem({ timing, kind, brand: '', product: '', serving: KIND[kind].serving, servings: 1, per: {} });
    return (
      <Sheet open onClose={onClose} title="Add Supplement">
        {products.length > 0 && (
          <>
            <div className="group-label">Recent</div>
            <div className="list">
              {products.slice(0, 6).map((p) => (
                <button key={`${p.kind}|${p.brand}|${p.product}`} className="list-row" onClick={() => onSave({ timing, kind: p.kind, brand: p.brand, product: p.product, serving: p.serving, servings: p.servings, per: { ...p.per } })}>
                  <div className="grow">
                    <div className="t">{itemName(p)}</div>
                    <div className="s">{[KIND[p.kind].label, fmtNutrients(totals({ items: [{ ...p, timing }] }))].filter(Boolean).join(' · ')}</div>
                  </div>
                  <Icon name="plus" size={18} className="accent" />
                </button>
              ))}
            </div>
          </>
        )}
        <div className="group-label">Type</div>
        <div className="list">
          {KINDS.map((k) => (
            <button key={k.kind} className="list-row" onClick={() => start(k.kind)}>
              <div className="grow t">{k.label}</div>
              <Icon name="right" size={18} className="chev" />
            </button>
          ))}
        </div>
      </Sheet>
    );
  }

  // Step 2: the details.
  const kind = KIND[item.kind];
  const shown = [...new Set([...kind.fields, ...(Object.keys(item.per) as NutrientKey[]), ...extra])];
  const hidden = NUTRIENTS.filter((n) => !shown.includes(n.key));
  const same = products.filter((p) => p.kind === item.kind);
  const set = (p: Partial<IntakeItem>) => setItem({ ...item, ...p });
  const setPer = (k: NutrientKey, v: number | undefined) => {
    const per = { ...item.per };
    if (v && v > 0) per[k] = v;
    else delete per[k];
    set({ per });
  };
  const t = totals({ items: [item] });
  const fill = (p: Product) => set({ brand: p.brand, product: p.product, serving: p.serving, servings: p.servings, per: { ...p.per } });

  return (
    <Sheet open onClose={onClose} title={initial ? 'Edit Supplement' : kind.label}>
      {!initial && same.length > 0 && (
        <>
          <div className="group-label">You've Had</div>
          <div className="chips">
            {same.slice(0, 8).map((p) => (
              <button key={`${p.brand}|${p.product}`} className="chip" onClick={() => fill(p)}>
                {itemName(p)}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="pad" style={{ margin: '6px 0 10px' }}>
        <Seg value={item.timing} options={TIMINGS} onChange={(v) => set({ timing: v })} />
      </div>
      <div className="list">
        <label className="list-row">
          <div className="grow t">Brand</div>
          <input style={inputStyle} value={item.brand} maxLength={80} placeholder="Optional" onChange={(e) => set({ brand: e.target.value })} />
        </label>
        <label className="list-row">
          <div className="grow t">Product</div>
          <input style={inputStyle} value={item.product} maxLength={80} placeholder="Optional" onChange={(e) => set({ product: e.target.value })} />
        </label>
        <label className="list-row">
          <div className="grow t">Serving</div>
          <input style={inputStyle} value={item.serving} maxLength={40} placeholder="1 scoop" onChange={(e) => set({ serving: e.target.value })} />
        </label>
        <label className="list-row">
          <div className="grow t">Servings taken</div>
          <div style={{ width: 70 }}>
            <NumInput value={item.servings} onChange={(v) => set({ servings: v && v > 0 ? Math.min(v, 100) : 1 })} />
          </div>
        </label>
      </div>

      <div className="group-label">In One Serving</div>
      <div className="list">
        {shown.map((k) => (
          <label key={k} className="list-row">
            <div className="grow t">{NUTRIENT[k].label}</div>
            <div style={{ width: 80 }}>
              <NumInput value={item.per[k]} onChange={(v) => setPer(k, v)} placeholder="0" />
            </div>
            <span className="muted" style={{ fontSize: 14, minWidth: 34 }}>
              {NUTRIENT[k].unit}
            </span>
          </label>
        ))}
        {hidden.length > 0 && !more && (
          <button className="list-row" onClick={() => setMore(true)}>
            <Icon name="plus" className="accent" />
            <div className="grow t accent">More Nutrients</div>
          </button>
        )}
      </div>
      {more && hidden.length > 0 && (
        <div className="chips wrap" style={{ marginTop: 8 }}>
          {hidden.map((n) => (
            <button key={n.key} className="chip" onClick={() => setExtra([...extra, n.key])}>
              + {n.label}
            </button>
          ))}
        </div>
      )}
      {Object.keys(t).length > 0 && item.servings !== 1 && (
        <div className="tip" style={{ marginTop: 10 }}>
          <b>Taken:</b> {fmtNutrients(t, 12)}
        </div>
      )}
      <div className="pad" style={{ marginTop: 14 }}>
        <button className="btn primary" onClick={() => onSave({ ...item, brand: item.brand.trim(), product: item.product.trim(), serving: item.serving.trim() })}>
          {initial ? 'Done' : 'Add'}
        </button>
        {onDelete && (
          <button className="btn danger" style={{ marginTop: 10 }} onClick={onDelete}>
            Remove
          </button>
        )}
      </div>
    </Sheet>
  );
}
