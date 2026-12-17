import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Nav, Seg, Sheet, confirmDanger, toast } from '../components/ui';
import { fmtDuration, fmtRelative } from '../lib/format';
import { connectMetric, connectNorth, disconnectNorth, isArchived, northHabits, refreshAccount, syncNorth, useNorth, useNorthView, type NorthHabit } from '../lib/north';
import { guessUnit, NORTH_METRIC, NORTH_METRICS, unitOf, type NorthMetric } from '../lib/northPlan';
import { useSettings } from '../store/settings';
import { cloudEnabled } from '../lib/sync';

type From = 'now' | 'today' | 'week' | 'month';
const FROM: [From, string][] = [
  ['now', 'Now'],
  ['today', 'Today'],
  ['week', '7 Days'],
  ['month', '30 Days'],
];
function sinceOf(from: From) {
  const d = new Date();
  if (from === 'now') return Date.now();
  d.setHours(0, 0, 0, 0);
  if (from === 'week') d.setDate(d.getDate() - 6);
  if (from === 'month') d.setDate(d.getDate() - 29);
  return d.getTime();
}

const goal = (h: NorthHabit) => {
  const parts = [h.standard ? `${fmtDuration(h.standard)} standard` : '', h.target ? `${fmtDuration(h.target)} target` : ''].filter(Boolean);
  return [parts.join(' · '), isArchived(h) ? h.status : ''].filter(Boolean).join(' · ');
};
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const red = { color: 'var(--red)' };

