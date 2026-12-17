// Supplements and water logged with a workout: the pure part (types, totals, checks, history).

export type IntakeTiming = 'before' | 'during' | 'after';
export const TIMINGS: [IntakeTiming, string][] = [
  ['before', 'Before'],
  ['during', 'During'],
  ['after', 'After'],
];

export type SupplementKind = 'protein' | 'preworkout' | 'creatine' | 'electrolytes' | 'aminos' | 'carbs' | 'caffeine' | 'other';

export type NutrientKey =
  // macros
  | 'calories_kcal' | 'protein_g' | 'carbs_g' | 'fiber_g' | 'sugar_g' | 'fat_g' | 'saturated_fat_g' | 'monounsaturated_fat_g'
  | 'polyunsaturated_fat_g' | 'cholesterol_mg' | 'water_ml'
  // supplements Health has no type for
  | 'caffeine_mg' | 'creatine_g' | 'aminos_g'
  // vitamins
  | 'vitamin_a_mcg' | 'thiamin_mg' | 'riboflavin_mg' | 'niacin_mg' | 'pantothenic_acid_mg' | 'vitamin_b6_mg' | 'biotin_mcg'
  | 'folate_mcg' | 'vitamin_b12_mcg' | 'vitamin_c_mg' | 'vitamin_d_mcg' | 'vitamin_e_mg' | 'vitamin_k_mcg'
  // minerals
  | 'sodium_mg' | 'potassium_mg' | 'magnesium_mg' | 'calcium_mg' | 'chloride_mg' | 'phosphorus_mg' | 'iron_mg' | 'zinc_mg'
  | 'copper_mg' | 'manganese_mg' | 'selenium_mcg' | 'chromium_mcg' | 'molybdenum_mcg' | 'iodine_mcg';

/** Amounts in one serving. */
export type Nutrients = Partial<Record<NutrientKey, number>>;

export interface IntakeItem {
  timing: IntakeTiming;
  kind: SupplementKind;
  brand: string;
  product: string;
  /** What one serving is, in the person's words ("1 scoop", "1 can"). */
  serving: string;
  /** How many servings were taken. */
  servings: number;
  per: Nutrients;
}

export interface Intake {
  waterMl?: number;
  items: IntakeItem[];
}

export type NutrientUnit = 'kcal' | 'g' | 'mg' | 'mcg' | 'mL';
export type NutrientGroup = 'Basics' | 'Vitamins' | 'Minerals';
export const NUTRIENT_GROUPS: NutrientGroup[] = ['Basics', 'Vitamins', 'Minerals'];

export interface NutrientInfo {
  key: NutrientKey;
  label: string;
  unit: NutrientUnit;
  group: NutrientGroup;
  /** The Apple Health type the Shortcut logs it as, when Health has one. */
  health?: string;
}

const N = (key: NutrientKey, label: string, unit: NutrientUnit, group: NutrientGroup, health: string | null = label): NutrientInfo => ({
  key,
  label,
  unit,
  group,
  ...(health ? { health } : {}),
});

