import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { LineChart } from '../components/Charts';
import { Icon } from '../components/Icon';
import { actionSheet, confirmDanger, Nav, NumInput, Sheet, toast } from '../components/ui';
import { db, uid } from '../db';
import { BodyWeightInput } from '../components/BodyWeightInput';
import { fmtBodyWeight, fmtDate, fromDisplayBody, fromDisplayLength, toDisplayBody, toDisplayLength, trimNum } from '../lib/format';
import { HEALTH_KEYS, measurementPayload, runShortcut } from '../lib/health';
import { useSettings } from '../store/settings';
import type { MeasureKey, Measurement } from '../types';
import { toLocalInput } from './SaveWorkout';

const LABEL: Record<MeasureKey, string> = {
  weight: 'Body Weight',
  bodyFat: 'Body Fat',
  leanMass: 'Lean Body Mass',
  neck: 'Neck',
  shoulders: 'Shoulders',
  chest: 'Chest',
  leftBicep: 'Left Bicep',
  rightBicep: 'Right Bicep',
  leftForearm: 'Left Forearm',
  rightForearm: 'Right Forearm',
  abdomen: 'Abdomen',
  waist: 'Waist',
  hips: 'Hips',
  leftThigh: 'Left Thigh',
  rightThigh: 'Right Thigh',
  leftCalf: 'Left Calf',
  rightCalf: 'Right Calf',
};
const KEYS = Object.keys(LABEL) as MeasureKey[];

export function Measurements() {
  const settings = useSettings();
  const list = useLiveQuery(() => db.measurements.orderBy('date').reverse().toArray(), []) ?? [];
  const [metric, setMetric] = useState<MeasureKey>('weight');
  const [editing, setEditing] = useState<Measurement | null>(null);

  const mass = (k: MeasureKey) => k === 'weight' || k === 'leanMass';
  const unit = (k: MeasureKey) => (mass(k) ? settings.bodyWeightUnit : k === 'bodyFat' ? '%' : settings.lengthUnit);
  const toD = (k: MeasureKey, v: number) => (mass(k) ? toDisplayBody(v, settings.bodyWeightUnit) : k === 'bodyFat' ? v : toDisplayLength(v, settings.lengthUnit));
  const fromD = (k: MeasureKey, v: number) => (mass(k) ? fromDisplayBody(v, settings.bodyWeightUnit) : k === 'bodyFat' ? v : fromDisplayLength(v, settings.lengthUnit));

  const series = list
    .filter((m) => m.values[metric] != null)
    .slice()
    .reverse()
    .map((m) => ({ label: fmtDate(m.date), sub: fmtDate(m.date), value: Number(trimNum(toD(metric, m.values[metric]!), 1)) }));

  const save = async (m: Measurement) => {
    const clean: Measurement = { ...m, values: Object.fromEntries(Object.entries(m.values).filter(([, v]) => v != null)) };
    if (!Object.keys(clean.values).length) return toast('Enter at least one value');
    await db.measurements.put(clean);
    setEditing(null);
    if (settings.healthEnabled && settings.healthAutoRun && HEALTH_KEYS.some((k) => clean.values[k] != null)) {
      setTimeout(() => runShortcut(settings.healthMeasureShortcut, measurementPayload(clean)), 300);
    }
  };

  return (
    <div className="page no-tabs">
      <Nav
        back
        title="Measures"
        right={
          <button className="nav-btn accent" onClick={() => setEditing({ id: uid(), date: Date.now(), values: {} })}>
            <Icon name="plus" />
          </button>
        }
      />

      <div className="chips" style={{ paddingTop: 12 }}>
        {KEYS.filter((k) => k === 'weight' || k === 'bodyFat' || list.some((m) => m.values[k] != null)).map((k) => (
          <button key={k} className={'chip' + (k === metric ? ' on' : '')} onClick={() => setMetric(k)}>
            {LABEL[k]}
          </button>
        ))}
      </div>
      <div className="chart-box">
        <LineChart key={metric} data={series} format={(v) => (mass(metric) ? fmtBodyWeight(fromD(metric, v), settings.bodyWeightUnit) : `${trimNum(v, 1)} ${unit(metric)}`)} />
      </div>

      <div className="pad" style={{ marginTop: 16 }}>
        <button className="btn primary" onClick={() => setEditing({ id: uid(), date: Date.now(), values: {} })}>
          Log Measurements
        </button>
      </div>

      <div className="section-label">History</div>
      <div className="list">
        {list.map((m) => (
          <button
            className="list-row"
            key={m.id}
            onClick={() =>
              actionSheet(
                [
                  { label: 'Edit', icon: 'edit', onClick: () => setEditing(m) },
                  ...(settings.healthEnabled
                    ? [{ label: 'Send to Apple Health', icon: 'heart' as const, onClick: () => runShortcut(settings.healthMeasureShortcut, measurementPayload(m)) }]
                    : []),
                  {
                    label: 'Delete',
                    icon: 'trash',
                    danger: true,
                    onClick: async () => {
                      if (await confirmDanger('Delete entry?', fmtDate(m.date))) await db.measurements.delete(m.id);
                    },
                  },
                ],
                fmtDate(m.date),
              )
            }
          >
            <div className="grow">
              <div className="t" style={{ fontSize: 15 }}>
                {fmtDate(m.date)}
              </div>
              <div className="s">
                {(Object.keys(m.values) as MeasureKey[])
                  .map((k) => `${LABEL[k]} ${mass(k) ? fmtBodyWeight(m.values[k]!, settings.bodyWeightUnit) : trimNum(toD(k, m.values[k]!), 1) + (unit(k) === '%' ? '%' : ' ' + unit(k))}`)
                  .join(' · ')}
              </div>
            </div>
          </button>
        ))}
        {list.length === 0 && <div className="empty">Log your body weight to start a trend line.</div>}
      </div>

      <Sheet open={!!editing} onClose={() => setEditing(null)} title="Log Measurements">
        {editing && (
          <>
            <label className="list-row" style={{ borderTop: '0.5px solid var(--line)' }}>
              <div className="grow t" style={{ fontSize: 15 }}>
                Date
              </div>
              <input
                type="datetime-local"
                value={toLocalInput(editing.date)}
                onChange={(e) => e.target.value && setEditing({ ...editing, date: new Date(e.target.value).getTime() })}
                style={{ border: 0, background: 'none', color: 'var(--accent-text)', fontSize: 15 }}
              />
            </label>
            {KEYS.map((k) => (
              <label className="list-row" key={k} style={{ minHeight: 46 }}>
                <div className="grow" style={{ fontSize: 15 }}>
                  {LABEL[k]}
                </div>
                {mass(k) ? (
                  <BodyWeightInput kg={editing.values[k]} unit={settings.bodyWeightUnit} onChange={(v) => setEditing((e) => e && { ...e, values: { ...e.values, [k]: v } })} />
                ) : (
                  <div style={{ width: 90 }}>
                    <NumInput
                      value={editing.values[k] != null ? Number(trimNum(toD(k, editing.values[k]!), 1)) : undefined}
                      onChange={(v) => setEditing((e) => e && { ...e, values: { ...e.values, [k]: v == null ? undefined : fromD(k, v) } })}
                      placeholder={unit(k)}
                    />
                  </div>
                )}
              </label>
            ))}
            <div className="pad" style={{ paddingTop: 12 }}>
              <button className="btn primary" onClick={() => save(editing)}>
                Save
              </button>
            </div>
          </>
        )}
      </Sheet>
    </div>
  );
}
