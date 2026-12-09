import { useState } from 'react';
import { Icon } from '../components/Icon';
import { BuilderSheet, DocsSheet } from '../components/ApiBuilder';
import { Nav, toast } from '../components/ui';
import { emptyBuilder, ENDPOINT, generate, loadSchema, mergeVariables, type Built, type BuilderState, type Schema } from '../lib/gqlschema';
import { supabase } from '../lib/supabase';

const weekAgo = () => new Date(Date.now() - 7 * 86400000).toISOString();

export const EXAMPLES: { name: string; query: string; variables?: () => string; writes?: boolean }[] = [
  {
    name: 'Recent workouts',
    query: `query RecentWorkouts {
  workouts(pageSize: 5) {
    totalCount
    items {
      title
      startTime
      durationSeconds
      volumeKg
      exercises {
        exercise { title }
        sets { type weightKg reps }
      }
    }
  }
}`,
  },
  {
    name: 'Profile',
    query: `query Profile {
  me { name createdAt }
  workoutCount
}`,
  },
  {
    name: 'Routines',
    query: `query Routines {
  routines(pageSize: 20) {
    items {
      title
      folder { title }
      exercises {
        exercise { title }
        sets { weightKg reps }
      }
    }
  }
}`,
  },
  {
    name: 'Exercises',
    query: `query Exercises {
  exercises(pageSize: 20) {
    totalCount
    items { id title equipment primaryMuscleGroup isCustom }
  }
}`,
  },
  {
    name: 'Measurements',
    query: `query Measurements {
  bodyMeasurements(pageSize: 10) {
    items { date weightKg bodyFatPercent waistCm }
  }
}`,
  },
  {
    name: 'Changes this week',
    query: `query Changes($since: DateTime!) {
  workoutEvents(since: $since, pageSize: 20) {
    totalCount
    items {
      type
      id
      deletedAt
      workout { title updatedAt }
    }
  }
}`,
    variables: () => JSON.stringify({ since: weekAgo() }, null, 2),
  },
  {
    name: 'Log body weight',
    writes: true,
    query: `mutation LogWeight($kg: Float!) {
  createBodyMeasurement(input: { weightKg: $kg }) {
    id
    date
    weightKg
  }
}`,
    variables: () => JSON.stringify({ kg: 80 }, null, 2),
  },
];

interface Result {
  status: number;
  ms: number;
  text: string;
  ok: boolean;
}

