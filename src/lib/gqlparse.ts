// Reads query text back into the builder's model. Loaded only when the builder opens, so the
// GraphQL parser isn't part of the app's startup.
import { parse } from 'graphql/language/parser.js';
import type { FragmentDefinitionNode, SelectionSetNode, ValueNode } from 'graphql/language/ast';
import type { ArgValue, BuilderState, Schema, Sel, TypeRef } from './gqlschema';

// Kept local so this file only imports types from gqlschema (and runs under plain Node in tests).
const named = (t: TypeRef): string => t.name ?? named(t.ofType!);

export type ReadResult =
  | { error: string }
  | {
      state: Pick<BuilderState, 'op' | 'name'> & { sels: Record<string, Sel> };
      /** What the builder can't keep; rewriting the query drops these. */
      lost: string[];
      /** Variables whose values were read into the inputs; rewriting writes them into the query. */
      inlined: string[];
    };

export function readQuery(s: Schema, text: string, variablesText: string): ReadResult {
  let doc;
  try {
    doc = parse(text, { noLocation: true });
  } catch (e) {
    return { error: (e as Error).message.replace(/^Syntax Error: /, '') };
  }
  const lost = new Set<string>();
  const inlined = new Set<string>();

  // Comments: a # outside a string.
  if (/#/.test(text.replace(/"""[\s\S]*?"""|"(?:[^"\\\n]|\\.)*"/g, ''))) lost.add('comments');

  const fragments = new Map<string, FragmentDefinitionNode>();
  for (const d of doc.definitions) if (d.kind === 'FragmentDefinition') fragments.set(d.name.value, d);
  const ops = doc.definitions.filter((d) => d.kind === 'OperationDefinition');
  if (!ops.length) return { error: 'No query or mutation found.' };
  const op = ops[0];
  if (op.kind !== 'OperationDefinition') return { error: 'No query or mutation found.' };
  if (op.operation === 'subscription') return { error: "Subscriptions aren't supported." };
  for (const other of ops.slice(1)) if (other.kind === 'OperationDefinition') lost.add(`the other operation ${other.name?.value ?? '(unnamed)'}`);
  for (const d of op.directives ?? []) lost.add(`@${d.name.value}`);

  let vars: Record<string, unknown> = {};
  try {
    const v = variablesText.trim() ? JSON.parse(variablesText) : {};
    if (v && typeof v === 'object' && !Array.isArray(v)) vars = v;
  } catch {
    /* unreadable variables: variable references stay unresolved */
  }
  const defaults = new Map((op.variableDefinitions ?? []).map((d) => [d.variable.name.value, d.defaultValue]));

  const fromJson = (v: unknown): ArgValue =>
    v == null
      ? undefined
      : Array.isArray(v)
        ? v.map(fromJson)
        : typeof v === 'object'
          ? Object.fromEntries(Object.entries(v as object).map(([k, x]) => [k, fromJson(x)]))
          : String(v);

  const toArg = (node: ValueNode, where: string): ArgValue => {
    switch (node.kind) {
      case 'IntValue':
      case 'FloatValue':
      case 'StringValue':
      case 'EnumValue':
        return node.value;
      case 'BooleanValue':
        return String(node.value);
      case 'NullValue':
        return undefined;
      case 'ListValue':
        return node.values.map((x) => toArg(x, where));
      case 'ObjectValue':
        return Object.fromEntries(node.fields.map((f) => [f.name.value, toArg(f.value, where)]));
      case 'Variable': {
        const name = node.name.value;
        if (name in vars) {
          inlined.add(name);
          return fromJson(vars[name]);
        }
        const d = defaults.get(name);
        if (d) return toArg(d, where);
        lost.add(`$${name} in ${where} (no value under Variables)`);
        return undefined;
      }
    }
  };

  const walk = (typeName: string, set: SelectionSetNode, into: Record<string, Sel>, at: string, seen: Set<string>) => {
    const type = s.types.get(typeName);
    for (const node of set.selections) {
      if (node.kind === 'InlineFragment') {
        for (const d of node.directives ?? []) lost.add(`@${d.name.value} in ${at || 'the query'}`);
        walk(typeName, node.selectionSet, into, at, seen);
        continue;
      }
      if (node.kind === 'FragmentSpread') {
        const frag = fragments.get(node.name.value);
        if (!frag) lost.add(`...${node.name.value} (no such fragment)`);
        else if (!seen.has(frag.name.value)) {
          lost.add(`fragment ${frag.name.value} (its fields get written out in place)`);
          walk(typeName, frag.selectionSet, into, at, new Set([...seen, frag.name.value]));
        }
        continue;
      }
      const name = node.name.value;
      const where = at + name;
      if (name === '__typename') continue;
      const field = type?.fields?.find((f) => f.name === name);
      if (!field) {
        lost.add(`${where} (not in the schema)`);
        continue;
      }
      if (node.alias) lost.add(`the alias ${node.alias.value} on ${where}`);
      for (const d of node.directives ?? []) lost.add(`@${d.name.value} on ${where}`);
      const existing = into[name];
      if (existing && node.arguments?.length) lost.add(`the second ${where}`);
      const sel: Sel = existing ?? { args: {}, fields: {} };
      if (!existing)
        for (const a of node.arguments ?? []) {
          if (!field.args.some((x) => x.name === a.name.value)) lost.add(`${where}(${a.name.value}) (not in the schema)`);
          else sel.args[a.name.value] = toArg(a.value, where);
        }
      into[name] = sel;
      if (node.selectionSet) walk(named(field.type), node.selectionSet, sel.fields, where + '.', seen);
    }
  };

  const root = op.operation === 'mutation' ? s.mutation : s.query;
  if (!root) return { error: `This API has no ${op.operation}s.` };
  const sels: Record<string, Sel> = {};
  walk(root, op.selectionSet, sels, '', new Set());
  return { state: { op: op.operation, name: op.name?.value, sels }, lost: [...lost], inlined: [...inlined] };
}
