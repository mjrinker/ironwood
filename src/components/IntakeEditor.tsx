import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useRef, useState } from 'react';
import { db } from '../db';
import {
  KIND,
  KINDS,
  NUTRIENT,
  NUTRIENTS,
  NUTRIENT_GROUPS,
  TIMINGS,
  DEFAULT_BOTTLES,
  ML_PER_FLOZ,
  MAX_BOTTLES,
  MAX_BOTTLE_ML,
  bottlesFor,
  type VolumeUnit,
  type WaterBottle,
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
import { NumInput, Seg, Sheet, Toggle } from './ui';
import { findSaved, saveSupplement, sortSaved } from '../lib/supplements';

const inputStyle = { border: 0, background: 'none', textAlign: 'right' as const, outline: 'none', fontSize: 15, color: 'var(--text-2)', width: '60%' };
const trim1 = (n: number) => Math.round(n * 10) / 10;

/** Supplements and water for one workout: used when saving a workout and when editing one. */
export function IntakeEditor({ value, onChange, before }: { value: Intake; onChange: (i: Intake) => void; before?: number }) {
  const unit = useSettings((s) => s.volumeUnit);
  const savedBottles = useSettings((s) => s.waterBottles);
  const [tally, setTally] = useState<Record<number, number>>({});
  const [editBottles, setEditBottles] = useState(false);
  const history = useLiveQuery(() => db.workouts.filter((w) => !!w.intake?.items.length).toArray(), []);
  const products = useMemo(() => pastProducts((history ?? []).filter((w) => before == null || w.start < before)), [history, before]);
  const last = useMemo(() => lastIntake(history ?? [], before), [history, before]);
  const [editing, setEditing] = useState<{ index: number | null; timing: IntakeTiming } | null>(null);

  const water = value.waterMl ?? 0;
  // Taps can land faster than the parent re-renders: count from the latest total, not this render's.
  const waterNow = useRef(water);
  waterNow.current = water;
  const setWater = (ml: number | undefined) => {
    const next = ml && ml > 0 ? Math.min(ml, 20_000) : undefined;
    waterNow.current = next ?? 0;
    onChange({ ...value, waterMl: next });
  };
  const bottles = bottlesFor(savedBottles, unit);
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
      <div className="chips wrap bottle-chips">
        {bottles.map((b, i) => (
          <button
            key={i}
            className="chip bottle-chip"
            onClick={() => {
              setWater(waterNow.current + b.ml);
              setTally((t) => ({ ...t, [i]: (t[i] ?? 0) + 1 }));
            }}
          >
            <Icon name="plus" size={14} stroke={2.4} /> {bottleLabel(b, unit)}
            {!!tally[i] && <span className="bottle-count">×{tally[i]}</span>}
          </button>
        ))}
        <button className="chip" onClick={() => setEditBottles(true)} aria-label="Edit water bottles">
          <Icon name="edit" size={15} />
        </button>
        {water > 0 && (
          <button
            className="chip"
            onClick={() => {
              setWater(undefined);
              setTally({});
            }}
          >
            Clear
          </button>
        )}
      </div>
      {editBottles && <BottleSheet unit={unit} onClose={() => setEditBottles(false)} />}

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

/** The details of a supplement: brand, product, serving and what's in one. Shared with My Supplements. */
export type SupplementDraft = Pick<IntakeItem, 'kind' | 'brand' | 'product' | 'serving' | 'servings' | 'per'>;

export function SupplementFields<T extends SupplementDraft>({ value, onChange, servingsLabel = 'Servings taken' }: { value: T; onChange: (v: T) => void; servingsLabel?: string }) {
  const [extra, setExtra] = useState<NutrientKey[]>([]);
  const [more, setMore] = useState(false);
  const kind = KIND[value.kind];
  const shown = [...new Set([...kind.fields, ...(Object.keys(value.per) as NutrientKey[]), ...extra])];
  const hidden = NUTRIENTS.filter((n) => !shown.includes(n.key));
  const set = (p: Partial<SupplementDraft>) => onChange({ ...value, ...p });
  const setPer = (k: NutrientKey, v: number | undefined) => {
    const per = { ...value.per };
    if (v && v > 0) per[k] = v;
    else delete per[k];
    set({ per });
  };
  return (
    <>
      <div className="list">
        <label className="list-row">
          <div className="grow t">Brand</div>
          <input style={inputStyle} value={value.brand} maxLength={80} placeholder="Optional" onChange={(e) => set({ brand: e.target.value })} />
        </label>
        <label className="list-row">
          <div className="grow t">Product</div>
          <input style={inputStyle} value={value.product} maxLength={80} placeholder="Optional" onChange={(e) => set({ product: e.target.value })} />
        </label>
        <label className="list-row">
          <div className="grow t">Serving</div>
          <input style={inputStyle} value={value.serving} maxLength={40} placeholder="1 scoop" onChange={(e) => set({ serving: e.target.value })} />
        </label>
        <label className="list-row">
          <div className="grow t">{servingsLabel}</div>
          <div style={{ width: 70 }}>
            <NumInput value={value.servings} onChange={(v) => set({ servings: v && v > 0 ? Math.min(v, 100) : 1 })} />
          </div>
        </label>
      </div>

      <div className="group-label">In One Serving</div>
      <div className="list">
        {shown.map((k) => (
          <label key={k} className="list-row">
            <div className="grow t">{NUTRIENT[k].label}</div>
            <div style={{ width: 80 }}>
              <NumInput value={value.per[k]} onChange={(v) => setPer(k, v)} placeholder="0" />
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
      {more &&
        NUTRIENT_GROUPS.map((g) => {
          const list = hidden.filter((n) => n.group === g);
          return list.length ? (
            <div key={g}>
              <div className="group-label">{g}</div>
              <div className="chips wrap">
                {list.map((n) => (
                  <button key={n.key} className="chip" onClick={() => setExtra([...extra, n.key])}>
                    + {n.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null;
        })}
    </>
  );
}

/** Choosing a type for a new supplement. */
export function KindList({ onPick }: { onPick: (k: SupplementKind) => void }) {
  return (
    <div className="list">
      {KINDS.map((k) => (
        <button key={k.kind} className="list-row" onClick={() => onPick(k.kind)}>
          <div className="grow t">{k.label}</div>
          <Icon name="right" size={18} className="chev" />
        </button>
      ))}
    </div>
  );
}

const cleaned = <T extends SupplementDraft>(x: T): T => ({ ...x, brand: x.brand.trim(), product: x.product.trim(), serving: x.serving.trim() });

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
  const saved = sortSaved(useLiveQuery(() => db.supplements.toArray(), []) ?? []);
  const [item, setItem] = useState<IntakeItem | null>(initial);
  // Save to (or update in) My Supplements.
  const [keep, setKeep] = useState(false);

  const pick = (x: SupplementDraft) => onSave({ timing, kind: x.kind, brand: x.brand, product: x.product, serving: x.serving, servings: x.servings, per: { ...x.per } });

  // Step 1: one of My Supplements, one you've had, or a type for a new one.
  if (!item) {
    const recent = products.filter((p) => !findSaved(saved, p));
    const start = (kind: SupplementKind) => setItem({ timing, kind, brand: '', product: '', serving: KIND[kind].serving, servings: 1, per: {} });
    return (
      <Sheet open onClose={onClose} title="Add Supplement">
        {saved.length > 0 && (
          <>
            <div className="group-label">My Supplements</div>
            <div className="list">
              {saved.map((x) => (
                <button key={x.id} className="list-row" onClick={() => pick(x)}>
                  <Icon name="starFilled" size={18} className="accent" />
                  <div className="grow">
                    <div className="t">{itemName(x)}</div>
                    <div className="s">{[KIND[x.kind].label, fmtNutrients(totals({ items: [{ ...x, timing }] }))].filter(Boolean).join(' · ')}</div>
                  </div>
                  <Icon name="plus" size={18} className="accent" />
                </button>
              ))}
            </div>
          </>
        )}
        {recent.length > 0 && (
          <>
            <div className="group-label">Recent</div>
            <div className="list">
              {recent.slice(0, 6).map((p) => (
                <button key={`${p.kind}|${p.brand}|${p.product}`} className="list-row" onClick={() => pick(p)}>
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
        <div className="group-label">New</div>
        <KindList onPick={start} />
      </Sheet>
    );
  }

  // Step 2: the details.
  const kind = KIND[item.kind];
  const same = [...saved.filter((x) => x.kind === item.kind), ...products.filter((p) => p.kind === item.kind && !findSaved(saved, p))];
  const match = findSaved(saved, item);
  const keepOn = keep;
  const t = totals({ items: [item] });
  const fill = (p: SupplementDraft) => setItem({ ...item, brand: p.brand, product: p.product, serving: p.serving, servings: p.servings, per: { ...p.per } });
  const named = !!(item.brand.trim() || item.product.trim());

  const done = async () => {
    const it = cleaned(item);
    if (keepOn && named) await saveSupplement(it);
    onSave(it);
  };

  return (
    <Sheet open onClose={onClose} title={initial ? 'Edit Supplement' : kind.label}>
      {!initial && same.length > 0 && (
        <>
          <div className="group-label">Fill In From</div>
          <div className="chips">
            {same.slice(0, 10).map((p) => (
              <button key={`${p.brand}|${p.product}`} className="chip" onClick={() => fill(p)}>
                {itemName(p)}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="pad" style={{ margin: '6px 0 10px' }}>
        <Seg value={item.timing} options={TIMINGS} onChange={(v) => setItem({ ...item, timing: v })} />
      </div>
      <SupplementFields value={item} onChange={setItem} />
      {Object.keys(t).length > 0 && item.servings !== 1 && (
        <div className="tip" style={{ marginTop: 10 }}>
          <b>Taken:</b> {fmtNutrients(t, 12)}
        </div>
      )}
      <div className="list" style={{ marginTop: 12 }}>
        <div className="list-row">
          <Icon name={match || (keepOn && named) ? 'starFilled' : 'star'} size={18} className="accent" />
          <div className="grow">
            <div className="t">{match ? 'Update in My Supplements' : 'Save to My Supplements'}</div>
            <div className="s">{!named ? 'Give it a brand or product name first' : match ? 'Saved already; turn on to keep these details' : 'For quick picking next time'}</div>
          </div>
          <Toggle on={keepOn && named} onChange={(v) => named && setKeep(v)} />
        </div>
      </div>
      <div className="pad" style={{ marginTop: 14 }}>
        <button className="btn primary" onClick={done}>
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

const trimOz = (ml: number) => Math.round((ml / ML_PER_FLOZ) * 10) / 10;

/** "24 fl oz", "750 mL", or "Hydro Flask · 32 fl oz". */
export function bottleLabel(b: WaterBottle, unit: VolumeUnit) {
  const size = unit === 'floz' ? `${trimOz(b.ml)} fl oz` : fmtWater(b.ml, unit);
  return b.name ? `${b.name} · ${size}` : size;
}

/** Add, rename, resize or remove your water bottles. They sync with your settings. */
function BottleSheet({ unit, onClose }: { unit: VolumeUnit; onClose: () => void }) {
  const saved = useSettings((s) => s.waterBottles);
  const set = useSettings((s) => s.set);
  const list = bottlesFor(saved, unit);
  const save = (next: WaterBottle[]) => set({ waterBottles: next });
  const patch = (i: number, p: Partial<WaterBottle>) => save(list.map((b, j) => (j === i ? { ...b, ...p } : b)));
  const u = unit === 'floz' ? 'fl oz' : 'mL';
  return (
    <Sheet open onClose={onClose} title="Water Bottles">
      <p className="pad muted" style={{ fontSize: 13, margin: '0 0 10px' }}>
        Tap a bottle as many times as you drank it to add it to your water.
      </p>
      <div className="list">
        {list.map((b, i) => (
          <div className="list-row bottle-row" key={i}>
            <input
              className="bottle-name"
              value={b.name ?? ''}
              maxLength={40}
              placeholder="Name (optional)"
              onChange={(e) => patch(i, { name: e.target.value || undefined })}
            />
            <div style={{ width: 70 }}>
              <NumInput
                value={unit === 'floz' ? trimOz(b.ml) : Math.round(b.ml)}
                decimals={unit === 'floz'}
                onChange={(v) => v != null && v > 0 && patch(i, { ml: Math.min(MAX_BOTTLE_ML, fromDisplayVolume(v, unit)) })}
              />
            </div>
            <span className="muted" style={{ fontSize: 14, minWidth: 34 }}>
              {u}
            </span>
            <button className="nav-btn" aria-label={`Remove ${bottleLabel(b, unit)}`} onClick={() => save(list.filter((_, j) => j !== i))}>
              <Icon name="x" size={18} />
            </button>
          </div>
        ))}
      </div>
      <div className="pad" style={{ paddingTop: 12 }}>
        {list.length < MAX_BOTTLES && (
          <button className="btn secondary" onClick={() => save([...list, { ml: list[list.length - 1]?.ml ?? DEFAULT_BOTTLES[unit][0].ml }])}>
            <Icon name="plus" size={18} /> Add Bottle
          </button>
        )}
        {saved && (
          <button className="btn secondary" style={{ marginTop: 10 }} onClick={() => set({ waterBottles: null })}>
            Reset to {DEFAULT_BOTTLES[unit].map((b) => bottleLabel(b, unit)).join(' and ')}
          </button>
        )}
        <button className="btn primary" style={{ marginTop: 10 }} onClick={onClose}>
          Done
        </button>
      </div>
    </Sheet>
  );
}
