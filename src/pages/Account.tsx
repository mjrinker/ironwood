import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { ask, Nav, toast } from '../components/ui';
import { fmtRelative } from '../lib/format';
import { supabase } from '../lib/supabase';
import { pendingChanges, syncNow, useSync, wipeLocal } from '../lib/sync';

export function Account() {
  const { session, status, error, lastSyncedAt } = useSync();
  const nav = useNavigate();
  const [pending, setPending] = useState<number | null>(null);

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

  if (!supabase)
    return (
      <div className="page no-tabs">
        <Nav back title="Account" />
        <div className="tip">This build has no cloud backend configured, so everything stays on this device.</div>
      </div>
    );

  if (!session) return <SignIn />;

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
      <Nav back title="Account" />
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
        <button className="btn ghost-blue sm" style={{ color: 'var(--red)' }} onClick={deleteAccount}>
          Delete Account
        </button>
      </div>
    </div>
  );
}

function SignIn() {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const send = async () => {
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setErr('Enter a valid email address');
    setBusy(true);
    setErr(null);
    const { error } = await supabase!.auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: true } });
    setBusy(false);
    if (error) return setErr(error.message);
    setStep('code');
  };

  const verify = async () => {
    setBusy(true);
    setErr(null);
    const { error } = await supabase!.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email' });
    setBusy(false);
    if (error) return setErr(error.message);
    toast('Signed in');
  };

  return (
    <div className="page no-tabs">
      <Nav back title="Account" />
      <div style={{ padding: '24px 16px 8px', textAlign: 'center' }}>
        <img src="/icon-192.png" alt="" width={72} height={72} style={{ borderRadius: 16 }} />
        <h2 style={{ margin: '14px 0 6px', fontSize: 22 }}>Sign in to Ironwood</h2>
        <p className="muted" style={{ margin: 0, fontSize: 15 }}>
          Back up your workouts and use them on any device. Anything you've already logged here comes with you.
        </p>
      </div>

      {step === 'email' ? (
        <div className="pad stack" style={{ marginTop: 18 }}>
          <input
            className="field"
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && send()}
          />
          <button className="btn primary" disabled={busy} onClick={send}>
            {busy ? 'Sending…' : 'Email me a code'}
          </button>
        </div>
      ) : (
        <div className="pad stack" style={{ marginTop: 18 }}>
          <p className="muted center" style={{ margin: '0 0 4px', fontSize: 14 }}>
            We sent a code to <b style={{ color: 'var(--text)' }}>{email}</b>.
          </p>
          <input
            className="field center"
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="Code"
            maxLength={10}
            style={{ fontSize: 22, letterSpacing: 4, fontWeight: 600 }}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            onKeyDown={(e) => e.key === 'Enter' && verify()}
          />
          <button className="btn primary" disabled={busy || code.length < 6} onClick={verify}>
            {busy ? 'Checking…' : 'Sign In'}
          </button>
          <button className="btn ghost-blue sm" onClick={() => (setStep('email'), setCode(''), setErr(null))}>
            Use a different email
          </button>
        </div>
      )}
      {err && (
        <p className="pad red center" style={{ fontSize: 14 }}>
          {err}
        </p>
      )}
    </div>
  );
}
