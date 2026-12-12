import { Nav, NumInput, Toggle, toast } from '../components/ui';
import { fromDisplayWeight, toDisplayWeight, trimNum } from '../lib/format';
import { isIOS, runShortcut } from '../lib/health';
import { useSettings } from '../store/settings';
import { cloudEnabled } from '../lib/sync';

const SAMPLE = {
  kind: 'workout',
  name: 'Push Day',
  start: '2026-12-09 07:02:00',
  end: '2026-12-09 08:04:00',
  durationMinutes: 62,
  calories: 412,
  sets: 18,
  volumeKg: 9850,
  summary: 'Bench Press (Barbell): 100kg × 8, …',
};

export function HealthSetup() {
  const s = useSettings();

  const inputStyle = { border: 0, background: 'none', textAlign: 'right' as const, outline: 'none', fontSize: 15, color: 'var(--text-2)', width: '55%' };

  return (
    <div className="page no-tabs">
      <Nav back title="Apple Health" />

      <div className="tip">
        A web app can't write to Apple Health directly. Instead, Ironwood opens a <b>Shortcut</b> you build once, and hands it the workout details. The Shortcut logs them in Health.
        {!isIOS && <> You're not on an iPhone right now, so the Shortcut won't run here.</>}
        {cloudEnabled && <> When you're signed in, these settings follow your account to all your devices.</>}
      </div>

      <div className="list">
        <div className="list-row">
          <div className="grow t">Sync with Apple Health</div>
          <Toggle on={s.healthEnabled} onChange={(v) => s.set({ healthEnabled: v })} />
        </div>
        {s.healthEnabled && (
          <>
            <div className="list-row">
              <div className="grow">
                <div className="t">Run automatically</div>
                <div className="s">After saving a workout or measurement</div>
              </div>
              <Toggle on={s.healthAutoRun} onChange={(v) => s.set({ healthAutoRun: v })} />
            </div>
            <label className="list-row">
              <div className="grow t">Workout shortcut</div>
              <input style={inputStyle} value={s.healthWorkoutShortcut} onChange={(e) => s.set({ healthWorkoutShortcut: e.target.value })} />
            </label>
            <label className="list-row">
              <div className="grow t">Measurement shortcut</div>
              <input style={inputStyle} value={s.healthMeasureShortcut} onChange={(e) => s.set({ healthMeasureShortcut: e.target.value })} />
            </label>
            <label className="list-row">
              <div className="grow">
                <div className="t">Body weight for calories</div>
                <div className="s">Only used if you haven't logged one in Measures</div>
              </div>
              <div style={{ width: 80 }}>
                <NumInput
                  value={s.bodyweightKg != null ? Number(trimNum(toDisplayWeight(s.bodyweightKg, s.weightUnit), 1)) : undefined}
                  onChange={(v) => s.set({ bodyweightKg: v == null ? null : fromDisplayWeight(v, s.weightUnit) })}
                  placeholder={s.weightUnit}
                />
              </div>
            </label>
          </>
        )}
      </div>

      {s.healthEnabled && (
        <div className="pad" style={{ marginTop: 14 }}>
          <button className="btn secondary" onClick={() => runShortcut(s.healthWorkoutShortcut, { ...SAMPLE, test: true })}>
            Run workout shortcut with test data
          </button>
          <button
            className="btn secondary"
            style={{ marginTop: 10 }}
            onClick={() =>
              navigator.clipboard.writeText(JSON.stringify({ ...SAMPLE, test: true })).then(
                () => toast('Test data copied'),
                () => toast("Couldn't copy"),
              )
            }
          >
            Copy test data
          </button>
          <div className="tip" style={{ marginTop: 12 }}>
            <b>“There was a problem running the shortcut”?</b> One of its steps failed, and iOS only shows which one when you run it inside Shortcuts. Tap <b>Copy test data</b>, open the shortcut, set <b>Get Dictionary from Input</b> to <b>Clipboard</b> instead of Shortcut Input, and tap ▶. The step that fails turns red with the reason. Set it back to <b>Shortcut Input</b> when it works.
          </div>
        </div>
      )}

      <div className="section-head">
        <h2>Build the workout Shortcut</h2>
      </div>
      <ol className="steps">
        <li>
          Open <b>Shortcuts</b>, tap <b>+</b>, and name it exactly <code>{s.healthWorkoutShortcut}</code>.
        </li>
        <li>
          Add <b>Get Dictionary from Input</b> and set its input to <b>Shortcut Input</b>.
        </li>
        <li>
          Add <b>Get Dictionary Value</b> → key <code>start</code>, then <b>Get Dates from Input</b> on the result. Do the same for <code>durationMinutes</code> and <code>calories</code>. You don't need the date step for those two.
        </li>
        <li>
          Add <b>Log Workout</b>. Choose <i>Traditional Strength Training</i>, then set Start Date, Duration (minutes) and Active Energy from the values above. If your iOS version asks for a <b>Distance</b>, set it to <b>0</b>.
        </li>
        <li>
          Open the shortcut's settings (ⓘ) and turn on <b>Receive input from: Text</b>. It's also worth turning off <b>Show When Run</b>.
        </li>
        <li>
          Run it once from here with <b>Run with test data</b>, then allow Shortcuts to write <b>Workouts</b> and <b>Active Energy</b>. If you miss that prompt, go to Health → Sharing → Apps → Shortcuts. Delete the test workout from Health afterwards.
        </li>
      </ol>
      <div className="tip">
        If the workout shows up in Health with a <b>0s</b> duration, the Duration field got text instead of a number. Put the value through a <b>Number</b> action first.
      </div>

      <div className="section-label">What Ironwood sends</div>
      <pre className="mono">{JSON.stringify(SAMPLE, null, 2)}</pre>
      <p className="pad faint" style={{ fontSize: 12 }}>
        Also included: <code>startISO</code>, <code>endISO</code>, <code>durationSeconds</code> and <code>volumeLb</code>. Calories are a rough estimate (5 METs × body weight × hours) and are <code>null</code> if no body weight is known.
      </p>

      <div className="section-head">
        <h2>Measurement Shortcut</h2>
      </div>
      <ol className="steps">
        <li>
          Make a second shortcut named <code>{s.healthMeasureShortcut}</code>, then add <b>Get Dictionary from Input</b>.
        </li>
        <li>
          Read <code>weightKg</code> (or <code>weightLb</code>), <code>bodyFatPercent</code> and <code>waistCm</code>. Each can be empty, so wrap each one in <b>If … has any value</b>.
        </li>
        <li>
          For each value, add <b>Log Health Sample</b>: Weight, Body Fat Percentage and Waist Circumference, with the date from <code>date</code>.
        </li>
      </ol>

      <div className="tip" style={{ marginBottom: 24 }}>
        When the Shortcut finishes, iOS leaves you in the Shortcuts app. Swipe back or use the app switcher to get back to Ironwood. Your workout is already saved.
      </div>
    </div>
  );
}