export function ApiExplorer() {
  const [pick, setPick] = useState(0);
  const [query, setQuery] = useState(EXAMPLES[0].query);
  const [variables, setVariables] = useState('');
  const [showVars, setShowVars] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [sheet, setSheet] = useState<'builder' | 'docs' | null>(null);
  const [schema, setSchema] = useState<Schema | null>(null);
  const [builder, setBuilder] = useState<BuilderState>(emptyBuilder);
  // What the builder last wrote, to tell when the text was changed some other way.
  const [built, setBuilt] = useState<Built | null>(null);

  const open = async (which: 'builder' | 'docs') => {
    setSheet(which);
    if (!schema)
      try {
        setSchema(await loadSchema());
      } catch (e) {
        setSheet(null);
        toast((e as Error).message);
      }
  };

  const onBuild = (next: BuilderState) => {
    if (!schema) return;
    const b = generate(schema, next);
    setBuilder(next);
    setQuery(b.text);
    setVariables((v) => mergeVariables(v, b, Object.keys(built?.vars ?? {})));
    if (Object.keys(b.vars).length) setShowVars(true);
    setBuilt(b);
    setPick(-1);
    setResult(null);
  };
  const fromBuilder = !!built && query === built.text;

  const choose = (i: number) => {
    const ex = EXAMPLES[i];
    setPick(i);
    setQuery(ex.query);
    const v = ex.variables?.() ?? '';
    setVariables(v);
    setShowVars(!!v);
    setResult(null);
  };

  const run = async () => {
    let vars: unknown;
    if (variables.trim()) {
      try {
        vars = JSON.parse(variables);
      } catch {
        return toast('Variables must be valid JSON');
      }
    }
    setBusy(true);
    const t = performance.now();
    try {
      const token = (await supabase?.auth.getSession())?.data.session?.access_token;
      if (!token) throw new Error('Sign in to run queries');
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ query, variables: vars }),
      });
      const text = await res.text();
      let pretty = text;
      let ok = res.ok;
      try {
        const body = JSON.parse(text);
        pretty = JSON.stringify(body, null, 2);
        ok = ok && !body.errors;
      } catch {
        /* not JSON: show it as is */
      }
      setResult({ status: res.status, ms: Math.round(performance.now() - t), text: pretty, ok });
    } catch (e) {
      setResult({ status: 0, ms: Math.round(performance.now() - t), text: (e as Error).message, ok: false });
    } finally {
      setBusy(false);
    }
  };

  const copy = (text: string, what: string) => navigator.clipboard.writeText(text).then(() => toast(`${what} copied`));

  const curl = () => {
    let vars: unknown;
    try {
      vars = variables.trim() ? JSON.parse(variables) : undefined;
    } catch {
      vars = undefined;
    }
    const body = JSON.stringify({ query, variables: vars }).replace(/'/g, `'\\''`);
    copy(`curl ${ENDPOINT} \\\n  -H "api-key: YOUR_KEY" \\\n  -H "content-type: application/json" \\\n  -d '${body}'`, 'curl command');
  };

  return (
    <div className="page no-tabs">
      <Nav
        back
        up="/account/api"
        title="API Explorer"
        right={
          <button className="nav-btn accent" onClick={() => open('docs')}>
            Schema
          </button>
        }
      />
      <p className="muted pad" style={{ fontSize: 13, margin: '10px 0 4px' }}>
        Runs as you, using your sign-in. Other apps need an API key.
      </p>

      <div className="chips">
        {EXAMPLES.map((ex, i) => (
          <button key={ex.name} className={'chip' + (i === pick ? ' on' : '')} onClick={() => choose(i)}>
            {ex.name}
          </button>
        ))}
      </div>
      {EXAMPLES[pick]?.writes && (
        <p className="pad" style={{ fontSize: 13, margin: '0 0 8px', color: 'var(--amber)' }}>
          This one changes your data when you run it.
        </p>
      )}

      <div className="pad stack">
        <div className="explorer-bar">
          <span className="muted">{fromBuilder ? 'Built query' : 'Query'}</span>
          <button className="btn secondary sm" style={{ width: 'auto', padding: '0 12px' }} onClick={() => open('builder')}>
            <Icon name="list" size={17} /> Builder
          </button>
        </div>
        <textarea
          className="code-input"
          value={query}
          onChange={(e) => (setQuery(e.target.value), setPick(-1))}
          rows={Math.min(18, Math.max(6, query.split('\n').length + 1))}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          aria-label="Query"
        />
        {fromBuilder && built!.missing.length > 0 && (
          <p className="bld-note warn" style={{ margin: 0, padding: 0 }}>
            Still needs a value: {built!.missing.join(', ')}. Set it in the Builder.
          </p>
        )}
        <button className="explorer-toggle" onClick={() => setShowVars(!showVars)}>
          <Icon name={showVars ? 'down' : 'right'} size={16} /> Variables
        </button>
        {showVars && (
          <textarea
            className="code-input"
            value={variables}
            onChange={(e) => setVariables(e.target.value)}
            rows={Math.max(3, variables.split('\n').length + 1)}
            placeholder={'{ "name": "value" }'}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            autoComplete="off"
            aria-label="Variables"
          />
        )}
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn primary" disabled={busy || !query.trim()} onClick={run}>
            <Icon name="play" size={18} />
            {busy ? 'Running…' : 'Run'}
          </button>
          <button className="btn secondary" style={{ width: 'auto', padding: '0 14px' }} onClick={curl}>
            <Icon name="copy" size={18} /> curl
          </button>
        </div>
      </div>

      {result && (
        <div className="pad" style={{ marginTop: 16 }}>
          <div className="explorer-status">
            <span className={result.ok ? 'green' : 'red'} style={{ fontWeight: 600 }}>
              {result.status ? `${result.status}${result.ok ? ' OK' : ''}` : 'Failed'}
            </span>
            <span className="muted">{result.ms} ms</span>
            <button className="nav-btn accent" style={{ marginLeft: 'auto' }} onClick={() => copy(result.text, 'Result')}>
              Copy
            </button>
          </div>
          <pre className="code result">{result.text}</pre>
        </div>
      )}

      {schema && (
        <BuilderSheet
          open={sheet === 'builder'}
          onClose={() => setSheet(null)}
          schema={schema}
          state={builder}
          onChange={onBuild}
          handEdited={!!query.trim() && !fromBuilder}
        />
      )}
      <DocsSheet open={sheet === 'docs'} onClose={() => setSheet(null)} schema={schema} />
    </div>
  );
}
