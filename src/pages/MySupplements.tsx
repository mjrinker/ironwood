import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { Icon } from '../components/Icon';
import { KindList, SupplementFields, type SupplementDraft } from '../components/IntakeEditor';
import { Nav, Sheet, confirmDanger, toast } from '../components/ui';
import { db } from '../db';
import { fmtNutrients, itemName, KIND, pastProducts, totals } from '../lib/intake';
import { deleteSupplement, findSaved, saveSupplement, sortSaved } from '../lib/supplements';

type Editing = { id?: string; draft: SupplementDraft | null };

export function MySupplements() {
  const saved = sortSaved(useLiveQuery(() => db.supplements.toArray(), []) ?? []);
  const history = useLiveQuery(() => db.workouts.filter((w) => !!w.intake?.items.length).toArray(), []);
  const suggestions = useMemo(() => pastProducts(history ?? []).filter((p) => !findSaved(saved, p)).slice(0, 8), [history, saved]);
  const [editing, setEditing] = useState<Editing | null>(null);

  const summary = (x: SupplementDraft) =>
    [KIND[x.kind].label, x.servings !== 1 ? `${x.servings} × ${x.serving || 'serving'}` : x.serving, fmtNutrients(totals({ items: [{ ...x, timing: 'before' }] }))]
      .filter(Boolean)
      .join(' · ');

  const save = async () => {
    const d = editing?.draft;
    if (!d) return;
    if (!d.brand.trim() && !d.product.trim()) return toast('Give it a brand or product name');
    await saveSupplement(d, editing.id);
    setEditing(null);
  };

  const remove = async () => {
    if (!editing?.id || !editing.draft) return;
    if (await confirmDanger(`Delete ${itemName(editing.draft)}?`, 'Workouts you logged it in keep it.')) {
      await deleteSupplement(editing.id);
      setEditing(null);
    }
  };

  return (
    <div className="page no-tabs">
      <Nav back title="My Supplements" />
      <div className="tip">Supplements you take often. They're first in the list when you add a supplement to a workout, one tap each.</div>

      {saved.length > 0 && (
        <div className="list">
          {saved.map((x) => (
            <button key={x.id} className="list-row" onClick={() => setEditing({ id: x.id, draft: { ...x, per: { ...x.per } } })}>
              <Icon name="starFilled" size={18} className="accent" />
              <div className="grow">
                <div className="t">{itemName(x)}</div>
                <div className="s">{summary(x)}</div>
              </div>
              <Icon name="right" size={18} className="chev" />
            </button>
          ))}
        </div>
      )}
      <div className="list" style={{ marginTop: saved.length ? 12 : 0 }}>
        <button className="list-row" onClick={() => setEditing({ draft: null })}>
          <Icon name="plus" className="accent" />
          <div className="grow t accent">New Supplement</div>
        </button>
      </div>

      {suggestions.length > 0 && (
        <>
          <div className="group-label">From Your Workouts</div>
          <div className="list">
            {suggestions.map((p) => (
              <button
                key={`${p.kind}|${p.brand}|${p.product}`}
                className="list-row"
                aria-label={`Save ${itemName(p)}`}
                onClick={async () => {
                  await saveSupplement(p);
                  toast(`Saved ${itemName(p)}`);
                }}
              >
                <Icon name="star" size={18} className="muted" />
                <div className="grow">
                  <div className="t">{itemName(p)}</div>
                  <div className="s">{summary(p)}</div>
                </div>
                <span className="val accent">Save</span>
              </button>
            ))}
          </div>
        </>
      )}

      {editing && !editing.draft && (
        <Sheet open onClose={() => setEditing(null)} title="New Supplement">
          <KindList onPick={(kind) => setEditing({ draft: { kind, brand: '', product: '', serving: KIND[kind].serving, servings: 1, per: {} } })} />
        </Sheet>
      )}
      {editing?.draft && (
        <Sheet open onClose={() => setEditing(null)} title={editing.id ? 'Edit Supplement' : KIND[editing.draft.kind].label}>
          <SupplementFields value={editing.draft} onChange={(draft) => setEditing({ ...editing, draft })} servingsLabel="Usual servings" />
          <div className="pad" style={{ marginTop: 14 }}>
            <button className="btn primary" onClick={save}>
              Save
            </button>
            {editing.id && (
              <button className="btn danger" style={{ marginTop: 10 }} onClick={remove}>
                Delete
              </button>
            )}
          </div>
        </Sheet>
      )}
    </div>
  );
}
