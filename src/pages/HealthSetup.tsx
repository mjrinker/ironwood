import { Icon } from '../components/Icon';
import { Nav, NumInput, Toggle, toast } from '../components/ui';
import { fromDisplayWeight, toDisplayWeight, trimNum } from '../lib/format';
import { isIOS, runShortcut } from '../lib/health';
import { useSettings } from '../store/settings';
import { NUTRIENTS } from '../lib/intake';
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
  // Supplements and water, one entry per timing
  intakeTimes: [
    { timing: 'before', date: '2026-12-09 06:47:00', caffeineMg: 200, energyKcal: 10, waterMl: 0, proteinG: 0, '…': '…', supplements: 'Before: Pre-Workout' },
    { timing: 'during', date: '2026-12-09 07:33:00', waterMl: 750, waterFlOz: 25.4, sodiumMg: 1000, caffeineMg: 0, '…': '…', supplements: 'During: Electrolytes' },
    { timing: 'after', date: '2026-12-09 08:04:00', proteinG: 25, energyKcal: 120, carbsG: 3, waterMl: 0, '…': '…', supplements: 'After: Whey Protein' },
  ],
};

/** Ready-made Shortcuts: name, iCloud link, and the setting that holds the name. */
const SHORTCUTS: [string, string, 'healthWorkoutShortcut' | 'healthMeasureShortcut'][] = [
  ['Ironwood Workout', 'https://www.icloud.com/shortcuts/c99785b5c05c4b08af82f73228d49b94', 'healthWorkoutShortcut'],
  ['Ironwood Measurement', 'https://www.icloud.com/shortcuts/866f2e531592494687ea8ee8d7498925', 'healthMeasureShortcut'],
];

const MEASURE_ROWS: [string, string, string][] = [
  ['weightKg', 'Weight', 'kg (or weightLb in lb)'],
  ['bodyFatPercent', 'Body Fat Percentage', '%'],
  ['leanBodyMassKg', 'Lean Body Mass', 'kg (or leanBodyMassLb in lb)'],
  ['waistCm', 'Waist Circumference', 'cm (or waistIn in in)'],
];

const INTAKE_TIMES: [string, string][] = [
  ['before', '15 minutes before the workout started'],
  ['during', 'The middle of the workout (water goes here)'],
  ['after', 'When the workout ended'],
];

