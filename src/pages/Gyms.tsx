import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { CheckInEditor } from '../components/CheckIn';
import { MachineSheet, StepRuleSheet, uLabel } from '../components/GymUI';
import { ask, confirmDanger, Nav, NumInput, toast } from '../components/ui';
import { db } from '../db';
import { CHECKIN_FORMAT } from '../lib/checkin';
import { machineSummary, ruleFor, ruleSummary, STEP_KEYS, STEP_LABELS } from '../lib/gym';
import { addGym, saveGymConfig, useGym, useGyms } from '../lib/gyms';
import { plateValues } from '../lib/ladder';
import { useSettings } from '../store/settings';
import type { Gym, GymConfig, GymMachine, StepKey } from '../types';

/** Settings › Gyms: pick the one you're at, add more. */
export function Gyms() {
  const nav = useNavigate();
  const gyms = useGyms();
  const current = useGym();
  const set = useSettings((s) => s.set);
  const create = async () => {
    const name = gyms.length ? window.prompt('Gym name', '')?.trim() : 'My Gym';
    if (!name) return;
    const g = await addGym(name);
    if (!gyms.length) set({ gymId: g.id });
    nav(`/settings/gyms/${g.id}`);
  };
  return (
    <div className="page no-tabs">
      <Nav back title="Gyms" />
      {gyms.length ? (
        <>
          <div className="group-label">Training at</div>
          <div className="list">
            {gyms.map((g) => (
              <div className="list-row" key={g.id}>
                <button className="rule-check" onClick={() => set({ gymId: g.id })} aria-label={`Train at ${g.name}`}>
                  <span className={'radio' + (g.id === current?.id ? ' on' : '')} />
                </button>
                <button className="grow" style={{ textAlign: 'left' }} onClick={() => nav(`/settings/gyms/${g.id}`)}>
                  <div className="t" style={{ fontSize: 16 }}>
                    {g.name}
                  </div>
                  <div className="s">
                    {g.config.plates.length} plate sizes · {g.config.machines.length} machine{g.config.machines.length === 1 ? '' : 's'}
                  </div>
                </button>
                <Icon name="right" size={18} className="chev" />
              </div>
            ))}
          </div>
          <p className="pad faint" style={{ fontSize: 13, marginTop: 8 }}>
            Weights round to what the gym you're at has: its dumbbells, plates and machines. Switch gyms here on each device.
          </p>
        </>
      ) : (
        <div className="empty-gym pad">
          <Icon name="dumbbell" size={36} className="muted" />
          <h3>Set up your gym</h3>
          <p className="muted">
            Tell Ironwood what your gym has: how its dumbbells go up, which plates there are, and machines with their starting weights. Suggested weights, progressive overload and the plate calculator use it.
          </p>
        </div>
      )}
      <div className="pad" style={{ marginTop: 14 }}>
        <button className="btn primary" onClick={create}>
          <Icon name="plus" size={20} /> {gyms.length ? 'Add Gym' : 'Set Up My Gym'}
        </button>
      </div>
    </div>
  );
}

