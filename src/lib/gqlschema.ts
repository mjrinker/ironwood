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

/* ---------- builder model ---------- */

/** A value typed into an argument: text for scalars, names for enums, arrays for lists, nested for input objects. */
export type ArgValue = string | ArgValue[] | { [field: string]: ArgValue } | undefined;
export interface Sel {
  args: Record<string, ArgValue>;
  /** Checked child fields. A field is checked when it has an entry. */
  fields: Record<string, Sel>;
}
export type Op = 'query' | 'mutation';
export interface BuilderState {
  op: Op;
  /** Operation name, kept when a hand-written query is read back. */
  name?: string;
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

const WIDTH = 64;

/** GraphQL literal for a value, or null when empty. Long objects and lists break over lines. */
function literal(s: Schema, t: TypeRef, v: ArgValue, indent: string): string | null {
  if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) return null;
  const item = listItem(t);
  if (item) {
    const parts = (Array.isArray(v) ? v : [v]).map((x) => literal(s, item, x, indent + '  ')).filter((x): x is string => x != null);
    if (!parts.length) return null;
    const flat = `[${parts.join(', ')}]`;
    return flat.length + indent.length <= WIDTH && !flat.includes('\n') ? flat : `[\n${parts.map((p) => indent + '  ' + p).join('\n')}\n${indent}]`;
  }
  const ty = s.types.get(named(t));
  if (ty?.kind === 'INPUT_OBJECT') {
    const obj = (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as Record<string, ArgValue>;
    const parts = (ty.inputFields ?? [])
      .map((f) => {
        const l = literal(s, f.type, obj[f.name], indent + '  ');
        return l == null ? null : `${f.name}: ${l}`;
      })
      .filter((x): x is string => x != null);
    if (!parts.length) return null;
    const flat = `{ ${parts.join(', ')} }`;
    return flat.length + indent.length <= WIDTH && !flat.includes('\n') ? flat : `{\n${parts.map((p) => indent + '  ' + p).join('\n')}\n${indent}}`;
  }
  if (typeof v !== 'string') return null;
  const raw = v.trim();
  if (!raw) return null;
  if (ty?.kind === 'ENUM') return raw;
  if (ty?.name === 'Int' || ty?.name === 'Float') return Number.isFinite(Number(raw)) ? String(Number(raw)) : null;
  if (ty?.name === 'Boolean') return raw === 'true' || raw === 'false' ? raw : null;
  return JSON.stringify(raw);
}

/** Required values left empty inside an input that is being sent, e.g. "createWorkout.input.exercises[0].exerciseId". */
function missingInside(s: Schema, t: TypeRef, v: ArgValue, at: string): string[] {
  const item = listItem(t);
  if (item) return Array.isArray(v) ? v.flatMap((x, i) => missingInside(s, item, x, `${at}[${i}]`)) : [];
  const ty = s.types.get(named(t));
  if (ty?.kind !== 'INPUT_OBJECT') return [];
  const obj = (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as Record<string, ArgValue>;
  return (ty.inputFields ?? []).flatMap((f) => {
    const v = obj[f.name];
    // Cards added to a list count even while empty, so their required fields get flagged.
    if (literal(s, f.type, v, '') == null && !(Array.isArray(v) && v.length))
      return isRequired(f.type) && f.defaultValue == null ? [`${at}.${f.name}`] : [];
    return missingInside(s, f.type, v, `${at}.${f.name}`);
  });
}

export interface Built {
  text: string;
  /** Required arguments still empty, as "field.arg" (with the path inside inputs). */
  missing: string[];
}

export function generate(s: Schema, state: BuilderState): Built {
  const root = state.op === 'query' ? s.query : s.mutation;
  const missing: string[] = [];
  const lines: string[] = [];
  const walk = (typeName: string, sels: Record<string, Sel>, indent: string) => {
    for (const f of s.types.get(typeName)?.fields ?? []) {
      const sel = sels[f.name];
      if (!sel) continue;
      const args: string[] = [];
      for (const a of f.args) {
        let lit = literal(s, a.type, sel.args[a.name], indent);
        if (lit == null && isRequired(a.type) && kindOf(s, a.type) === 'INPUT_OBJECT') lit = '{}';
        if (lit != null) args.push(`${a.name}: ${lit}`);
        else if (isRequired(a.type)) missing.push(`${f.name}.${a.name}`);
        if (lit != null || isRequired(a.type)) missing.push(...missingInside(s, a.type, sel.args[a.name], `${f.name}.${a.name}`));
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
  if (!lines.length) return { text: '', missing };
  return { text: `${state.op}${state.name ? ' ' + state.name : ''} {\n${lines.join('\n')}\n}`, missing };
}

/** Removes variables that were written into the query, keeping everything else in the Variables box. */
export function dropVariables(current: string, names: string[]): string {
  if (!names.length) return current;
  try {
    const v = JSON.parse(current);
    if (!v || typeof v !== 'object' || Array.isArray(v)) return current;
    for (const n of names) delete v[n];
    return Object.keys(v).length ? JSON.stringify(v, null, 2) : '';
  } catch {
    return current;
  }
}
