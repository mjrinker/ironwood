// My Supplements: products saved for quick picking (synced table `supplements`).
import { db, uid } from '../db';
import type { Supplement } from '../types';
import type { IntakeItem } from './intake';

type Fields = Pick<IntakeItem, 'kind' | 'brand' | 'product' | 'serving' | 'servings' | 'per'>;

export const supplementKey = (x: Pick<IntakeItem, 'kind' | 'brand' | 'product'>) => `${x.kind}|${x.brand.trim().toLowerCase()}|${x.product.trim().toLowerCase()}`;

/** The saved one that's the same product, if any. */
export const findSaved = (saved: Supplement[], x: Pick<IntakeItem, 'kind' | 'brand' | 'product'>) => saved.find((s) => supplementKey(s) === supplementKey(x));

const fields = (x: Fields): Fields => ({
  kind: x.kind,
  brand: x.brand.trim(),
  product: x.product.trim(),
  serving: x.serving.trim(),
  servings: x.servings,
  per: { ...x.per },
});

/** Save (or update the saved copy of) a product. */
export async function saveSupplement(x: Fields, id?: string) {
  const all = await db.supplements.toArray();
  const existing = (id ? all.find((s) => s.id === id) : undefined) ?? findSaved(all, x);
  if (existing) {
    await db.supplements.update(existing.id, fields(x));
    return existing.id;
  }
  const s: Supplement = { id: uid(), ...fields(x), order: all.reduce((m, s) => Math.max(m, s.order + 1), 0) };
  await db.supplements.add(s);
  return s.id;
}

export const deleteSupplement = (id: string) => db.supplements.delete(id);

/** Saved ones in their order. */
export const sortSaved = (list: Supplement[]) => [...list].sort((a, b) => a.order - b.order);
