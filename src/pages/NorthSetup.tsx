import { useState } from 'react';
import { Nav, Seg, confirmDanger, toast } from '../components/ui';
import { fmtDuration, fmtRelative } from '../lib/format';
import { isArchived, northHabits, syncNorth, useNorth, type NorthHabit } from '../lib/north';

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

export function NorthSetup() {
  const n = useNorth();
  const [key, setKey] = useState('');
  const [habits, setHabits] = useState<NorthHabit[] | null>(null);
  const [resetTime, setResetTime] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [from, setFrom] = useState<From>('now');
  const connected = !!(n.key && n.habitId);

  const load = async (k: string) => {
    setBusy(true);
    setError('');
    try {
      const r = await northHabits(k);
      setHabits(r.habits);
      setResetTime(r.resetTime);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const pick = (h: NorthHabit) => {
    const k = n.key || key.trim();
    // A new habit starts fresh: what was sent to the old one stays there.
    n.set({ key: k, habitId: h.id, habitTitle: h.title, resetTime, since: sinceOf(from), sent: {}, lastError: '', lastSync: 0 });
    setHabits(null);
    setKey('');
    toast(`Syncing to ${h.title}`);
  };

  const disconnect = async () => {
    const ok = await confirmDanger('Disconnect North?', 'Time already added to North stays there. New workouts won\'t be sent.', 'Disconnect');
    if (ok) {
      n.set({ key: '', habitId: '', habitTitle: '', sent: {}, since: 0, lastError: '', lastSync: 0 });
      setHabits(null);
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
          : 'Earlier workouts are added too. Skip this if you already logged them in North by hand, or they\'ll count twice.'}
      </div>
      <div className="group-label">Duration Habit</div>
      {habits.length ? (
        <div className="list">
          {habits.map((h) => (
            <button key={h.id} className="list-row" onClick={() => pick(h)}>
              <div className="grow">
                <div className="t">{h.title}</div>
                {goal(h) && <div className="s">{goal(h)}</div>}
              </div>
              {h.id === n.habitId && <span className="val">Current</span>}
            </button>
          ))}
        </div>
      ) : (
        <div className="tip">You don't have any duration habits in North. Make one there (for example “Exercise”, type Duration), then tap Refresh.</div>
      )}
      <div className="pad" style={{ marginTop: 14 }}>
        <button className="btn secondary" disabled={busy} onClick={() => load(n.key || key.trim())}>
          Refresh
        </button>
        {connected && (
          <button className="btn secondary" style={{ marginTop: 10 }} onClick={() => setHabits(null)}>
            Cancel
          </button>
        )}
      </div>
    </>
  );

  return (
    <div className="page no-tabs">
      <Nav back title="North" />
      <div className="tip">
        Adds the length of each workout to a <b>duration habit</b> in North, on the day you did it (using North's day-rollover time). Editing a workout's times updates North; deleting a workout takes its time back off. Time you log in North yourself is kept.
      </div>

      {connected && !habits && (
        <>
          <div className="list">
            <button className="list-row" onClick={() => load(n.key)} disabled={busy}>
              <div className="grow">
                <div className="t">Habit</div>
                <div className="s">Tap to choose another</div>
              </div>
              <span className="val">{n.habitTitle}</span>
            </button>
            <div className="list-row">
              <div className="grow t">Last sent</div>
              <span className="val">{n.syncing ? 'Sending…' : n.lastSync ? fmtRelative(n.lastSync) : 'Nothing yet'}</span>
            </div>
            <div className="list-row">
              <div className="grow t">Counting workouts from</div>
              <span className="val">{new Date(n.since).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</span>
            </div>
          </div>
          {(n.lastError || error) && <div className="tip" style={{ color: 'var(--red)' }}>{error || n.lastError}</div>}
          <div className="pad" style={{ marginTop: 14 }}>
            <button
              className="btn secondary"
              disabled={n.syncing}
              onClick={() =>
                syncNorth().then(() => {
                  const s = useNorth.getState();
                  toast(s.lastError ? "Couldn't sync everything" : 'Up to date');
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
            This connection is kept on this device. Set it up on one device only: it sends workouts from all your devices once they've synced here, and a second device would add them again.
          </div>
        </>
      )}

      {!connected && !habits && (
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
          {error && <div className="tip" style={{ color: 'var(--red)' }}>{error}</div>}
          <div className="pad" style={{ marginTop: 14 }}>
            <button className="btn primary" disabled={!key.trim() || busy} onClick={() => load(key.trim())}>
              {busy ? 'Connecting…' : 'Connect'}
            </button>
          </div>
          <div className="tip" style={{ marginTop: 12 }}>
            The key stays on this device. Ironwood's server passes your requests on to North (North doesn't accept them straight from other websites) and doesn't keep the key.
          </div>
        </>
      )}

      {chooser}
      {error && habits && <div className="tip" style={{ color: 'var(--red)' }}>{error}</div>}
    </div>
  );
}
