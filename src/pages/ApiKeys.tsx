import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { ask, Nav, Sheet, toast } from '../components/ui';
import { fmtRelative } from '../lib/format';
import { supabase } from '../lib/supabase';

interface ApiKey {
  id: string;
  name: string;
  prefix: string;
  created_at: string;
  last_used_at: string | null;
}

const ENDPOINT = `${location.origin}/api/graphql`;
const EXAMPLE = `curl ${ENDPOINT} \\
  -H "api-key: YOUR_KEY" \\
  -H "content-type: application/json" \\
  -d '{"query": "{ workouts(pageSize: 5) { items { title startTime volumeKg } } }"}'`;

export function ApiKeys() {
  const nav = useNavigate();
  const [keys, setKeys] = useState<ApiKey[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase!
      .from('api_keys')
      .select('id, name, prefix, created_at, last_used_at')
      .is('revoked_at', null)
      .order('created_at', { ascending: false });
    if (error) return toast(error.message);
    setKeys(data as ApiKey[]);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const create = async () => {
    setBusy(true);
    const { data, error } = await supabase!.rpc('create_api_key', { key_name: name.trim() || 'API key' });
    setBusy(false);
    if (error) return toast(error.message);
    setCreating(false);
    setName('');
    setFresh(data as string);
    load();
  };

  const revoke = async (k: ApiKey) => {
    const r = await ask(`Revoke “${k.name}”?`, 'Anything using this key will stop working straight away. This can’t be undone.', [
      { label: 'Revoke', kind: 'danger', value: 'y' },
      { label: 'Cancel', kind: 'secondary', value: 'n' },
    ]);
    if (r !== 'y') return;
    const { error } = await supabase!.from('api_keys').update({ revoked_at: new Date().toISOString() }).eq('id', k.id);
    if (error) return toast(error.message);
    toast('Key revoked');
    load();
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast('Copied');
    } catch {
      toast('Copy failed. Select the text and copy it.');
    }
  };

  return (
    <div className="page no-tabs">
      <Nav
        back
        title="API Keys"
        right={
          <button className="nav-btn accent" onClick={() => setCreating(true)} disabled={(keys?.length ?? 0) >= 10}>
            <Icon name="plus" />
          </button>
        }
      />
      <p className="pad muted" style={{ fontSize: 14, margin: '12px 0 0' }}>
        Keys let your own scripts and apps read and write your workouts, routines and measurements. Each key has full access to your
        account, so keep it private.
      </p>

      <div className="group-label">Your keys</div>
      {keys == null ? (
        <p className="pad faint">Loading…</p>
      ) : keys.length === 0 ? (
        <p className="pad faint" style={{ fontSize: 14 }}>
          No keys yet.
        </p>
      ) : (
        <div className="list">
          {keys.map((k) => (
            <div className="list-row" key={k.id}>
              <Icon name="key" className="muted" />
              <div className="grow">
                <div className="t">{k.name}</div>
                <div className="s">
                  <span className="mono">{k.prefix}…</span> · {k.last_used_at ? `Used ${fmtRelative(Date.parse(k.last_used_at))}` : 'Never used'}
                </div>
              </div>
              <button className="btn secondary sm red" style={{ width: 'auto', padding: '0 14px' }} onClick={() => revoke(k)}>
                Revoke
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="pad" style={{ marginTop: 16 }}>
        <button className="btn secondary" onClick={() => setCreating(true)} disabled={(keys?.length ?? 0) >= 10}>
          Create API Key
        </button>
      </div>

      <div className="group-label">Using the API</div>
      <div className="pad" style={{ fontSize: 14 }}>
        <p className="muted" style={{ marginTop: 0 }}>
          It’s a GraphQL API at <span className="mono">/api/graphql</span>. Send the key in an <span className="mono">api-key</span> header.
        </p>
        <pre className="code" onClick={() => copy(EXAMPLE)}>
          {EXAMPLE}
        </pre>
        <button className="btn secondary" onClick={() => nav('/account/api/explorer')}>
          Try It in the API Explorer
        </button>
        <p className="muted" style={{ fontSize: 13, margin: '10px 0 0' }}>
          On a computer, the full{' '}
          <a className="accent" href="/api/graphql" target="_blank" rel="noreferrer">
            GraphiQL explorer
          </a>{' '}
          adds autocomplete and docs.
        </p>
      </div>

      <Sheet open={creating} onClose={() => setCreating(false)} title="New API Key">
        <div className="sheet-sub">Name it after what will use it, so you know what to revoke later.</div>
        <div className="stack" style={{ padding: '0 16px 16px' }}>
          <input
            className="field"
            placeholder="e.g. Home Assistant"
            maxLength={60}
            value={name}
            autoFocus
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && create()}
          />
          <button className="btn primary" disabled={busy} onClick={create}>
            {busy ? 'Creating…' : 'Create Key'}
          </button>
        </div>
      </Sheet>

      <Sheet open={fresh != null} onClose={() => setFresh(null)} title="Your New API Key">
        <div className="sheet-sub">Copy it now. For your security it won’t be shown again.</div>
        <div className="stack" style={{ padding: '0 16px 16px' }}>
          <pre className="code" style={{ userSelect: 'all', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
            {fresh}
          </pre>
          <button className="btn primary" onClick={() => fresh && copy(fresh)}>
            Copy Key
          </button>
          <button className="btn secondary" onClick={() => setFresh(null)}>
            Done
          </button>
        </div>
      </Sheet>
    </div>
  );
}
