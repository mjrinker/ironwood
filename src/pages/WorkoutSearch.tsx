import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Nav } from '../components/ui';
import { fmtDate } from '../lib/format';
import { useExerciseMap, useWorkoutsLoaded } from '../lib/hooks';
import { searchWorkouts, type Hit } from '../lib/search';

const PAGE = 30;

function Marked({ parts }: { parts: Hit['parts'] }) {
  return (
    <>
      {parts[0]}
      {parts[1] && <mark>{parts[1]}</mark>}
      {parts[2]}
    </>
  );
}

export function WorkoutSearch() {
  const [params, setParams] = useSearchParams();
  const [q, setQuery] = useState(() => params.get('q') ?? '');
  const deferred = useDeferredValue(q);
  const { workouts, loaded } = useWorkoutsLoaded();
  const exMap = useExerciseMap();
  const [limit, setLimit] = useState(PAGE);

  const results = useMemo(() => searchWorkouts(workouts, deferred), [workouts, deferred]);
  const shown = results.slice(0, limit);

  // The query is mirrored into the URL, so coming back from a workout shows the same results.
  useEffect(() => {
    if ((params.get('q') ?? '') !== q) setParams(q ? { q } : {}, { replace: true });
  }, [q, params, setParams]);

  const setQ = (v: string) => {
    setLimit(PAGE);
    setQuery(v);
  };

  return (
    <div className="page no-tabs">
      <Nav back up="/" title="Search Workouts" />
      <div className="search">
        <Icon name="search" size={19} />
        <input
          type="search"
          aria-label="Search workouts"
          placeholder="Titles and notes"
          autoFocus={!q}
          enterKeyHint="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {q && (
          <button className="search-clear" aria-label="Clear search" onClick={() => setQ('')}>
            <Icon name="x" size={16} stroke={2.4} />
          </button>
        )}
      </div>

      {!q.trim() && <div className="search-hint">Search workout titles, workout notes, and exercise notes.</div>}

      {q.trim() && loaded && deferred === q && (
        <div className="search-count">
          {results.length === 0 ? 'No workouts match' : `${results.length} workout${results.length === 1 ? '' : 's'}`}
        </div>
      )}

      <div className="list">
        {shown.map(({ w, hits }) => {
          const title = hits.find((h) => h.field === 'title');
          return (
            <Link to={`/workout/${w.id}`} className="list-row search-row" key={w.id}>
              <div className="grow">
                <div className="t">{title ? <Marked parts={title.parts} /> : w.name}</div>
                <div className="s">{fmtDate(w.start)}</div>
                {hits
                  .filter((h) => h.field !== 'title')
                  .map((h, i) => (
                    <div className="hit" key={i}>
                      <span className="where">{h.field === 'notes' ? 'Notes' : (exMap.get(h.exerciseId!)?.name ?? 'Exercise')}</span>
                      <Marked parts={h.parts} />
                    </div>
                  ))}
              </div>
              <Icon name="right" size={18} className="chev" />
            </Link>
          );
        })}
      </div>

      {results.length > limit && (
        <div className="pad" style={{ padding: 16 }}>
          <button className="btn secondary" onClick={() => setLimit((l) => l + PAGE)}>
            Show more
          </button>
        </div>
      )}
    </div>
  );
}
