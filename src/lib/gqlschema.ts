// The API's schema, loaded by introspection, and the query builder's model: what is checked
// and what is typed in is kept here as data, separate from the query text it generates, so a
// parser can feed the same model later.

export const ENDPOINT = `${typeof location === 'undefined' ? '' : location.origin}/api/graphql`;

export interface TypeRef {
  kind: string;
  name: string | null;
  ofType: TypeRef | null;
}
export interface InputValue {
  name: string;
  description: string | null;
  type: TypeRef;
  defaultValue: string | null;
}
export interface Field {
  name: string;
  description: string | null;
  args: InputValue[];
  type: TypeRef;
}
export interface FullType {
  kind: 'OBJECT' | 'INPUT_OBJECT' | 'ENUM' | 'SCALAR' | 'LIST' | 'NON_NULL' | 'INTERFACE' | 'UNION';
  name: string;
  description: string | null;
  fields: Field[] | null;
  inputFields: InputValue[] | null;
  enumValues: { name: string; description: string | null }[] | null;
}
export interface Schema {
  query: string;
  mutation: string | null;
  types: Map<string, FullType>;
}

const INTROSPECTION = `query Schema {
  __schema {
    queryType { name }
    mutationType { name }
    types {
      kind name description
      fields { name description args { ...Input } type { ...Ref } }
      inputFields { ...Input }
      enumValues { name description }
    }
  }
}
fragment Input on __InputValue { name description defaultValue type { ...Ref } }
fragment Ref on __Type { kind name ofType { kind name ofType { kind name ofType { kind name ofType { kind name } } } } }`;

let cached: Promise<Schema> | null = null;

/** Introspection is public, so this needs no sign-in. Loaded once per visit. */
export function loadSchema(): Promise<Schema> {
  cached ??= fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: INTROSPECTION }),
  })
    .then((r) => r.json())
    .then((b) => {
      const s = b?.data?.__schema;
      if (!s) throw new Error(b?.errors?.[0]?.message ?? "Couldn't load the schema");
      return {
        query: s.queryType.name,
        mutation: s.mutationType?.name ?? null,
        types: new Map<string, FullType>(s.types.map((t: FullType) => [t.name, t])),
      };
    })
    .catch((e) => {
      cached = null;
      throw e;
    });
  return cached;
}

/* ---------- type helpers ---------- */

export const named = (t: TypeRef): string => t.name ?? named(t.ofType!);
export const show = (t: TypeRef): string =>
  t.kind === 'NON_NULL' ? show(t.ofType!) + '!' : t.kind === 'LIST' ? `[${show(t.ofType!)}]` : t.name!;
export const isRequired = (t: TypeRef) => t.kind === 'NON_NULL';
/** The item type when `t` is a list, else null. */
export const listItem = (t: TypeRef): TypeRef | null => {
  const u = t.kind === 'NON_NULL' ? t.ofType! : t;
  return u.kind === 'LIST' ? u.ofType! : null;
};
export const kindOf = (s: Schema, t: TypeRef) => s.types.get(named(t))?.kind;

/**
 * Inputs with lists of objects (a workout's exercises and their sets) are too deep for form fields
 * on a phone in this version: the builder passes them as a variable with a ready-made template.
 */
export function isComplexInput(s: Schema, t: TypeRef, seen = new Set<string>()): boolean {
  const ty = s.types.get(named(t));
  if (ty?.kind !== 'INPUT_OBJECT' || seen.has(ty.name)) return false;
  return (ty.inputFields ?? []).some((f) => {
    const item = listItem(f.type);
    if (item && kindOf(s, item) === 'INPUT_OBJECT') return true;
    return isComplexInput(s, f.type, new Set([...seen, ty.name]));
  });
}

/* ---------- builder model ---------- */

