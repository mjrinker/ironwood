import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useExerciseMap } from '../lib/hooks';
import {
  defaultSelection, ENDPOINT, isRequired, kindOf, listItem, named, show, updateAt,
  type ArgValue, type BuilderState, type Field, type InputValue, type Schema, type TypeRef,
} from '../lib/gqlschema';
import { ExercisePicker } from './ExercisePicker';
import { Icon } from './Icon';
import { Seg, Sheet } from './ui';

/* ---------------- Builder ---------------- */

export function BuilderSheet({
  open,
  onClose,
  schema,
  state,
  onChange,
  notice,
}: {
  open: boolean;
  onClose: () => void;
  schema: Schema;
  state: BuilderState;
  onChange: (next: BuilderState) => void;
  /** What happened when the query box's text was read into the builder. */
  notice: BuilderNotice;
}) {
  const [path, setPath] = useState<string[]>([]);
  useEffect(() => setPath([]), [state.op]);

  // Walk down the checked fields to the level being shown.
  let typeName = state.op === 'query' ? schema.query : schema.mutation!;
  let sels = state[state.op];
  for (const p of path) {
    const f = schema.types.get(typeName)?.fields?.find((x) => x.name === p);
    if (!f || !sels[p]) break;
    typeName = named(f.type);
    sels = sels[p].fields;
  }
  const fields = schema.types.get(typeName)?.fields ?? [];

  const toggle = (f: Field) =>
    onChange(
      updateAt(state, path, (s) => {
        if (s[f.name]) {
          const { [f.name]: _gone, ...rest } = s;
          return rest;
        }
        return { ...s, [f.name]: { args: {}, fields: kindOf(schema, f.type) === 'OBJECT' ? defaultSelection(schema, f.type) : {} } };
      }),
    );
  const drill = (f: Field) => {
    if (!sels[f.name]) toggle(f);
    setPath([...path, f.name]);
  };
  const setArg = (f: Field, arg: string, v: ArgValue) =>
    onChange(updateAt(state, path, (s) => ({ ...s, [f.name]: { ...s[f.name], args: { ...s[f.name].args, [arg]: v } } })));

  const rootLabel = state.op === 'query' ? 'Query' : 'Mutation';
  return (
    <Sheet open={open} onClose={onClose} title="Build a Query">
      <div className="pad" style={{ marginBottom: 10 }}>
        <Seg<BuilderState['op']>
          value={state.op}
          options={[
            ['query', 'Query'],
            ['mutation', 'Mutation'],
          ]}
          onChange={(op) => onChange({ ...state, op, name: undefined })}
        />
      </div>
      <NoticeView notice={notice} />
      {state.op === 'mutation' && <p className="bld-note warn">Mutations change your data when you run them.</p>}

      <div className="bld-crumbs">
        {[rootLabel, ...path].map((p, i) => (
          <span key={i}>
            {i > 0 && <Icon name="right" size={14} className="faint" />}
            <button className={i === path.length ? 'here' : ''} onClick={() => setPath(path.slice(0, i))}>
              {p}
            </button>
          </span>
        ))}
      </div>

      <div className="bld-list">
        {fields.map((f) => {
          const on = !!sels[f.name];
          const isObj = kindOf(schema, f.type) === 'OBJECT';
          return (
            <div key={f.name} className={'bld-field' + (on ? ' on' : '')}>
              <div className="bld-row">
                <button className="bld-check" onClick={() => toggle(f)} aria-pressed={on} aria-label={`${on ? 'Uncheck' : 'Check'} ${f.name}`}>
                  <span className="bx">{on && <Icon name="check" size={15} stroke={3} />}</span>
                  <span className="grow">
                    <span className="bld-name">
                      {f.name}
                      {f.args.length > 0 && <span className="faint">(…)</span>}
                    </span>
                    <span className="bld-type">{show(f.type)}</span>
                    {f.description && <span className="bld-desc">{f.description}</span>}
                  </span>
                </button>
                {isObj && (
                  <button className="bld-drill" onClick={() => drill(f)} aria-label={`Open ${f.name}`}>
                    {on && <span className="bld-count">{Object.keys(sels[f.name].fields).length}</span>}
                    <Icon name="right" size={18} />
                  </button>
                )}
              </div>
              {on && f.args.length > 0 && (
                <div className="bld-args">
                  {f.args.map((a) => (
                    <ArgInput key={a.name} schema={schema} a={a} value={sels[f.name].args[a.name]} onChange={(v) => setArg(f, a.name, v)} />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="pad" style={{ marginTop: 12 }}>
        <button className="btn primary" onClick={onClose}>
          Done
        </button>
      </div>
    </Sheet>
  );
}

export type BuilderNotice =
  | null
  | { error: string }
  | { lost: string[]; inlined: string[] };

function NoticeView({ notice }: { notice: BuilderNotice }) {
  if (!notice) return null;
  if ('error' in notice)
    return <p className="bld-note warn">Couldn't read the query box: {notice.error} Checking anything here replaces it.</p>;
  if (!notice.lost.length && !notice.inlined.length) return <p className="bld-note">Read from the query box. Changes here rewrite it.</p>;
  return (
    <div className="bld-note">
      Read from the query box. Changing anything here rewrites it
      {notice.inlined.length > 0 && <> with {notice.inlined.map((n) => `$${n}`).join(', ')} written in from Variables</>}
      {notice.lost.length > 0 ? (
        <>
          {notice.inlined.length > 0 && ','} without:
          <ul>
            {notice.lost.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </>
      ) : (
        '.'
      )}
    </div>
  );
}

const singular = (name: string) => {
  const w = name.replace(/ies$/, 'y').replace(/s$/, '');
  return w[0].toUpperCase() + w.slice(1);
};
const asObject = (v: ArgValue) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as Record<string, ArgValue>;

/** A list of input objects (a workout's exercises, an exercise's sets) as cards, one open at a time. */
function ObjectList({ schema, a, value, onChange }: { schema: Schema; a: InputValue; value: ArgValue; onChange: (v: ArgValue) => void }) {
  const items = Array.isArray(value) ? value : [];
  const [open, setOpen] = useState<number | null>(items.length ? 0 : null);
  const ty = schema.types.get(named(listItem(a.type)!))!;
  const exercises = useExerciseMap();
  const label = singular(a.name);

  const summary = (v: ArgValue) => {
    const obj = asObject(v);
    const parts: string[] = [];
    for (const f of ty.inputFields ?? []) {
      const x = obj[f.name];
      if (Array.isArray(x)) {
        if (x.length) parts.push(`${x.length} ${x.length === 1 ? singular(f.name).toLowerCase() : f.name}`);
      } else if (typeof x === 'string' && x.trim()) parts.push(f.name === 'exerciseId' ? (exercises.get(x)?.name ?? x) : `${f.name} ${x}`);
    }
    return parts.slice(0, 3).join(' · ') || 'Empty';
  };

  return (
    <div className="bld-cards">
      {items.map((v, i) => (
        <div key={i} className={'bld-card' + (open === i ? ' open' : '')}>
          <div className="bld-card-head">
            <button className="grow" onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i}>
              <Icon name={open === i ? 'down' : 'right'} size={16} />
              <span className="bld-card-title">
                {label} {i + 1}
              </span>
              <span className="bld-card-sum">{summary(v)}</span>
            </button>
            <button
              className="bld-card-del"
              aria-label={`Remove ${label} ${i + 1}`}
              onClick={() => {
                onChange(items.filter((_, j) => j !== i));
                setOpen(null);
              }}
            >
              <Icon name="trash" size={17} />
            </button>
          </div>
          {open === i && (
            <div className="bld-group">
              {ty.inputFields!.map((f) => (
                <ArgInput
                  key={f.name}
                  schema={schema}
                  a={f}
                  value={asObject(v)[f.name]}
                  onChange={(x) => onChange(items.map((it, j) => (j === i ? { ...asObject(it), [f.name]: x } : it)))}
                />
              ))}
            </div>
          )}
        </div>
      ))}
      <button
        className="btn secondary sm"
        onClick={() => {
          // A new set starts as a copy of the one before it, like logging in the app.
          const prev = items[items.length - 1];
          const copy = label === 'Set' && prev && typeof prev === 'object' ? structuredClone(prev) : {};
          onChange([...items, copy]);
          setOpen(items.length);
        }}
      >
        <Icon name="plus" size={16} /> Add {label}
      </button>
    </div>
  );
}

/** Picks an exercise from the library instead of typing its id. */
function ExerciseIdInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const [picking, setPicking] = useState(false);
  const ex = useExerciseMap().get(value);
  return (
    <>
      <button className="field bld-pick" onClick={() => setPicking(true)}>
        <span className={'grow' + (value ? '' : ' faint')}>{ex?.name ?? (value || `${placeholder}: choose an exercise`)}</span>
        <Icon name="right" size={16} className="faint" />
      </button>
      {value && <span className="bld-type">{value}</span>}
      {/* Outside the sheet: its transform would pin a fixed overlay to the sheet, and it sits above the sheet. */}
      {picking &&
        createPortal(
          <div className="over-sheet">
            <ExercisePicker
              multi={false}
              title="Choose Exercise"
              onClose={() => setPicking(false)}
              onPick={(list) => {
                if (list[0]) onChange(list[0].id);
                setPicking(false);
              }}
            />
          </div>,
          document.body,
        )}
    </>
  );
}

function ArgLabel({ a }: { a: InputValue }) {
  return (
    <div className="bld-arg-label">
      <span className="bld-name">{a.name}</span>
      <span className="bld-type">
        {show(a.type)}
        {a.defaultValue != null && ` = ${a.defaultValue}`}
      </span>
    </div>
  );
}

/** One input per argument or input field, by type. Nested input objects get a group of their own. */
function ArgInput({ schema, a, value, onChange }: { schema: Schema; a: InputValue; value: ArgValue; onChange: (v: ArgValue) => void }) {
  const t = a.type;
  const item = listItem(t);
  const ty = schema.types.get(named(t));
  const str = typeof value === 'string' ? value : '';
  const placeholder = a.defaultValue != null ? `Default ${a.defaultValue}` : isRequired(t) ? 'Required' : 'Optional';

  let control;
  if (item && kindOf(schema, item) === 'INPUT_OBJECT') {
    control = <ObjectList schema={schema} a={a} value={value} onChange={onChange} />;
  } else if (a.name === 'exerciseId' && !item) {
    control = <ExerciseIdInput value={str} onChange={onChange} placeholder={placeholder} />;
  } else if (item && kindOf(schema, item) === 'ENUM') {
    const picked = Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : [];
    control = (
      <div className="bld-enums">
        {schema.types.get(named(item))!.enumValues!.map((e) => (
          <button
            key={e.name}
            className={'chip' + (picked.includes(e.name) ? ' on' : '')}
            onClick={() => onChange(picked.includes(e.name) ? picked.filter((x) => x !== e.name) : [...picked, e.name])}
          >
            {e.name}
          </button>
        ))}
      </div>
    );
  } else if (ty?.kind === 'INPUT_OBJECT') {
    const obj = (value && typeof value === 'object' && !Array.isArray(value) ? value : {}) as Record<string, ArgValue>;
    control = (
      <div className="bld-group">
        {ty.inputFields!.map((f) => (
          <ArgInput key={f.name} schema={schema} a={f} value={obj[f.name]} onChange={(v) => onChange({ ...obj, [f.name]: v })} />
        ))}
      </div>
    );
  } else if (ty?.kind === 'ENUM' || ty?.name === 'Boolean') {
    const options = ty.kind === 'ENUM' ? ty.enumValues!.map((e) => e.name) : ['true', 'false'];
    control = (
      <select className="field" value={str} onChange={(e) => onChange(e.target.value)}>
        <option value="">{placeholder}</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  } else if (ty?.name === 'DateTime') {
    control = (
      <input
        className="field"
        type="datetime-local"
        value={str ? toLocalInput(str) : ''}
        onChange={(e) => onChange(e.target.value ? new Date(e.target.value).toISOString() : '')}
      />
    );
  } else if (ty?.name === 'Date') {
    control = <input className="field" type="date" value={str} onChange={(e) => onChange(e.target.value)} />;
  } else {
    const numeric = ty?.name === 'Int' || ty?.name === 'Float';
    control = (
      <input
        className="field"
        inputMode={ty?.name === 'Int' ? 'numeric' : ty?.name === 'Float' ? 'decimal' : 'text'}
        placeholder={placeholder}
        value={item ? (Array.isArray(value) ? value.filter((x) => typeof x === 'string').join(', ') : '') : str}
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        onChange={(e) =>
          onChange(
            item
              ? e.target.value
                  .split(',')
                  .map((x) => x.trim())
                  .filter(Boolean)
              : numeric
                ? e.target.value.replace(/[^\d.-]/g, '')
                : e.target.value,
          )
        }
      />
    );
  }
  return (
    <div className="bld-arg">
      <ArgLabel a={a} />
      {a.description && <div className="bld-desc">{a.description}</div>}
      {control}
    </div>
  );
}

function toLocalInput(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/* ---------------- Schema browser ---------------- */

const GROUPS: [FullKind, string][] = [
  ['OBJECT', 'Types'],
  ['INPUT_OBJECT', 'Inputs'],
  ['ENUM', 'Enums'],
  ['SCALAR', 'Scalars'],
];
type FullKind = 'OBJECT' | 'INPUT_OBJECT' | 'ENUM' | 'SCALAR';

export function DocsSheet({ open, onClose, schema }: { open: boolean; onClose: () => void; schema: Schema | null }) {
  const [stack, setStack] = useState<string[]>([]);
  const [sdl, setSdl] = useState<string | null>(null);
  const [asText, setAsText] = useState(false);
  useEffect(() => {
    if (open && asText && sdl == null)
      fetch(`${ENDPOINT}?sdl`)
        .then((r) => r.text())
        .then(setSdl, () => setSdl("Couldn't load the schema."));
  }, [open, asText, sdl]);

  const go = (name: string) => setStack([...stack, name]);
  const cur = stack.length ? schema?.types.get(stack[stack.length - 1]) : undefined;

  const TypeLink = ({ t }: { t: TypeRef }) => (
    <button className="docs-type" onClick={() => go(named(t))}>
      {show(t)}
    </button>
  );

  return (
    <Sheet open={open} onClose={onClose} title={cur ? cur.name : 'Schema'}>
      {!cur && (
        <div className="pad" style={{ marginBottom: 10 }}>
          <Seg<'browse' | 'text'>
            value={asText ? 'text' : 'browse'}
            options={[
              ['browse', 'Browse'],
              ['text', 'As Text'],
            ]}
            onChange={(v) => setAsText(v === 'text')}
          />
        </div>
      )}
      {!schema && !asText && <p className="bld-note">Loading…</p>}

      {asText && !cur ? (
        <div className="pad">
          <pre className="code result">{sdl ?? 'Loading…'}</pre>
        </div>
      ) : cur ? (
        <div className="docs">
          <button className="docs-back" onClick={() => setStack(stack.slice(0, -1))}>
            <Icon name="back" size={16} /> {stack.length > 1 ? stack[stack.length - 2] : 'Schema'}
          </button>
          <div className="docs-kind">{cur.kind.replace('_', ' ').toLowerCase()}</div>
          {cur.description && <p className="docs-desc">{cur.description}</p>}
          {cur.fields?.map((f) => (
            <div key={f.name} className="docs-item">
              <div>
                <span className="bld-name">{f.name}</span>
                {f.args.length > 0 && (
                  <span className="faint">
                    (
                    {f.args.map((a, i) => (
                      <span key={a.name}>
                        {i > 0 && ', '}
                        {a.name}: <TypeLink t={a.type} />
                        {a.defaultValue != null && ` = ${a.defaultValue}`}
                      </span>
                    ))}
                    )
                  </span>
                )}
                : <TypeLink t={f.type} />
              </div>
              {f.description && <div className="bld-desc">{f.description}</div>}
            </div>
          ))}
          {cur.inputFields?.map((f) => (
            <div key={f.name} className="docs-item">
              <div>
                <span className="bld-name">{f.name}</span>: <TypeLink t={f.type} />
                {f.defaultValue != null && <span className="faint"> = {f.defaultValue}</span>}
              </div>
              {f.description && <div className="bld-desc">{f.description}</div>}
            </div>
          ))}
          {cur.enumValues?.map((e) => (
            <div key={e.name} className="docs-item">
              <span className="bld-name">{e.name}</span>
              {e.description && <div className="bld-desc">{e.description}</div>}
            </div>
          ))}
        </div>
      ) : (
        schema && (
          <div className="docs">
            <div className="docs-group">Start here</div>
            {[schema.query, schema.mutation].filter(Boolean).map((n) => (
              <button key={n} className="docs-row" onClick={() => go(n!)}>
                <span className="grow">
                  <span className="bld-name">{n}</span>
                  <span className="bld-desc">{n === schema.query ? 'Everything you can read' : 'Everything you can change'}</span>
                </span>
                <Icon name="right" size={16} className="faint" />
              </button>
            ))}
            {GROUPS.map(([kind, label]) => {
              const list = [...schema.types.values()].filter(
                (t) => t.kind === kind && !t.name.startsWith('__') && t.name !== schema.query && t.name !== schema.mutation,
              );
              return (
                <div key={kind}>
                  <div className="docs-group">{label}</div>
                  {list.map((t) => (
                    <button key={t.name} className="docs-row" onClick={() => go(t.name)}>
                      <span className="grow bld-name">{t.name}</span>
                      <Icon name="right" size={16} className="faint" />
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
        )
      )}
    </Sheet>
  );
}
