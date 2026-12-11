import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { ask, Nav, toast } from '../components/ui';
import { fmtRelative } from '../lib/format';
import { supabase } from '../lib/supabase';
import { pendingChanges, syncNow, useSync, wipeLocal } from '../lib/sync';

export function Account() {
  const session = useSync((s) => s.session);

  if (!supabase)
    return (
      <div className="page no-tabs">
        <Nav back up="/settings" title="Account" />
        <div className="tip">This build has no cloud backend configured, so everything stays on this device.</div>
      </div>
    );

  if (!session) return <SignIn />;
  return <SignedIn />;
}

/** Where to go once signed in (set by a page that sent the person here to sign in, like /connect). */
export const RETURN_KEY = 'ironwood-after-sign-in';

function SignedIn() {
  const { session, status, error, lastSyncedAt } = useSync();
  const nav = useNavigate();
  const [pending, setPending] = useState<number | null>(null);

  useEffect(() => {
    const back = sessionStorage.getItem(RETURN_KEY);
    if (back?.startsWith('/')) {
      sessionStorage.removeItem(RETURN_KEY);
      nav(back, { replace: true });
    }
  }, [nav]);

  useEffect(() => {
    let live = true;
    const tick = () => pendingChanges().then((n) => live && setPending(n));
    tick();
    const t = setInterval(tick, 2000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, []);
  if (!session) return null;

  const signOut = async () => {
    if (pending) await syncNow();
    const left = await pendingChanges();
    const r = await ask(
      'Sign out?',
      left
        ? `${left} change${left === 1 ? " hasn't" : "s haven't"} synced yet and will be lost. Everything else is safe in your account. Your data will be removed from this device.`
        : 'Your data is safe in your account and will be removed from this device.',
      [
        { label: 'Sign Out', kind: 'danger', value: 'y' },
        { label: 'Cancel', kind: 'secondary', value: 'n' },
      ],
    );
    if (r !== 'y') return;
    await supabase!.auth.signOut();
    await wipeLocal();
    toast('Signed out');
  };

  const deleteAccount = async () => {
    const r = await ask(
      'Delete your account?',
      'Your account and everything in it (workouts, routines, exercises, measurements and API keys) will be permanently deleted, from the cloud and from this device. This can’t be undone.',
      [
        { label: 'Delete Account', kind: 'danger', value: 'y' },
        { label: 'Cancel', kind: 'secondary', value: 'n' },
      ],
    );
    if (r !== 'y') return;
    const again = await ask('Are you sure?', 'Consider backing up first: Settings → Back Up Everything.', [
      { label: 'Delete Everything', kind: 'danger', value: 'y' },
      { label: 'Cancel', kind: 'secondary', value: 'n' },
    ]);
    if (again !== 'y') return;
    const token = (await supabase!.auth.getSession()).data.session?.access_token;
    try {
      const res = await fetch('/api/account', { method: 'DELETE', headers: { authorization: `Bearer ${token}` } });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
    } catch (e) {
      return toast(`Couldn't delete the account: ${(e as Error).message}`);
    }
    await supabase!.auth.signOut({ scope: 'local' });
    await wipeLocal();
    toast('Account deleted');
    nav('/settings');
  };

  const statusLine =
    status === 'syncing'
      ? 'Syncing…'
      : status === 'offline'
        ? "Offline. Changes will sync when you're back online."
        : status === 'error'
          ? `Sync failed: ${error}`
          : lastSyncedAt
            ? `Synced ${fmtRelative(lastSyncedAt).replace('Today at ', 'at ')}`
            : 'Not synced yet';

  return (
    <div className="page no-tabs">
      <Nav back up="/settings" title="Account" />
      <div className="group-label">Signed in as</div>
      <div className="list">
        <div className="list-row">
          <Icon name="user" className="muted" />
          <div className="grow t">{session.user.email}</div>
        </div>
      </div>

      <div className="group-label">Sync</div>
      <div className="list">
        <div className="list-row">
          <div className="grow">
            <div className="t" style={{ color: status === 'error' ? 'var(--red)' : undefined }}>
              {statusLine}
            </div>
            <div className="s">{pending ? `${pending} change${pending === 1 ? '' : 's'} waiting to upload` : 'Everything on this device is backed up'}</div>
          </div>
          <button className="btn secondary sm" style={{ width: 'auto', padding: '0 14px' }} disabled={status === 'syncing'} onClick={() => syncNow()}>
            Sync Now
          </button>
        </div>
      </div>

      <div className="group-label">Developers</div>
      <div className="list">
        <button className="list-row" onClick={() => nav('/account/api')}>
          <Icon name="key" className="muted" />
          <div className="grow t">API Keys</div>
          <Icon name="right" className="faint" />
        </button>
      </div>

      <div className="pad" style={{ marginTop: 28 }}>
        <button className="btn danger" onClick={signOut}>
          Sign Out
        </button>
      </div>
      <div className="pad" style={{ marginTop: 12 }}>
        <button className="btn ghost-accent sm" style={{ color: 'var(--red)' }} onClick={deleteAccount}>
          Delete Account
        </button>
      </div>
    </div>
  );
}

function SignIn() {
  const [busy, setBusy] = useState(false);
  // Errors from Google or Supabase come back on the redirect URL.
  const [err, setErr] = useState<string | null>(() => {
    const q = new URLSearchParams(location.search + '&' + location.hash.slice(1));
    return q.get('error_description') || q.get('error');
  });

  const google = async () => {
    setBusy(true);
    setErr(null);
    const { error } = await supabase!.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${location.origin}/account` },
    });
    // On success the page navigates away to Google.
    if (error) {
      setBusy(false);
      setErr(error.message);
    }
  };

  return (
    <div className="page no-tabs">
      <Nav back up="/settings" title="Account" />
      <div style={{ padding: '24px 16px 8px', textAlign: 'center' }}>
        <img src="/icon-192.png" alt="" width={72} height={72} style={{ borderRadius: 16 }} />
        <h2 style={{ margin: '14px 0 6px', fontSize: 22 }}>Sign in to Ironwood</h2>
        <p className="muted" style={{ margin: 0, fontSize: 15 }}>
          Back up your workouts and use them on any device. Anything you've already logged here comes with you.
        </p>
      </div>

      <div className="pad stack" style={{ marginTop: 18 }}>
        <button className="btn google" disabled={busy} onClick={google}>
          <GoogleLogo />
          {busy ? 'Opening Google…' : 'Continue with Google'}
        </button>
      </div>
      {err && (
        <p className="pad red center" style={{ fontSize: 14 }}>
          {err}
        </p>
      )}
    </div>
  );
}

function GoogleLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59A14.5 14.5 0 0 1 9.5 24c0-1.59.28-3.14.76-4.59l-7.98-6.19A23.94 23.94 0 0 0 0 24c0 3.77.9 7.35 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}
