import { useEffect, useRef } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { beep } from '../lib/device';
import { fmtClock } from '../lib/format';
import { useTick } from '../lib/hooks';
import { useActive } from '../store/active';
import { useSettings } from '../store/settings';
import { EffortPrompt } from './EffortPrompt';
import { Icon } from './Icon';
import { ask } from './ui';

export function TabBar() {
  return (
    <nav className="tabbar">
      <NavLink to="/" end>
        <Icon name="home" size={25} />
        Home
      </NavLink>
      <NavLink to="/workout">
        <Icon name="dumbbell" size={25} stroke={2.2} />
        Workout
      </NavLink>
      <NavLink to="/profile">
        <Icon name="user" size={25} />
        Profile
      </NavLink>
    </nav>
  );
}

/** Watches the rest timer wherever you are in the app and beeps when it ends. */
export function RestWatcher() {
  const rest = useActive((s) => s.rest);
  const stopRest = useActive((s) => s.stopRest);
  const sound = useSettings((s) => s.timerSound);
  useTick(250, !!rest);
  const fired = useRef<number | null>(null);
  useEffect(() => {
    if (!rest) return;
    const left = rest.endsAt - Date.now();
    if (left <= 0 && fired.current !== rest.endsAt) {
      fired.current = rest.endsAt;
      if (sound && left > -5000) beep();
      stopRest();
    }
  });
  return null;
}

export function RestBar() {
  const { rest, effort, adjustRest, stopRest, startRest, askEffort } = useActive();
  useTick(250, !!rest);
  if (!rest && !effort) return null;
  const left = rest ? Math.max(0, (rest.endsAt - Date.now()) / 1000) : 0;
  const pct = rest ? Math.min(100, (left / rest.total) * 100) : 0;
  // The timer row stays while the rating is up, even once the rest is over (or there was none).
  return (
    <div className="rest-bar">
      <div className="track">
        <div className="fill" style={{ width: pct + '%' }} />
      </div>
      <EffortPrompt />
      <div className="row">
        <button className="adj" disabled={!rest} onClick={() => adjustRest(-15)}>
          -15
        </button>
        <button className="adj" onClick={() => (rest ? adjustRest(15) : startRest(15))}>
          +15
        </button>
        <div className={'time' + (rest ? '' : ' over')}>{fmtClock(Math.ceil(left))}</div>
        {rest ? (
          <button className="skip" onClick={stopRest}>
            Skip
          </button>
        ) : (
          <button className="skip" onClick={() => askEffort(null)}>
            Close
          </button>
        )}
      </div>
    </div>
  );
}

export function MiniWorkoutBar() {
  const nav = useNavigate();
  const { workout, rest, discard } = useActive();
  useTick(1000, !!workout);
  if (!workout) return null;
  const elapsed = (Date.now() - workout.start) / 1000;
  const restLeft = rest ? Math.max(0, Math.ceil((rest.endsAt - Date.now()) / 1000)) : 0;
  return (
    <div className="mini-bar">
      <button className="grow" style={{ textAlign: 'left' }} onClick={() => nav('/log')}>
        <div className="t">Workout in progress</div>
        <div className="s">
          {fmtClock(elapsed)}
          {rest ? ` · Rest ${fmtClock(restLeft)}` : ''}
        </div>
      </button>
      <button className="resume" onClick={() => nav('/log')}>
        Resume
      </button>
      <button
        className="discard"
        onClick={async () => {
          const r = await ask('Discard workout?', 'This workout will be lost. This cannot be undone.', [
            { label: 'Discard Workout', kind: 'danger', value: 'yes' },
            { label: 'Cancel', kind: 'secondary', value: 'no' },
          ]);
          if (r === 'yes') discard();
        }}
      >
        Discard
      </button>
    </div>
  );
}
