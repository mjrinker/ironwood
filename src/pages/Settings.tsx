import { useLiveQuery } from 'dexie-react-hooks';
import { useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { actionSheet, ask, Nav, Sheet, Toggle, toast } from '../components/ui';
import { useGym } from '../lib/gyms';
import { RestPicker } from '../components/ExerciseEditor';
import { db } from '../db';
import { download, exportBackup, importBackup, importWorkoutsCSV, workoutsToCSV } from '../lib/csv';
import { importHevyJSON } from '../lib/hevy';
import { fmtRest } from '../lib/format';
import { useExerciseMap } from '../lib/hooks';
import { useSettings, type Theme } from '../store/settings';
import { useNorthView } from '../lib/north';
import { AccentSheet, BackgroundSheet } from '../components/AppearancePickers';
import { useClassicAllowed } from '../lib/look';
import { accentName, backgroundFor } from '../lib/appearance';
import { cloudEnabled, saveDisplayName, useSync } from '../lib/sync';
import { useState } from 'react';

export function Settings() {
  const nav = useNavigate();
  const s = useSettings();
  const exMap = useExerciseMap();
  const jsonRef = useRef<HTMLInputElement>(null);
  const hevyRef = useRef<HTMLInputElement>(null);
  const [restSheet, setRestSheet] = useState(false);
  const gym = useGym();
  const [warmSheet, setWarmSheet] = useState(false);
  const [sheet, setSheet] = useState<'accent' | 'accent2' | 'bg' | null>(null);
  const session = useSync((x) => x.session);

  const north = useNorthView();
  const savedCount = useLiveQuery(() => db.supplements.count(), []) ?? 0;
  const choose = <T extends string>(title: string, opts: [T, string][], key: 'weightUnit' | 'bodyWeightUnit' | 'distanceUnit' | 'lengthUnit' | 'volumeUnit' | 'theme') =>
    actionSheet(
      opts.map(([v, l]) => ({ label: l + (s[key] === v ? '  ✓' : ''), onClick: () => s.set({ [key]: v } as never) })),
      title,
    );

  const classicAllowed = useClassicAllowed();
  const row = (label: string, value: string, onClick: () => void, icon?: Parameters<typeof Icon>[0]['name']) => (
    <button className="list-row" onClick={onClick}>
      {icon && <Icon name={icon} className="muted" />}
      <div className="grow t" style={{ fontSize: 16 }}>
        {label}
      </div>
      <span className="val">{value}</span>
      <Icon name="right" size={18} className="chev" />
    </button>
  );
  const toggleRow = (label: string, on: boolean, set: (v: boolean) => void, sub?: string) => (
    <div className="list-row">
      <div className="grow">
        <div className="t" style={{ fontSize: 16 }}>
          {label}
        </div>
        {sub && <div className="s">{sub}</div>}
      </div>
      <Toggle on={on} onChange={set} />
    </div>
  );

  return (
    <div className="page no-tabs">
      <Nav back title="Settings" />

      {cloudEnabled && (
        <>
          <div className="group-label">Account</div>
          <div className="list">{row(session ? session.user.email ?? 'Account' : 'Sign In', session ? '' : 'Back up & sync', () => nav('/account'), 'user')}</div>
        </>
      )}

      <div className="group-label">Profile</div>
      <div className="list">
        <label className="list-row">
          <div className="grow t" style={{ fontSize: 16 }}>
            Name
          </div>
          <input value={s.name} onChange={(e) => s.set({ name: e.target.value })} onBlur={(e) => saveDisplayName(e.target.value)} placeholder="Your name" style={{ border: 0, background: 'none', textAlign: 'right', outline: 'none', fontSize: 16, color: 'var(--text-2)' }} />
        </label>
      </div>

      <div className="group-label">Units</div>
      <div className="list">
        {row('Weight', s.weightUnit, () => choose('Weight (lifting)', [['kg', 'Kilograms (kg)'], ['lbs', 'Pounds (lbs)']], 'weightUnit'))}
        {row('Body Weight', s.bodyWeightUnit, () => choose('Body Weight', [['kg', 'Kilograms (kg)'], ['lbs', 'Pounds (lbs)'], ['st', 'Stone & pounds (st)']], 'bodyWeightUnit'))}
        {row('Distance', s.distanceUnit, () => choose('Distance', [['km', 'Kilometers (km)'], ['mi', 'Miles (mi)']], 'distanceUnit'))}
        {row('Body Measurements', s.lengthUnit, () => choose('Body Measurements', [['cm', 'Centimeters (cm)'], ['in', 'Inches (in)']], 'lengthUnit'))}
        {row('Water', s.volumeUnit === 'floz' ? 'fl oz' : 'mL', () => choose('Water', [['ml', 'Milliliters (mL)'], ['floz', 'Fluid ounces (fl oz)']], 'volumeUnit'))}
      </div>

      <div className="group-label">Workouts</div>
      <div className="list">
        {row('Default Rest Timer', fmtRest(s.defaultRest), () => setRestSheet(true))}
        {row('Warm-up Rest', s.warmupRest ? fmtRest(s.warmupRest) : 'Off', () => setWarmSheet(true))}
        {row('Gym & Equipment', gym ? gym.name : 'Set up', () => nav('/settings/gyms'))}
        {toggleRow('Timer Sound', s.timerSound, (v) => s.set({ timerSound: v }), 'Beep when rest is over. iOS mutes it with the silent switch.')}
        {toggleRow('Supplements & Water', s.askIntake, (v) => s.set({ askIntake: v }), 'Log what you took before, during and after when saving a workout')}
        {row('My Supplements', savedCount ? String(savedCount) : '', () => nav('/settings/supplements'))}
        {toggleRow('Ask How Hard Each Set Was', s.askEffort, (v) => s.set({ askEffort: v }), 'Rate sets 1–10; the next set\'s weight adjusts to match')}
        {toggleRow('Show Only the Next Set', s.nextSetOnly, (v) => s.set({ nextSetOnly: v }), 'In a workout, only the set you\'re on shows; other exercises fold to their headers. A logged set stays until you rate it or its rest ends.')}
        {toggleRow('Keep Screen Awake', s.keepAwake, (v) => s.set({ keepAwake: v }), 'While a workout is open')}
        {toggleRow('Week Starts on Monday', s.weekStartsMonday, (v) => s.set({ weekStartsMonday: v }))}
      </div>

      <div className="group-label">Appearance</div>
      <div className="list">
        {classicAllowed && toggleRow('New Look', s.ui === 'new', (v) => s.set({ ui: v ? 'new' : 'classic', newLookOffered: true }), 'Off goes back to the classic look')}
        {row('Theme', { system: 'System', light: 'Light', dark: 'Dark' }[s.theme], () =>
          choose<Theme>('Theme', [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']], 'theme'),
        )}
        {row('Accent Color', accentName(s.accent), () => setSheet('accent'))}
        {row('Secondary Accent', s.accent2 === '' ? 'Same' : accentName(s.accent2), () => setSheet('accent2'))}
        {row(
          'Background',
          `${backgroundFor(false, s.bgLight).name} · ${backgroundFor(true, s.bgDark).name}`,
          () => setSheet('bg'),
        )}
      </div>

      <div className="group-label">Integrations</div>
      <div className="list">
        {row('Apple Health', s.healthEnabled ? 'On' : 'Off', () => nav('/settings/health'), 'heart')}
        {row('North', north.connected ? north.habitTitle : 'Off', () => nav('/settings/north'), 'compass')}
      </div>

      <div className="group-label">Data</div>
      <div className="list">
        {row('Import from Hevy', '', () => hevyRef.current?.click(), 'download')}
        {row('Export Workouts (CSV)', '', async () => download(`ironwood-workouts-${new Date().toISOString().slice(0, 10)}.csv`, workoutsToCSV(await db.workouts.toArray(), exMap), 'text/csv'), 'share')}
        {row('Back Up Everything (JSON)', '', async () => download(`ironwood-backup-${new Date().toISOString().slice(0, 10)}.json`, await exportBackup(), 'application/json'), 'share')}
        {row('Restore Backup', '', () => jsonRef.current?.click(), 'download')}
      </div>
      <p className="pad faint" style={{ fontSize: 12, marginTop: 8 }}>
        {session ? 'Stored on this device and synced to your account.' : 'Everything is stored on this device only.'} Import from Hevy takes Hevy's workout CSV export or its API JSON files (workouts, routines, folders, exercises,
        measurements). Select as many files as you like at once.
      </p>

      <div className="group-label">Danger Zone</div>
      <div className="list">
        <button
          className="list-row red"
          onClick={async () => {
            const r = await ask(
              'Delete all data?',
              session
                ? 'Workouts, routines, custom exercises and measurements will be erased from this device and from your Ironwood account.'
                : 'Workouts, routines, custom exercises and measurements will be erased from this device.',
              [
              { label: 'Delete Everything', kind: 'danger', value: 'y' },
              { label: 'Cancel', kind: 'secondary', value: 'n' },
            ]);
            if (r !== 'y') return;
            // Row-by-row deletes (not clear()) so the deletions sync to the account too.
            for (const t of [db.workouts, db.routines, db.folders, db.measurements]) await t.bulkDelete(await t.toCollection().primaryKeys());
            await db.exercises.bulkDelete(await db.exercises.filter((e) => !!e.custom).primaryKeys());
            toast('All data deleted');
          }}
        >
          <Icon name="trash" />
          <span className="t" style={{ fontSize: 16 }}>
            Delete All Data
          </span>
        </button>
      </div>
      <p className="center faint" style={{ fontSize: 12, marginTop: 24 }}>
        Ironwood {__APP_VERSION__}
      </p>
      <p className="center faint" style={{ fontSize: 12, margin: '6px 24px 0' }}>
        Exercise drawings from{' '}
        <a href="https://github.com/everkinetic/data" target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>
          Everkinetic
        </a>
        , licensed{' '}
        <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>
          CC BY-SA 4.0
        </a>
        .
      </p>

      <input
        ref={hevyRef}
        type="file"
        accept=".json,.csv,application/json,text/csv"
        multiple
        hidden
        onChange={async (e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (!files.length) return;
          try {
            const texts = await Promise.all(files.map((f) => f.text()));
            const isCsv = (f: File, t: string) => /\.csv$/i.test(f.name) || f.type === 'text/csv' || !/^\s*[[{]/.test(t);
            const csv = texts.filter((t, i) => isCsv(files[i], t));
            const json = texts.filter((t, i) => !isCsv(files[i], t));
            let csvWorkouts = 0;
            let csvSkipped = 0;
            let csvNew = 0;
            for (const t of csv) {
              const c = await importWorkoutsCSV(t);
              csvWorkouts += c.workouts;
              csvSkipped += c.skipped;
              csvNew += c.newExercises;
            }
            const r = json.length
              ? await importHevyJSON(json)
              : { workouts: 0, routines: 0, folders: 0, measurements: 0, newExercises: 0, skipped: 0, unrecognised: 0 };
            r.workouts += csvWorkouts;
            r.skipped += csvSkipped;
            r.newExercises += csvNew;
            const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
            const parts = [r.workouts && plural(r.workouts, 'workout'), r.routines && plural(r.routines, 'routine'), r.folders && plural(r.folders, 'folder'), r.measurements && plural(r.measurements, 'measurement')].filter(Boolean);
            await ask(
              'Import finished',
              `${parts.length ? parts.join(', ') : 'Nothing new'} imported.` +
                (r.skipped ? ` ${r.skipped} skipped (already here).` : '') +
                (r.newExercises ? ` ${plural(r.newExercises, 'exercise')} didn't match the library and were added as custom.` : '') +
                (r.unrecognised ? ` ${r.unrecognised} item${r.unrecognised === 1 ? " wasn't" : "s weren't"} recognised.` : ''),
              [{ label: 'OK', kind: 'primary', value: 'ok' }],
            );
          } catch (err) {
            toast((err as Error).message);
          }
        }}
      />
      <input
        ref={jsonRef}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          try {
            const n = await importBackup(await f.text());
            toast(`Restored ${n} workouts`);
          } catch (err) {
            toast((err as Error).message);
          }
        }}
      />

      <AccentSheet open={sheet === 'accent'} onClose={() => setSheet(null)} />
      <AccentSheet secondary open={sheet === 'accent2'} onClose={() => setSheet(null)} />
      <BackgroundSheet open={sheet === 'bg'} onClose={() => setSheet(null)} />
      <Sheet open={warmSheet} onClose={() => setWarmSheet(false)} title="Warm-up Rest">
        <div className="sheet-sub">Rest after every warm-up set, whatever the exercise's rest timer is.</div>
        <RestPicker
          value={s.warmupRest}
          onPick={(v) => {
            s.set({ warmupRest: v });
            setWarmSheet(false);
          }}
        />
      </Sheet>
      <Sheet open={restSheet} onClose={() => setRestSheet(false)} title="Default Rest Timer">
        <div className="sheet-sub">Used for exercises you add from now on.</div>
        <RestPicker
          value={s.defaultRest}
          onPick={(v) => {
            s.set({ defaultRest: v });
            setRestSheet(false);
          }}
        />
      </Sheet>
    </div>
  );
}