const INTAKE_ROWS: [string, string, string][] = [
  ['waterMl', 'Water', 'mL (or waterFlOz in fl oz)'],
  ...NUTRIENTS.filter((n) => n.health).map((n): [string, string, string] => [n.payload, n.health!, n.unit === 'kcal' ? 'kcal (Cal)' : n.unit]),
];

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
        <h2>Get the Shortcuts</h2>
      </div>
      <p className="pad" style={{ fontSize: 14, marginTop: 0 }}>
        The quickest way: add the ready-made Shortcuts instead of building your own. On your iPhone, open each link and tap <b>Add Shortcut</b>.
      </p>
      <div className="pad">
        {SHORTCUTS.map(([name, url]) => (
          <a key={name} className="btn secondary" style={{ marginBottom: 10 }} href={url} target="_blank" rel="noreferrer">
            <Icon name="download" size={20} /> Get “{name}”
          </a>
        ))}
      </div>
      {SHORTCUTS.some(([name, , key]) => s[key] !== name) && (
        <div className="tip">
          Your shortcut names above are different from the ready-made ones. Change them back to <code>{SHORTCUTS[0][0]}</code> and <code>{SHORTCUTS[1][0]}</code>, or rename the Shortcuts after adding them to match.
        </div>
      )}
      <div className="tip">
        After adding them, turn on <b>Sync with Apple Health</b> above, tap <b>Run workout shortcut with test data</b> once, and allow Shortcuts to write to Health. Delete the test workout from Health afterwards.
      </div>

      <div className="section-head">
        <h2>Or build the workout Shortcut</h2>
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
        <h2>Supplements & Water</h2>
      </div>
      <p className="pad" style={{ fontSize: 14, marginTop: 0 }}>
        The workout data also has the water and supplements you logged, in <code>intakeTimes</code>: one entry for each of before, during and after that has something. Each has its own time, so Health shows them when you took them:
      </p>
      <div className="list" style={{ margin: '0 16px 12px' }}>
        {INTAKE_TIMES.map(([t, when]) => (
          <div key={t} className="list-row key-row">
            <div className="grow">
              <div className="t">
                <code>{t}</code>
              </div>
              <div className="s">{when}</div>
            </div>
          </div>
        ))}
      </div>
      <p className="pad" style={{ fontSize: 14, marginTop: 0 }}>
        Every total is in every entry, as <code>0</code> when there's none, so each one needs an <b>If</b>. Add only the ones you care about.
      </p>
      <ol className="steps">
        <li>
          In <code>{s.healthWorkoutShortcut}</code>, after <b>Log Workout</b>, add <b>Get Dictionary Value</b> → key <code>intakeTimes</code> (from the dictionary in step 2 above), then <b>Repeat with Each</b> on it. Everything below goes inside the repeat.
        </li>
        <li>
          Add <b>Get Dictionary Value</b> → key <code>date</code> from <i>Repeat Item</i>, then <b>Get Dates from Input</b> on it.
        </li>
        <li>
          Add <b>Get Dictionary Value</b> → key <code>waterMl</code> from <i>Repeat Item</i>, then <b>If</b> <i>Dictionary Value</i> <b>is greater than</b> <code>0</code>.
        </li>
        <li>
          Inside the If, add <b>Log Health Sample</b>: Type <b>Water</b>, Value <i>Dictionary Value</i>, Unit <b>mL</b>, Date <i>Dates</i>. Close with <b>End If</b>.
        </li>
        <li>Repeat steps 3–4 for each of these, still inside the repeat, then close with <b>End Repeat</b>:</li>
      </ol>
      <div className="list" style={{ margin: '0 16px' }}>
        {INTAKE_ROWS.map(([key, type, unit]) => (
          <div key={key} className="list-row key-row">
            <div className="grow">
              <div className="t">
                <code>{key}</code>
              </div>
              <div className="s">{type} · {unit}</div>
            </div>
          </div>
        ))}
      </div>
      <div className="tip" style={{ marginTop: 12 }}>
        Set this up before? The old way logged everything at the end with <code>intakeDate</code>. Those totals are still sent, so an older Shortcut keeps working, but swap its steps for these rather than keeping both, or everything is logged twice.
      </div>
      <div className="tip" style={{ marginTop: 12 }}>
        Creatine and amino acids have no place in Health; they're in <code>creatineG</code> and <code>aminosG</code>, and every supplement's name is in <code>supplements</code> (handy for a note). <b>Send to Apple Health again</b> on a workout logs these again, like the workout itself.
      </div>

      <div className="section-head">
        <h2>Measurement Shortcut</h2>
      </div>
      <ol className="steps">
        <li>
          Make a second shortcut named <code>{s.healthMeasureShortcut}</code>, then add <b>Get Dictionary from Input</b>.
        </li>
        <li>
          For each of these, add <b>Get Dictionary Value</b> for the key, then <b>If</b> <i>Dictionary Value</i> <b>has any value</b> (anything you didn't measure is empty), and inside it <b>Log Health Sample</b> with that type and the date from <code>date</code>:
        </li>
      </ol>
      <div className="list" style={{ margin: '0 16px' }}>
        {MEASURE_ROWS.map(([key, type, unit]) => (
          <div key={key} className="list-row key-row">
            <div className="grow">
              <div className="t">
                <code>{key}</code>
              </div>
              <div className="s">{type} · {unit}</div>
            </div>
          </div>
        ))}
      </div>
      <div className="tip" style={{ marginTop: 12 }}>
        Lean body mass is what you logged, or if you didn't, it's worked out from weight and body fat measured together (then <code>leanBodyMassEstimated</code> is <code>true</code>). Health has no place for the other measurements, but they're all sent too, in cm and inches: <code>neckCm</code>, <code>neckIn</code>, <code>shouldersCm</code>, <code>chestCm</code>, <code>leftBicepCm</code>, <code>rightBicepCm</code>, <code>leftForearmCm</code>, <code>rightForearmCm</code>, <code>abdomenCm</code>, <code>hipsCm</code>, <code>leftThighCm</code>, <code>rightThighCm</code>, <code>leftCalfCm</code> and <code>rightCalfCm</code> (each with an <code>In</code> twin), handy for a note or another app.
      </div>

      <div className="tip" style={{ marginBottom: 24 }}>
        When the Shortcut finishes, iOS leaves you in the Shortcuts app. Swipe back or use the app switcher to get back to Ironwood. Your workout is already saved.
      </div>
    </div>
  );
}