/** A value typed into an argument: text for scalars, names for enums, nested for input objects. */
export type ArgValue = string | string[] | { [field: string]: ArgValue } | undefined;
export interface Sel {
  args: Record<string, ArgValue>;
  /** Checked child fields. A field is checked when it has an entry. */
  fields: Record<string, Sel>;
}
export type Op = 'query' | 'mutation';
export interface BuilderState {
  op: Op;
  query: Record<string, Sel>;
  mutation: Record<string, Sel>;
}
export const emptyBuilder = (): BuilderState => ({ op: 'query', query: {}, mutation: {} });

const PREFERRED = ['title', 'name', 'id', 'totalCount', 'type', 'date'];

/** What to check inside an object field when it is first checked, so the query is valid right away. */
export function defaultSelection(s: Schema, t: TypeRef): Record<string, Sel> {
  const fields = s.types.get(named(t))?.fields ?? [];
  const scalars = fields.filter((f) => kindOf(s, f.type) !== 'OBJECT' && !f.args.some((a) => isRequired(a.type)));
  const pick = PREFERRED.map((n) => scalars.find((f) => f.name === n)).find(Boolean) ?? scalars[0];
  return pick ? { [pick.name]: { args: {}, fields: {} } } : {};
}

/** Returns a copy of `state` with the checked fields at `path` replaced by `fn`'s result. */
export function updateAt(state: BuilderState, path: string[], fn: (sels: Record<string, Sel>) => Record<string, Sel>): BuilderState {
  const rec = (sels: Record<string, Sel>, i: number): Record<string, Sel> =>
    i === path.length ? fn(sels) : { ...sels, [path[i]]: { ...sels[path[i]], fields: rec(sels[path[i]].fields, i + 1) } };
  return { ...state, [state.op]: rec(state[state.op], 0) };
}

/* ---------- query text ---------- */

const cap = (x: string) => x[0].toUpperCase() + x.slice(1);

function literal(s: Schema, t: TypeRef, v: ArgValue): string | null {
  if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) return null;
  const item = listItem(t);
  if (item) {
    const parts = (Array.isArray(v) ? v : [v as string]).map((x) => literal(s, item, x)).filter((x) => x != null);
    return parts.length ? `[${parts.join(', ')}]` : null;
  }
  const ty = s.types.get(named(t));
  if (ty?.kind === 'INPUT_OBJECT') {
    const obj = (typeof v === 'object' && !Array.isArray(v) ? v : {}) as Record<string, ArgValue>;
    const parts = (ty.inputFields ?? [])
      .map((f) => {
        const l = literal(s, f.type, obj[f.name]);
        return l == null ? null : `${f.name}: ${l}`;
      })
      .filter(Boolean);
    return parts.length ? `{ ${parts.join(', ')} }` : null;
  }
  const raw = String(v).trim();
  if (!raw) return null;
  if (ty?.kind === 'ENUM') return raw;
  if (ty?.name === 'Int' || ty?.name === 'Float') return Number.isFinite(Number(raw)) ? String(Number(raw)) : null;
  if (ty?.name === 'Boolean') return raw === 'true' || raw === 'false' ? raw : null;
  return JSON.stringify(raw);
}