export const NUTRIENTS: NutrientInfo[] = [
  N('calories_kcal', 'Calories', 'kcal', 'Basics', 'Dietary Energy'),
  N('protein_g', 'Protein', 'g', 'Basics'),
  N('carbs_g', 'Carbs', 'g', 'Basics', 'Carbohydrates'),
  N('fiber_g', 'Fiber', 'g', 'Basics'),
  N('sugar_g', 'Sugar', 'g', 'Basics', 'Dietary Sugar'),
  N('fat_g', 'Fat', 'g', 'Basics', 'Total Fat'),
  N('saturated_fat_g', 'Saturated Fat', 'g', 'Basics'),
  N('monounsaturated_fat_g', 'Monounsaturated Fat', 'g', 'Basics'),
  N('polyunsaturated_fat_g', 'Polyunsaturated Fat', 'g', 'Basics'),
  N('cholesterol_mg', 'Cholesterol', 'mg', 'Basics', 'Dietary Cholesterol'),
  N('caffeine_mg', 'Caffeine', 'mg', 'Basics'),
  N('creatine_g', 'Creatine', 'g', 'Basics', null),
  N('aminos_g', 'Amino Acids (BCAA/EAA)', 'g', 'Basics', null),
  N('water_ml', 'Water', 'mL', 'Basics'),
  N('vitamin_a_mcg', 'Vitamin A', 'mcg', 'Vitamins'),
  N('thiamin_mg', 'Thiamin (B1)', 'mg', 'Vitamins', 'Thiamin'),
  N('riboflavin_mg', 'Riboflavin (B2)', 'mg', 'Vitamins', 'Riboflavin'),
  N('niacin_mg', 'Niacin (B3)', 'mg', 'Vitamins', 'Niacin'),
  N('pantothenic_acid_mg', 'Pantothenic Acid (B5)', 'mg', 'Vitamins', 'Pantothenic Acid'),
  N('vitamin_b6_mg', 'Vitamin B6', 'mg', 'Vitamins'),
  N('biotin_mcg', 'Biotin (B7)', 'mcg', 'Vitamins', 'Biotin'),
  N('folate_mcg', 'Folate (B9)', 'mcg', 'Vitamins', 'Folate'),
  N('vitamin_b12_mcg', 'Vitamin B12', 'mcg', 'Vitamins'),
  N('vitamin_c_mg', 'Vitamin C', 'mg', 'Vitamins'),
  N('vitamin_d_mcg', 'Vitamin D', 'mcg', 'Vitamins'),
  N('vitamin_e_mg', 'Vitamin E', 'mg', 'Vitamins'),
  N('vitamin_k_mcg', 'Vitamin K', 'mcg', 'Vitamins'),
  N('sodium_mg', 'Sodium', 'mg', 'Minerals'),
  N('potassium_mg', 'Potassium', 'mg', 'Minerals'),
  N('magnesium_mg', 'Magnesium', 'mg', 'Minerals'),
  N('calcium_mg', 'Calcium', 'mg', 'Minerals'),
  N('chloride_mg', 'Chloride', 'mg', 'Minerals'),
  N('phosphorus_mg', 'Phosphorus', 'mg', 'Minerals'),
  N('iron_mg', 'Iron', 'mg', 'Minerals'),
  N('zinc_mg', 'Zinc', 'mg', 'Minerals'),
  N('copper_mg', 'Copper', 'mg', 'Minerals'),
  N('manganese_mg', 'Manganese', 'mg', 'Minerals'),
  N('selenium_mcg', 'Selenium', 'mcg', 'Minerals'),
  N('chromium_mcg', 'Chromium', 'mcg', 'Minerals'),
  N('molybdenum_mcg', 'Molybdenum', 'mcg', 'Minerals'),
  N('iodine_mcg', 'Iodine', 'mcg', 'Minerals'),
];
export const NUTRIENT = Object.fromEntries(NUTRIENTS.map((n) => [n.key, n])) as Record<NutrientKey, NutrientInfo>;

export interface KindInfo {
  kind: SupplementKind;
  label: string;
  /** The fields shown straight away; the rest are a tap away. */
  fields: NutrientKey[];
  serving: string;
}