export function NorthSetup() {
  const v = useNorthView();
  const currentHabit = useNorth((n) => (v.mode === 'account' ? n.account?.status?.habitId : n.habitId) ?? '');
  const [key, setKey] = useState('');
  const [habits, setHabits] = useState<NorthHabit[] | null>(null);
  const [resetTime, setResetTime] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [from, setFrom] = useState<From>('now');
  // A new key typed here, or the one already saved (this device's, or the account's on the server).
  const [newKey, setNewKey] = useState('');
  const [metricSheet, setMetricSheet] = useState<NorthMetric | null>(null);

  useEffect(() => {
    if (v.mode === 'account') refreshAccount().catch((e) => setError(message(e)));
  }, [v.mode]);

  const load = async (k?: string) => {
    setBusy(true);
    setError('');
    try {
      const r = await northHabits(k || (v.mode === 'device' ? useNorth.getState().key : undefined));
      setHabits(r.habits);
      setResetTime(r.resetTime);
      setNewKey(k ?? '');
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };

  const pick = async (h: NorthHabit) => {
    setBusy(true);
    setError('');
    try {
      await connectNorth(h, sinceOf(from), resetTime, newKey || undefined);
      setHabits(null);
      setKey('');
      setNewKey('');
      toast(`Syncing to ${h.title}`);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    const ok = await confirmDanger(
      'Disconnect North?',
      `Time already added to North stays there. New workouts won't be sent${v.mode === 'account' ? ' from any of your devices' : ''}.`,
      'Disconnect',
    );
    if (!ok) return;
    try {
      await disconnectNorth();
      setHabits(null);
    } catch (e) {
      setError(message(e));
    }
  };

  const chooser = habits && (
    <>
      <div className="group-label">Count Workouts From</div>
      <div className="pad">
        <Seg value={from} options={FROM} onChange={setFrom} />
      </div>
      <div className="tip" style={{ marginTop: 10 }}>
        {from === 'now'
          ? 'Workouts you finish from now on.'
          : "Earlier workouts are added too. Skip this if you already logged them in North by hand, or they'll count twice."}
      </div>
      <div className="group-label">Duration Habit</div>
      {habits.length ? (
        <div className="list">
          {habits.map((h) => (
            <button key={h.id} className="list-row" disabled={busy} onClick={() => pick(h)}>
              <div className="grow">
                <div className="t">{h.title}</div>
                {goal(h) && <div className="s">{goal(h)}</div>}
              </div>
              {h.id === currentHabit && v.connected && <span className="val">Current</span>}
            </button>
          ))}
        </div>
      ) : (
        <div className="tip">You don't have any duration habits in North. Make one there (for example “Exercise”, type Duration), then tap Refresh.</div>
      )}
      {error && <div className="tip" style={red}>{error}</div>}
      <div className="pad" style={{ marginTop: 14 }}>
        <button className="btn secondary" disabled={busy} onClick={() => load(newKey || undefined)}>
          Refresh
        </button>
        <button className="btn secondary" style={{ marginTop: 10 }} onClick={() => setHabits(null)}>
          Cancel
        </button>
      </div>
    </>
  );

  return (
    <div className="page no-tabs">
      <Nav back title="North" />
      <div className="tip">
        Adds the length of each workout to a <b>duration habit</b> in North, on the day you did it (using North's day-rollover time). Editing a workout's times updates North; deleting a workout takes its time back off. Time you log in North yourself is kept.
      </div>

      {chooser}

      {!habits && v.connected && (
        <>
          <div className="list">
            <button className="list-row" onClick={() => load()} disabled={busy}>
              <div className="grow">
                <div className="t">Habit</div>
                <div className="s">{busy ? 'Loading habits…' : 'Tap to choose another'}</div>
              </div>
              <span className="val">{v.habitTitle}</span>
            </button>
            <div className="list-row">
              <div className="grow t">Last sent</div>
              <span className="val">{v.syncing ? 'Sending…' : v.lastSync ? fmtRelative(v.lastSync) : 'Nothing yet'}</span>
            </div>
            <div className="list-row">
              <div className="grow t">Counting workouts from</div>
              <span className="val">{new Date(v.since).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</span>
            </div>
          </div>
          <div className="group-label">Water & Macros</div>
          <div className="list">
            {NORTH_METRICS.map((m) => {
              const link = v.metrics[m.key];
              return (
                <button key={m.key} className="list-row" onClick={() => setMetricSheet(m.key)}>
                  <div className="grow">
                    <div className="t">{m.label}</div>
                    {link && <div className="s">In {unitOf(m.key, link.unit)?.label ?? link.unit}</div>}
                  </div>
                  <span className="val">{link ? link.habitTitle : 'Off'}</span>
                </button>
              );
            })}
          </div>
          <div className="tip" style={{ marginTop: 8 }}>
            From the water and supplements you log with each workout, added to a <b>quantity habit</b> on the workout's day. Editing or deleting a workout updates North, and amounts you log in North yourself are kept.
          </div>
          {metricSheet && <MetricSheet metric={metricSheet} onClose={() => setMetricSheet(null)} />}
          {(error || v.lastError) && <div className="tip" style={red}>{error || v.lastError}</div>}
          <div className="pad" style={{ marginTop: 14 }}>
            <button
              className="btn secondary"
              disabled={v.syncing}
              onClick={() =>
                syncNorth().then(() => {
                  const n = useNorth.getState();
                  const err = v.mode === 'account' ? n.account?.status?.lastError : n.lastError;
                  toast(err ? "Couldn't sync everything" : 'Up to date');
                })
              }
            >
              Sync Now
            </button>
            <button className="btn danger" style={{ marginTop: 10 }} onClick={disconnect}>
              Disconnect
            </button>
          </div>
          <div className="tip" style={{ marginTop: 12 }}>
            {v.mode === 'account' ? (
              <>Saved with your account, so it works from all your devices. Workouts are added once they've synced to your account.</>
            ) : (
              <>
                Kept on this device only.{' '}
                {cloudEnabled && (
                  <>
                    <Link to="/account">Sign in</Link> to use it from all your devices.
                  </>
                )}
              </>
            )}
          </div>
        </>
      )}

      {!habits && !v.connected && (
        <>
          {v.mode === 'account' && !v.known ? (
            <div className="tip">{error ? <span style={red}>{error}</span> : 'Checking your account…'}</div>
          ) : (
            <>
              <ol className="steps">
                <li>
                  In North, open <b>Settings → API keys</b> and create a key.
                </li>
                <li>Paste it here and tap Connect, then pick the habit to fill.</li>
              </ol>
              <div className="list">
                <label className="list-row">
                  <div className="grow t">API key</div>
                  <input
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="Paste key"
                    value={key}
                    onChange={(e) => setKey(e.target.value)}
                    style={{ border: 0, background: 'none', textAlign: 'right', outline: 'none', fontSize: 15, color: 'var(--text-2)', width: '60%' }}
                  />
                </label>
              </div>
              {error && <div className="tip" style={red}>{error}</div>}
              <div className="pad" style={{ marginTop: 14 }}>
                <button className="btn primary" disabled={!key.trim() || busy} onClick={() => load(key.trim())}>
                  {busy ? 'Connecting…' : 'Connect'}
                </button>
              </div>
              <div className="tip" style={{ marginTop: 12 }}>
                {v.mode === 'account'
                  ? "The key is saved with your account on Ironwood's server, which adds your workout time to North for all your devices. It's never shown again; disconnecting deletes it."
                  : "The key stays on this device. Ironwood's server passes your requests on to North (North doesn't accept them straight from other websites) and doesn't keep the key."}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

/** Choose the quantity habit (and the unit it counts in) for water, calories, protein, carbs or fat. */
function MetricSheet({ metric, onClose }: { metric: NorthMetric; onClose: () => void }) {
  const info = NORTH_METRIC[metric];
  const v = useNorthView();
  const volume = useSettings((x) => x.volumeUnit);
  const link = v.metrics[metric];
  const [habits, setHabits] = useState<NorthHabit[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [habitId, setHabitId] = useState(link?.habitId ?? '');
  const [unit, setUnit] = useState(link?.unit ?? guessUnit(metric, '', volume));
  const [from, setFrom] = useState<From>('now');

  useEffect(() => {
    northHabits(v.mode === 'device' ? useNorth.getState().key : undefined, 'quantity').then(
      (r) => setHabits(r.habits),
      (e) => setError(message(e)),
    );
  }, [v.mode]);

  const choose = (h: NorthHabit) => {
    setHabitId(h.id);
    if (h.id !== link?.habitId) setUnit(guessUnit(metric, h.unit, volume));
  };
  const habit = habits?.find((h) => h.id === habitId);
  const same = !!link && link.habitId === habitId && link.unit === unit;
  const run = async (fn: () => Promise<void>, done: string) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      toast(done);
      onClose();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open onClose={onClose} title={`${info.label} to North`}>
      <div className="group-label">Quantity Habit</div>
      {!habits && !error && <div className="tip">Loading habits…</div>}
      {habits && !habits.length && (
        <div className="tip">You don't have any quantity habits in North. Make one there (for example “{info.label}”, type Quantity, unit “{info.units[0].label}”), then come back.</div>
      )}
      {!!habits?.length && (
        <div className="list">
          {habits.map((h) => (
            <button key={h.id} className="list-row" onClick={() => choose(h)}>
              <span className={'radio' + (h.id === habitId ? ' on' : '')} />
              <div className="grow">
                <div className="t">{h.title}</div>
                <div className="s">{[h.unit, isArchived(h) ? h.status : ''].filter(Boolean).join(' · ') || 'No unit'}</div>
              </div>
            </button>
          ))}
        </div>
      )}
      {habit && info.units.length > 1 && (
        <>
          <div className="group-label">Count In</div>
          <div className="chips wrap pad">
            {info.units.map((u) => (
              <button key={u.key} className={'chip' + (u.key === unit ? ' on' : '')} onClick={() => setUnit(u.key)}>
                {u.label}
              </button>
            ))}
          </div>
        </>
      )}
      {habit && !same && (
        <>
          <div className="group-label">Count Workouts From</div>
          <div className="pad">
            <Seg value={from} options={FROM} onChange={setFrom} />
          </div>
          {from !== 'now' && <div className="tip" style={{ marginTop: 10 }}>Earlier workouts are added too. Skip this if you already logged them in North, or they'll count twice.</div>}
        </>
      )}
      {error && <div className="tip" style={red}>{error}</div>}
      <div className="pad" style={{ paddingTop: 14 }}>
        <button
          className="btn primary"
          disabled={!habit || busy || same}
          onClick={() => run(() => connectMetric(metric, habit!, unit, sinceOf(from)), `${info.label} goes to ${habit!.title}`)}
        >
          {same ? `Sending to ${habit?.title ?? link?.habitTitle}` : 'Save'}
        </button>
        {link && (
          <button className="btn danger" style={{ marginTop: 10 }} disabled={busy} onClick={() => run(() => connectMetric(metric, null, unit, 0), `${info.label} no longer sent`)}>
            Stop Sending {info.label}
          </button>
        )}
      </div>
    </Sheet>
  );
}
