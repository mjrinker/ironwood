import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Nav } from '../components/ui';
import { supabase } from '../lib/supabase';
import { useSync } from '../lib/sync';
import { RETURN_KEY } from './Account';

/**
 * OAuth consent for the MCP connector (the authorization endpoint). An AI app such as Claude
 * sends the person here; if they allow it, we hand the app a one-time code on its registered
 * redirect address, which it swaps for a token at /api/oauth/token.
 */
export function Connect() {
  const nav = useNavigate();
  const { session, ready } = useSync();
  const q = useMemo(() => new URLSearchParams(location.search), []);
  const clientId = q.get('client_id') ?? '';
  const redirect = q.get('redirect_uri') ?? '';
  const state = q.get('state');
  const challenge = q.get('code_challenge') ?? '';
  const [client, setClient] = useState<{ name: string; redirect_ok: boolean } | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const bad =
    !supabase
      ? "This copy of Ironwood has no cloud account, so it can't connect to other apps."
      : q.get('response_type') !== 'code' || !clientId || !redirect
        ? 'This sign-in link is incomplete. Start connecting again from the other app.'
        : q.get('code_challenge_method') !== 'S256' || !challenge
          ? "This app didn't send a secure (PKCE) request, so Ironwood can't connect to it."
          : null;

  useEffect(() => {
    if (bad || !session) return;
    void supabase!
      .rpc('oauth_client_info', { p_client_id: clientId, p_redirect_uri: redirect })
      .then(({ data, error }) => setClient(error ? null : ((data as { name: string; redirect_ok: boolean } | null) ?? null)));
  }, [bad, session, clientId, redirect]);

  const back = (params: Record<string, string>) => {
    const u = new URL(redirect);
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    if (state != null) u.searchParams.set('state', state);
    location.replace(u.toString());
  };

  const allow = async () => {
    setBusy(true);
    setErr(null);
    const { data, error } = await supabase!.rpc('oauth_authorize', { p_client_id: clientId, p_redirect_uri: redirect, p_code_challenge: challenge });
    if (error) {
      setBusy(false);
      return setErr(error.message);
    }
    back({ code: data as string, iss: location.origin });
  };

  const host = (() => {
    try {
      const u = new URL(redirect);
      return u.protocol.startsWith('http') ? u.host : u.protocol.replace(':', '') + ' app';
    } catch {
      return '';
    }
  })();

  let body;
  if (bad) body = <div className="tip">{bad}</div>;
  else if (!ready) body = <p className="pad muted">Loading…</p>;
  else if (!session)
    body = (
      <>
        <div className="tip">Sign in to Ironwood first, then you'll come back here to allow the connection.</div>
        <div className="pad">
          <button
            className="btn primary"
            onClick={() => {
              sessionStorage.setItem(RETURN_KEY, location.pathname + location.search);
              nav('/account');
            }}
          >
            Sign In
          </button>
        </div>
      </>
    );
  else if (client === undefined) body = <p className="pad muted">Loading…</p>;
  else if (!client || !client.redirect_ok)
    body = <div className="tip">Ironwood doesn't recognise this app or the address it wants to return to. Remove the connector in the other app and add it again.</div>;
  else
    body = (
      <>
        <div className="connect-head">
          <Icon name="link" size={34} />
          <h2>Connect {client.name}?</h2>
          <p className="muted">
            {client.name} wants to use your Ironwood account{session.user.email ? ` (${session.user.email})` : ''}.
          </p>
        </div>
        <div className="list">
          <div className="list-row">
            <Icon name="eye" className="muted" />
            <div className="grow">
              <div className="t">Read your training</div>
              <div className="s">Exercises, routines and logged workouts.</div>
            </div>
          </div>
          <div className="list-row">
            <Icon name="plus" className="muted" />
            <div className="grow">
              <div className="t">Add routines</div>
              <div className="s">New routines and custom exercises, in a new folder. It can't change or delete anything you have.</div>
            </div>
          </div>
        </div>
        <p className="faint pad" style={{ fontSize: 13, marginTop: 12 }}>
          Returns to {host}. Disconnect any time from Settings → API Keys.
        </p>
        <div className="pad stack" style={{ marginTop: 8 }}>
          <button className="btn primary" disabled={busy} onClick={allow}>
            {busy ? 'Connecting…' : 'Allow'}
          </button>
          <button className="btn secondary" disabled={busy} onClick={() => back({ error: 'access_denied' })}>
            Cancel
          </button>
        </div>
        {err && <p className="pad red center">{err}</p>}
      </>
    );

  return (
    <div className="page no-tabs">
      <Nav title="Connect" />
      {body}
    </div>
  );
}
