import { Link } from 'react-router-dom';
import { fmtDuration, fmtRelative, fmtVolume } from '../lib/format';
import { workoutVolume, type PR } from '../lib/stats';
import { useSettings } from '../store/settings';
import type { Exercise, Workout } from '../types';
import { Icon } from './Icon';
import { ExAvatar } from './ui';

export function UserAvatar({ size = 40 }: { size?: number }) {
  const name = useSettings((s) => s.name);
  return (
    <div className="avatar" style={{ width: size, height: size, fontSize: size * 0.38, background: 'var(--accent)', color: 'var(--on-accent)' }}>
      {(name.trim()[0] ?? 'Y').toUpperCase()}
    </div>
  );
}

export function WorkoutCard({ w, exMap, prs }: { w: Workout; exMap: Map<string, Exercise>; prs: PR[] }) {
  const settings = useSettings();
  const shown = w.exercises.slice(0, 3);
  const more = w.exercises.length - shown.length;
  return (
    <Link to={`/workout/${w.id}`} className="feed-card">
      <div className="who">
        <UserAvatar />
        <div>
          <div className="n">{settings.name || 'You'}</div>
          <div className="d">{fmtRelative(w.start)}</div>
        </div>
      </div>
      {w.programWeek ? (
        <div className="title-row">
          <h3>{w.name}</h3>
          <span className="week-tag">Week {w.programWeek}</span>
        </div>
      ) : (
        <h3>{w.name}</h3>
      )}
      <div className="kv">
        <div>
          <div className="k">Time</div>
          <div className="v">{fmtDuration((w.end - w.start) / 1000)}</div>
        </div>
        <div>
          <div className="k">Volume</div>
          <div className="v">{fmtVolume(workoutVolume(w, exMap), settings.weightUnit)}</div>
        </div>
        {prs.length > 0 && (
          <div>
            <div className="k">Records</div>
            <div className="v pr-badge">
              <Icon name="trophy" size={15} stroke={2.2} /> {prs.length}
            </div>
          </div>
        )}
      </div>
      {shown.map((we) => {
        const ex = exMap.get(we.exerciseId);
        return (
          <div className="feed-ex" key={we.id}>
            <ExAvatar ex={ex} size="sm" />
            <div className="grow">
              {we.sets.length} set{we.sets.length === 1 ? '' : 's'} {ex?.name ?? 'Exercise'}
            </div>
          </div>
        );
      })}
      {more > 0 && (
        <div className="feed-more">
          See {more} more exercise{more > 1 ? 's' : ''}
        </div>
      )}
    </Link>
  );
}