/** Required fields left empty inside an input object that is being sent. */
function missingInside(s: Schema, t: TypeRef, v: ArgValue, at: string): string[] {
  const ty = s.types.get(named(t));
  if (ty?.kind !== 'INPUT_OBJECT' || listItem(t)) return [];
  const obj = (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as Record<string, ArgValue>;
  return (ty.inputFields ?? []).flatMap((f) => {
    const lit = literal(s, f.type, obj[f.name]);
    if (lit == null) return isRequired(f.type) && f.defaultValue == null ? [`${at}.${f.name}`] : [];
    return missingInside(s, f.type, obj[f.name], `${at}.${f.name}`);
  });
}

/** A starting value for a variable: required fields, one item in each list, sample values. */
export function sample(s: Schema, t: TypeRef, depth = 0): unknown {
  const item = listItem(t);
  if (item) return [sample(s, item, depth + 1)];
  const ty = s.types.get(named(t));
  if (ty?.kind === 'INPUT_OBJECT') {
    if (depth > 6) return {};
    const fields = ty.inputFields ?? [];
    const wanted = fields.filter((f) => isRequired(f.type) || listItem(f.type));
    const pick = wanted.length ? wanted : fields.filter((f) => f.defaultValue == null).slice(0, 2);
    return Object.fromEntries(pick.map((f) => [f.name, sample(s, f.type, depth + 1)]));
  }
  if (ty?.kind === 'ENUM') return ty.enumValues?.[0]?.name ?? '';
  switch (ty?.name) {
    case 'Int':
    case 'Float':
      return 0;
    case 'Boolean':
      return false;
    case 'DateTime':
      return new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    case 'Date':
      return new Date().toLocaleDateString('en-CA');
    default:
      return '';
  }
}

export interface Built {
  text: string;
  /** Variables the query declares, with a template for each. */
  vars: Record<string, { type: string; template: unknown }>;
  /** Required arguments still empty, as "field.arg". */
  missing: string[];
}

export function generate(s: Schema, state: BuilderState): Built {
  const root = state.op === 'query' ? s.query : s.mutation;
  const vars: Built['vars'] = {};
  const missing: string[] = [];
  const lines: string[] = [];
  const walk = (typeName: string, sels: Record<string, Sel>, indent: string) => {
    for (const f of s.types.get(typeName)?.fields ?? []) {
      const sel = sels[f.name];
      if (!sel) continue;
      const args: string[] = [];
      for (const a of f.args) {
        if (isComplexInput(s, a.type)) {
          const name = f.name + cap(a.name);
          vars[name] = { type: show(a.type), template: sample(s, a.type) };
          args.push(`${a.name}: $${name}`);
          continue;
        }
        let lit = literal(s, a.type, sel.args[a.name]);
        if (lit == null && isRequired(a.type) && kindOf(s, a.type) === 'INPUT_OBJECT') lit = '{}';
        if (lit != null) args.push(`${a.name}: ${lit}`);
        else if (isRequired(a.type)) missing.push(`${f.name}.${a.name}`);
        if (kindOf(s, a.type) === 'INPUT_OBJECT' && (lit != null || isRequired(a.type)))
          missing.push(...missingInside(s, a.type, sel.args[a.name], `${f.name}.${a.name}`));
      }
      const head = indent + f.name + (args.length ? `(${args.join(', ')})` : '');
      if (kindOf(s, f.type) === 'OBJECT') {
        lines.push(head + ' {');
        const before = lines.length;
        walk(named(f.type), sel.fields, indent + '  ');
        if (lines.length === before) lines.push(indent + '  __typename');
        lines.push(indent + '}');
      } else lines.push(head);
    }
  };
  if (root) walk(root, state[state.op], '  ');
  if (!lines.length) return { text: '', vars, missing };
  const decl = Object.entries(vars)
    .map(([k, v]) => `$${k}: ${v.type}`)
    .join(', ');
  return { text: `${state.op}${decl ? `(${decl})` : ''} {\n${lines.join('\n')}\n}`, vars, missing };
}

/**
 * New variables text: values already typed in are kept, templates fill new variables, and
 * variables the builder added earlier but no longer uses are dropped. Unparseable text is replaced
 * only when the builder needs variables.
 */
export function mergeVariables(current: string, built: Built, previouslyBuilt: string[]): string {
  const need = Object.keys(built.vars);
  let cur: Record<string, unknown> = {};
  try {
    const parsed = current.trim() ? JSON.parse(current) : {};
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) cur = parsed;
  } catch {
    if (!need.length) return current;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(cur)) if (need.includes(k) || !previouslyBuilt.includes(k)) out[k] = v;
  for (const k of need) if (!(k in out)) out[k] = built.vars[k].template;
  return Object.keys(out).length ? JSON.stringify(out, null, 2) : '';
}
