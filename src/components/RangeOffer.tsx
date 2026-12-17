// When progressive overload goes on, offer to turn single rep counts into ranges: progression moves
// the weight up once you reach the top of a range, so a fixed count gives it nothing to aim for.

import { useState } from 'react';
import { Sheet, Toggle } from './ui';

export interface RangeItem {
  key: string;
  name: string;
  /** Optional second line, e.g. the routine it's in. */
  where?: string;
  /** Compound or isolation: what the suggested range is based on. */
  movement?: string;
  from: string;
  to: string;
}

export function RangeOffer({ items, onApply, onClose }: { items: RangeItem[]; onApply: (keys: string[]) => void; onClose: () => void }) {
  const [on, setOn] = useState<Set<string>>(() => new Set(items.map((i) => i.key)));
  const all = on.size === items.length;
  const flip = (k: string, v: boolean) =>
    setOn((cur) => {
      const next = new Set(cur);
      if (v) next.add(k);
      else next.delete(k);
      return next;
    });
  const n = on.size;
  return (
    <Sheet open onClose={onClose} title="Use Rep Ranges?">
      <p className="pad" style={{ fontSize: 14, color: 'var(--text-2)', margin: '0 0 10px' }}>
        Progressive overload adds weight once you hit the top of a range on every set.{' '}
        {items.length === 1 ? 'This exercise uses' : `These ${items.length} exercises use`} a single rep count. Switch to a range suited to each one?
      </p>
      <div className="list">
        {items.length > 1 && (
          <div className="list-row">
            <div className="grow t">All exercises</div>
            <Toggle on={all} onChange={(v) => setOn(new Set(v ? items.map((i) => i.key) : []))} />
          </div>
        )}
        {items.map((i) => (
          <div className="list-row range-item" key={i.key}>
            <div className="grow">
              <div className="t">{i.name}</div>
              {i.where && <div className="s">{i.where}</div>}
              <div className="s">
                {on.has(i.key) ? (
                  <>
                    {i.from} → <b>{i.to}</b> reps{i.movement ? ` · ${i.movement}` : ''}
                  </>
                ) : (
                  <>Keeps {i.from} reps</>
                )}
              </div>
            </div>
            <Toggle on={on.has(i.key)} onChange={(v) => flip(i.key, v)} />
          </div>
        ))}
      </div>
      <div className="pad" style={{ paddingTop: 14 }}>
        <button className="btn primary" disabled={!n} onClick={() => onApply([...on])}>
          {n === items.length ? 'Use Ranges' : n ? `Use Ranges for ${n}` : 'Use Ranges'}
        </button>
        <button className="btn secondary" style={{ marginTop: 10 }} onClick={onClose}>
          Keep Rep Counts
        </button>
      </div>
    </Sheet>
  );
}