/** One gym: bar, plates, weight steps and machines. */
export function GymEditor() {
  const { id } = useParams();
  const nav = useNavigate();
  const gyms = useGyms();
  const current = useGym();
  const settings = useSettings();
  const gym = gyms.find((g) => g.id === id);
  const [stepKey, setStepKey] = useState<StepKey | null>(null);
  const [machine, setMachine] = useState<GymMachine | null | false>(false);
  const [editCode, setEditCode] = useState(false);
  if (!gym) return <div className="page no-tabs"><Nav back title="Gym" /></div>;
  const cfg = gym.config;
  const u = uLabel(cfg.unit);
  const save = (patch: Partial<GymConfig>) => void saveGymConfig(gym, { ...cfg, ...patch });
  const setPlate = (i: number, patch: Partial<GymConfig['plates'][number]>) => save({ plates: cfg.plates.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  const top = plateValues(cfg.bar, 2, cfg.plates, cfg.unit);
  const capped = cfg.plates.every((p) => p.pairs != null);

  const rename = async () => {
    const name = window.prompt('Gym name', gym.name)?.trim();
    if (name) await db.gyms.update(gym.id, { name });
  };
  const duplicate = async () => {
    const g = await addGym(`${gym.name} copy`, cfg);
    nav(`/settings/gyms/${g.id}`, { replace: true });
  };
  const remove = async () => {
    if (!(await confirmDanger(`Delete ${gym.name}?`, 'Its plates, steps and machines go with it. Your workouts are not touched.'))) return;
    await db.gyms.delete(gym.id);
    if (settings.gymId === gym.id) settings.set({ gymId: '' });
    nav(-1);
  };
  const switchUnit = async () => {
    const to = cfg.unit === 'kg' ? 'lbs' : 'kg';
    const r = await ask(`Set up ${gym.name} in ${to === 'kg' ? 'kilograms' : 'pounds'}?`, 'Numbers stay as typed; change them to match the new unit.', [
      { label: 'Switch', kind: 'primary', value: 'ok' },
      { label: 'Cancel', kind: 'secondary', value: 'no' },
    ]);
    if (r === 'ok') save({ unit: to });
  };

  return (
    <div className="page no-tabs gym-page">
      <Nav back title={gym.name} right={<button className="nav-btn" onClick={rename}>Rename</button>} />

      <div className="list">
        <button className="list-row" onClick={() => settings.set({ gymId: gym.id })}>
          <span className={'radio' + (gym.id === current?.id ? ' on' : '')} />
          <div className="grow t" style={{ fontSize: 16 }}>
            {gym.id === current?.id ? 'Training here' : 'Train here on this device'}
          </div>
        </button>
        <button className="list-row" onClick={switchUnit}>
          <div className="grow t" style={{ fontSize: 16 }}>
            Units
          </div>
          <span className="val">{cfg.unit === 'kg' ? 'Kilograms' : 'Pounds'}</span>
        </button>
      </div>

      <div className="group-label">Check-in Code</div>
      <div className="list">
        <button className="list-row" onClick={() => setEditCode(true)}>
          <Icon name="qr" />
          <div className="grow t" style={{ fontSize: 16 }}>
            {cfg.checkIn ? 'Membership code' : 'Add your membership code'}
          </div>
          <span className="val">{cfg.checkIn ? CHECKIN_FORMAT[cfg.checkIn.format].label : 'Add'}</span>
        </button>
      </div>
      <CheckInEditor gym={gym} open={editCode} onClose={() => setEditCode(false)} />

      <div className="group-label">Barbell</div>
      <div className="list">
        <div className="list-row">
          <div className="grow t" style={{ fontSize: 16 }}>
            Bar weight
          </div>
          <NumInput className="gym-in" value={cfg.bar} onChange={(v) => save({ bar: v ?? 0 })} placeholder="45" />
          <span className="unit">{u}</span>
        </div>
      </div>

      <div className="group-label">Plates</div>
      <div className="list">
        <div className="plate-head">
          <span>Size ({u})</span>
          <span>Pairs</span>
          <span />
        </div>
        {cfg.plates.map((p, i) => (
          <div className="plate-row" key={i}>
            <NumInput className="gym-in" value={p.size} onChange={(v) => setPlate(i, { size: v ?? 0 })} placeholder="0" />
            <NumInput className="gym-in" decimals={false} value={p.pairs ?? undefined} onChange={(v) => setPlate(i, { pairs: v ?? null })} placeholder="Plenty" />
            <button className="tier-x" onClick={() => save({ plates: cfg.plates.filter((_, j) => j !== i) })} aria-label={`Remove ${p.size} plates`}>
              <Icon name="x" size={16} />
            </button>
          </div>
        ))}
        <button className="list-row link-row" onClick={() => save({ plates: [...cfg.plates, { size: 0 }] })}>
          <Icon name="plus" size={18} /> Add Plate Size
        </button>
      </div>
      <p className="pad faint gym-foot">
        Leave pairs blank when there are plenty. Barbell: {top.length > 1 ? `${top[0]}–${capped ? top[top.length - 1] : '∞'} ${u} in ${Math.round((top[1] - top[0]) * 100) / 100} ${u} jumps` : 'add plates'}.
      </p>

      <div className="group-label">Weight Steps</div>
      <div className="list">
        {STEP_KEYS.map((k) => (
          <button className="list-row" key={k} onClick={() => setStepKey(k)}>
            <div className="grow">
              <div className="t" style={{ fontSize: 16 }}>
                {STEP_LABELS[k]}
              </div>
              <div className="s">{ruleSummary(ruleFor(cfg, k), cfg.unit)}</div>
            </div>
            <Icon name="right" size={18} className="chev" />
          </button>
        ))}
      </div>
      <p className="pad faint gym-foot">For example dumbbells: every 2.5 up to 30, then every 5, from 5 to 150.</p>

      <div className="group-label">Machines</div>
      <div className="list">
        {cfg.machines.map((m) => (
          <button className="list-row" key={m.id} onClick={() => setMachine(m)}>
            <div className="grow">
              <div className="t" style={{ fontSize: 16 }}>
                {m.name}
              </div>
              <div className="s">{machineSummary(m, cfg.unit)}</div>
            </div>
            <Icon name="right" size={18} className="chev" />
          </button>
        ))}
        <button className="list-row link-row" onClick={() => setMachine(null)}>
          <Icon name="plus" size={18} /> Add Machine
        </button>
      </div>
      <p className="pad faint gym-foot">Pick a machine on any exercise in a workout or routine; it’s remembered for that exercise here.</p>

      <div className="pad gym-danger">
        <button className="btn secondary" onClick={duplicate}>
          <Icon name="copy" size={18} /> Duplicate Gym
        </button>
        <button className="btn danger" onClick={remove}>
          <Icon name="trash" size={18} /> Delete Gym
        </button>
      </div>

      {stepKey && (
        <StepRuleSheet
          open
          title={STEP_LABELS[stepKey]}
          sub={`Every weight you can pick up, in ${u}.`}
          rule={ruleFor(cfg, stepKey)}
          unit={cfg.unit}
          onClose={() => setStepKey(null)}
          onSave={(r) => {
            save({ steps: { ...cfg.steps, [stepKey]: r } });
            toast(`${STEP_LABELS[stepKey]} saved`);
          }}
        />
      )}
      {machine !== false && <MachineSheet gym={gym} machine={machine} onClose={() => setMachine(false)} />}
    </div>
  );
}

export type { Gym };