export const KINDS: KindInfo[] = [
  { kind: 'protein', label: 'Protein', fields: ['protein_g', 'calories_kcal', 'carbs_g', 'fat_g'], serving: '1 scoop' },
  { kind: 'preworkout', label: 'Pre-Workout', fields: ['caffeine_mg', 'calories_kcal', 'creatine_g'], serving: '1 scoop' },
  { kind: 'creatine', label: 'Creatine', fields: ['creatine_g'], serving: '1 scoop' },
  { kind: 'electrolytes', label: 'Electrolytes', fields: ['sodium_mg', 'potassium_mg', 'magnesium_mg', 'sugar_g'], serving: '1 packet' },
  { kind: 'aminos', label: 'BCAA / EAA', fields: ['aminos_g', 'calories_kcal'], serving: '1 scoop' },
  { kind: 'carbs', label: 'Carbs / Energy Gel', fields: ['carbs_g', 'calories_kcal', 'sugar_g', 'caffeine_mg'], serving: '1 gel' },
  { kind: 'caffeine', label: 'Caffeine / Coffee', fields: ['caffeine_mg'], serving: '1 cup' },
  { kind: 'other', label: 'Other', fields: ['calories_kcal', 'protein_g', 'carbs_g'], serving: '1 serving' },
];
export const KIND = Object.fromEntries(KINDS.map((k) => [k.kind, k])) as Record<SupplementKind, KindInfo>;

export const ML_PER_FLOZ = 29.5735;
export type VolumeUnit = 'ml' | 'floz';
export const toDisplayVolume = (ml: number, unit: VolumeUnit) => (unit === 'floz' ? ml / ML_PER_FLOZ : ml);
export const fromDisplayVolume = (v: number, unit: VolumeUnit) => (unit === 'floz' ? v * ML_PER_FLOZ : v);
export function fmtWater(ml: number, unit: VolumeUnit) {
  if (unit === 'floz') return `${Math.round(ml / ML_PER_FLOZ)} fl oz`;
  return ml >= 1000 ? `${Math.round(ml / 100) / 10} L` : `${Math.round(ml)} mL`;
}
/** A water bottle (or glass) you tap to add its size to the total. */
export interface WaterBottle {
  ml: number;
  name?: string;
}

export const MAX_BOTTLES = 12;
export const MAX_BOTTLE_ML = 5000;

/**
 * Sizes people actually pour where each unit is used, not conversions:
 * a cup and a big sports bottle in the US (8 and 24 fl oz); a glass and a 750 mL bottle elsewhere.
 */
export const DEFAULT_BOTTLES: Record<VolumeUnit, WaterBottle[]> = {
  floz: [{ ml: 8 * ML_PER_FLOZ }, { ml: 24 * ML_PER_FLOZ }],
  ml: [{ ml: 250 }, { ml: 750 }],
};

/** Your bottles, or the defaults for your unit until you change them. */
export const bottlesFor = (saved: WaterBottle[] | null | undefined, unit: VolumeUnit) => saved ?? DEFAULT_BOTTLES[unit];

/** Bottles from synced prefs that look right; undefined when the value is unusable. */
export function readBottles(v: unknown): WaterBottle[] | null | undefined {
  if (v === null) return null;
  if (!Array.isArray(v) || v.length > MAX_BOTTLES) return undefined;
  const out: WaterBottle[] = [];
  for (const b of v) {
    if (!b || typeof b !== 'object') return undefined;
    const { ml, name } = b as Record<string, unknown>;
    if (typeof ml !== 'number' || !(ml > 0) || ml > MAX_BOTTLE_ML) return undefined;
    if (name != null && (typeof name !== 'string' || name.length > 40)) return undefined;
    out.push(typeof name === 'string' && name.trim() ? { ml, name: name.trim() } : { ml });
  }
  return out;
}

const round = (n: number) => Math.round(n * 10) / 10;

/** Totals across every item (amount per serving × servings). */
export function totals(intake: Intake | null | undefined): Nutrients {
  const out: Nutrients = {};
  for (const it of intake?.items ?? []) {
    for (const [k, v] of Object.entries(it.per) as [NutrientKey, number][]) {
      if (v) out[k] = round((out[k] ?? 0) + v * it.servings);
    }
  }
  return out;
}

/** "25 g protein · 200 mg caffeine" (the largest few). */
export function fmtNutrients(n: Nutrients, max = 3) {
  const order = NUTRIENTS.filter((x) => n[x.key]);
  const parts = order.slice(0, max).map((x) => `${round(n[x.key]!)} ${x.unit} ${x.key === 'calories_kcal' ? '' : /[A-Z]/.test(x.label.slice(1)) ? x.label : x.label.toLowerCase()}`.trim());
  return parts.join(' · ') + (order.length > max ? ' …' : '');
}

