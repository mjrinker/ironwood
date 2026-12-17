import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CHECKIN_FORMAT, CHECKIN_FORMATS, drawCheckIn, MAX_CHECKIN_LENGTH, readCheckIn } from '../lib/checkin';
import { addGym, saveGymConfig, useGym, useGyms } from '../lib/gyms';
import { useSettings } from '../store/settings';
import type { CheckInCode, CheckInFormat, Gym } from '../types';
import { Icon } from './Icon';
import { confirmDanger, Sheet } from './ui';

/** A check-in code drawn black on white, big enough to scan. */
export function CheckInView({ code, big }: { code: CheckInCode; big?: boolean }) {
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setError('');
    drawCheckIn(code).then(
      (s) => live && setSvg(s),
      (e: Error) => live && (setSvg(null), setError(e.message)),
    );
    return () => {
      live = false;
    };
  }, [code.value, code.format]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <div className="checkin-error">{error}</div>;
  const twoD = CHECKIN_FORMAT[code.format].twoD;
  return (
    <div className={'checkin-code' + (big ? ' big' : '') + (twoD ? ' square' : '')} role="img" aria-label={`${CHECKIN_FORMAT[code.format].label}: ${code.value}`}>
      {svg ? <div className="checkin-svg" dangerouslySetInnerHTML={{ __html: svg }} /> : <div className="checkin-loading" />}
      {twoD && <div className="checkin-text">{code.value}</div>}
    </div>
  );
}

/** Add, change or remove a gym's check-in code. */
export function CheckInEditor({ gym, open, onClose }: { gym: Gym; open: boolean; onClose: () => void }) {
  const [value, setValue] = useState(gym.config.checkIn?.value ?? '');
  const [format, setFormat] = useState<CheckInFormat>(gym.config.checkIn?.format ?? 'code128');
  useEffect(() => {
    if (!open) return;
    setValue(gym.config.checkIn?.value ?? '');
    setFormat(gym.config.checkIn?.format ?? 'code128');
  }, [open, gym.config.checkIn]);
  const code = readCheckIn({ value: value.trim(), format });
  const save = async () => {
    if (!code) return;
    await saveGymConfig(gym, { ...gym.config, checkIn: code });
    onClose();
  };
  const remove = async () => {
    if (!(await confirmDanger('Remove the check-in code?', `From ${gym.name}.`))) return;
    const { checkIn: _gone, ...rest } = gym.config;
    await saveGymConfig(gym, rest);
    onClose();
  };
  return (
    <Sheet open={open} onClose={onClose} title="Check-in Code">
      <div className="list">
        <label className="list-row">
          <div className="grow t">Code</div>
          <input
            className="checkin-input"
            value={value}
            maxLength={MAX_CHECKIN_LENGTH}
            placeholder="The number on your card"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            onChange={(e) => setValue(e.target.value)}
          />
        </label>
      </div>
      <div className="group-label">Type</div>
      <div className="chips wrap">
        {CHECKIN_FORMATS.map((f) => (
          <button key={f.format} className={'chip' + (f.format === format ? ' on' : '')} aria-pressed={f.format === format} onClick={() => setFormat(f.format)}>
            {f.label}
          </button>
        ))}
      </div>
      <p className="pad muted" style={{ fontSize: 13, margin: '4px 0 10px' }}>
        {CHECKIN_FORMAT[format].hint} Match it to your card or app: the preview should look the same.
      </p>
      {code && (
        <div className="pad">
          <CheckInView code={code} />
        </div>
      )}
      <div className="pad" style={{ paddingTop: 12 }}>
        <button className="btn primary" onClick={save} disabled={!code}>
          Save
        </button>
        {gym.config.checkIn && (
          <button className="btn danger" style={{ marginTop: 10 }} onClick={remove}>
            Remove Code
          </button>
        )}
      </div>
    </Sheet>
  );
}

/** The code to scan at the door: the gym you're at first, the others a tap away. */
export function CheckInSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nav = useNavigate();
  const gyms = useGyms();
  const current = useGym();
  const withCode = gyms.filter((g) => readCheckIn(g.config.checkIn));
  const [pick, setPick] = useState<string | null>(null);
  const [editing, setEditing] = useState<Gym | null>(null);
  useEffect(() => {
    if (open) setPick(null);
  }, [open]);
  const shown = withCode.find((g) => g.id === pick) ?? withCode.find((g) => g.id === current?.id) ?? withCode[0];

  const addCode = async () => {
    const gym = current ?? (await addGym('My Gym'));
    if (!current) useSettings.getState().set({ gymId: gym.id });
    setEditing(gym);
  };

  return (
    <>
      <Sheet open={open && !editing} onClose={onClose} title={shown ? shown.name : 'Check-in Code'}>
        {shown ? (
          <>
            {withCode.length > 1 && (
              <div className="chips" style={{ justifyContent: 'center' }}>
                {withCode.map((g) => (
                  <button key={g.id} className={'chip' + (g.id === shown.id ? ' on' : '')} onClick={() => setPick(g.id)}>
                    {g.name}
                  </button>
                ))}
              </div>
            )}
            <div className="pad">
              <CheckInView code={readCheckIn(shown.config.checkIn)!} big />
            </div>
            <p className="pad faint" style={{ fontSize: 13, textAlign: 'center', margin: '10px 0 4px' }}>
              Turn your screen brightness up if the scanner has trouble.
            </p>
            <div className="pad" style={{ paddingBottom: 8 }}>
              <button className="btn secondary" onClick={() => setEditing(shown)}>
                <Icon name="edit" size={18} /> Edit Code
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="pad" style={{ fontSize: 15, marginTop: 4 }}>
              Keep your gym membership barcode or QR code here, so checking in is a tap away: type in the number printed under it on your card or in your gym's app.
            </p>
            <div className="pad" style={{ paddingBottom: 8 }}>
              <button className="btn primary" onClick={addCode}>
                <Icon name="plus" size={20} /> Add Check-in Code{current ? ` for ${current.name}` : ''}
              </button>
              {gyms.length > 1 && (
                <button className="btn secondary" style={{ marginTop: 10 }} onClick={() => (onClose(), nav('/settings/gyms'))}>
                  Choose Another Gym
                </button>
              )}
            </div>
          </>
        )}
      </Sheet>
      {editing && <CheckInEditor gym={gyms.find((g) => g.id === editing.id) ?? editing} open onClose={() => setEditing(null)} />}
    </>
  );
}