export const itemName = (it: Pick<IntakeItem, 'brand' | 'product' | 'kind'>) =>
  [it.brand, it.product].map((s) => s.trim()).filter(Boolean).join(' ') || KIND[it.kind].label;

export const isEmpty = (i: Intake | null | undefined) => !i || (!i.waterMl && !i.items.length);

/** Every supplement by name, one a line ("Before: Ghost Legend ×2"), handy for a note. */
export const supplementNames = (intake: Intake | null | undefined) =>
  (intake?.items ?? []).map((it) => `${TIMINGS.find(([k]) => k === it.timing)![1]}: ${itemName(it)}${it.servings !== 1 ? ` ×${it.servings}` : ''}`).join('\n');

/** When each timing is logged in Health: 15 minutes before the start, the middle of the workout, the end. */
export const BEFORE_LEAD_MS = 15 * 60_000;
export function timingAt(timing: IntakeTiming, start: number, end: number): number {
  if (timing === 'before') return start - BEFORE_LEAD_MS;
  if (timing === 'during') return Math.round(start + (Math.max(end, start) - start) / 2);
  return end;
}

// ---- one Health sample per nutrient, for the Shortcut to loop over

/** Amounts in every unit Shortcuts offers for that kind of sample, by the unit's name there. */
const sig = (n: number) => Number(n.toPrecision(6));
export function unitValues(unit: NutrientUnit, amount: number): Record<string, number> {
  if (unit === 'kcal') return { Cal: sig(amount), kcal: sig(amount), cal: sig(amount * 1000), J: sig(amount * 4184), kJ: sig(amount * 4.184) };
  if (unit === 'mL')
    return { 'fl oz (US)': sig(amount / 29.5735295625), 'pt (US)': sig(amount / 473.176473), 'pt (Imperial)': sig(amount / 568.26125), 'fl oz (Imperial)': sig(amount / 28.4130625), L: sig(amount / 1000), mL: sig(amount) };
  const g = unit === 'mcg' ? amount / 1e6 : unit === 'mg' ? amount / 1000 : amount;
  // Health offers mcg only for the types measured in it.
  return { ...(unit === 'mcg' ? { mcg: sig(amount) } : {}), mg: sig(g * 1000), g: sig(g), kg: sig(g / 1000), oz: sig(g / 28.349523125), lbs: sig(g / 453.59237), st: sig(g / 6350.29318) };
}

export interface HealthNutrient {
  timing: IntakeTiming;
  /** When to log it (ms): see timingAt. */
  at: number;
  /** The Apple Health type, as Log Health Sample names it. */
  appleHealthName: string;
  /** The amount in its usual unit (mcg, mg, g, kcal or mL), and that unit. */
  value: number;
  unit: string;
  /** The same amount in every unit Shortcuts offers for the type. */
  values: Record<string, number>;
  /** What it came from; null for water. */
  supplement: { category: string; name: string } | null;
}

/**
 * Every sample to log in Health: each supplement's nutrients that Health has a type for (per
 * serving × servings), and the water (during). In order: timing, then water, then supplements
 * as logged. Nutrients Health has no type for (creatine, aminos) are left out.
 */
export function healthNutrients(intake: Intake | null | undefined, start: number, end: number): HealthNutrient[] {
  const out: HealthNutrient[] = [];
  for (const [timing] of TIMINGS) {
    const at = timingAt(timing, start, end);
    const ml = timing === 'during' ? Math.round(intake?.waterMl ?? 0) : 0;
    if (ml > 0) out.push({ timing, at, appleHealthName: 'Water', value: ml, unit: 'mL', values: unitValues('mL', ml), supplement: null });
    for (const it of intake?.items ?? []) {
      if (it.timing !== timing) continue;
      const supplement = { category: KIND[it.kind].label, name: itemName(it) };
      for (const n of NUTRIENTS) {
        const amount = round((it.per[n.key] ?? 0) * it.servings);
        if (!n.health || !(amount > 0)) continue;
        out.push({ timing, at, appleHealthName: n.health, value: amount, unit: n.unit, values: unitValues(n.unit, amount), supplement });
      }
    }
  }
  return out;
}

// ---- storage shape (snake_case, like the rest of the server's columns)

export function intakeOut(i: Intake | null | undefined) {
  if (isEmpty(i)) return null;
  return {
    water_ml: i!.waterMl ? Math.round(i!.waterMl) : null,
    items: i!.items.map((it) => ({ timing: it.timing, kind: it.kind, brand: it.brand, product: it.product, serving: it.serving, servings: it.servings, per: it.per })),
  };
}

const TIMING_KEYS = TIMINGS.map(([k]) => k) as string[];
const text = (v: unknown, max = 80) => (typeof v === 'string' ? v.slice(0, max) : '');
const amount = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= max ? v : undefined);

/** Amounts in a serving, as stored; anything that isn't a sensible amount is dropped. */
export function readNutrients(raw: unknown): Nutrients {
  const per: Nutrients = {};
  const p = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  for (const n of NUTRIENTS) {
    const v = amount(Number(p[n.key]), n.unit === 'mcg' ? 10_000_000 : n.unit === 'mg' ? 100_000 : 10_000);
    if (v) per[n.key] = v;
  }
  return per;
}

/** Reads a stored intake, dropping anything that doesn't look right. */
export function intakeIn(raw: unknown): Intake | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const items: IntakeItem[] = [];
  for (const x of Array.isArray(r.items) ? r.items.slice(0, 40) : []) {
    if (!x || typeof x !== 'object') continue;
    const o = x as Record<string, unknown>;
    const per = readNutrients(o.per);
    items.push({
      timing: TIMING_KEYS.includes(o.timing as string) ? (o.timing as IntakeTiming) : 'before',
      kind: (o.kind as string) in KIND ? (o.kind as SupplementKind) : 'other',
      brand: text(o.brand),
      product: text(o.product),
      serving: text(o.serving, 40),
      servings: amount(o.servings, 100) ?? 1,
      per,
    });
  }
  const waterMl = amount(r.water_ml, 20_000);
  const out: Intake = { ...(waterMl ? { waterMl } : {}), items };
  return isEmpty(out) ? null : out;
}

// ---- products you've had before

export interface Product {
  kind: SupplementKind;
  brand: string;
  product: string;
  serving: string;
  per: Nutrients;
  /** When it was last taken, and how. */
  last: number;
  servings: number;
  timing: IntakeTiming;
}

const productKey = (it: Pick<IntakeItem, 'kind' | 'brand' | 'product'>) => `${it.kind}|${it.brand.trim().toLowerCase()}|${it.product.trim().toLowerCase()}`;

/** Every product in past workouts, most recent first, as last entered. */
export function pastProducts(workouts: { start: number; intake?: Intake | null }[]): Product[] {
  const seen = new Map<string, Product>();
  for (const w of [...workouts].sort((a, b) => b.start - a.start)) {
    for (const it of w.intake?.items ?? []) {
      const k = productKey(it);
      if (!seen.has(k) && (it.brand.trim() || it.product.trim())) {
        seen.set(k, { kind: it.kind, brand: it.brand, product: it.product, serving: it.serving, per: it.per, last: w.start, servings: it.servings, timing: it.timing });
      }
    }
  }
  return [...seen.values()];
}

/** The most recent earlier workout's supplements, for "Same as last time". */
export function lastIntake(workouts: { start: number; intake?: Intake | null }[], before = Infinity): Intake | null {
  const prev = workouts.filter((w) => w.start < before && w.intake?.items.length).sort((a, b) => b.start - a.start)[0];
  return prev?.intake ? { items: prev.intake.items.map((it) => ({ ...it, per: { ...it.per } })) } : null;
}
