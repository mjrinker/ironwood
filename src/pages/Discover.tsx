import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Icon } from '../components/Icon';
import { actionSheet, ask, confirmDanger, Nav, toast, Toggle } from '../components/ui';
import { db } from '../db';
import {
  deletePack,
  getPack,
  GOAL_LABELS,
  isAdmin,
  LEVEL_LABELS,
  listPacks,
  myRating,
  packAdded,
  packOf,
  publishPack,
  ratePack,
  reportedPacks,
  reportPack,
  setPackHidden,
  type PackDetail,
  type PackQuery,
  type PackRow,
  type PackSort,
  type ReportedPack,
} from '../lib/discover';
import { fmtRelative } from '../lib/format';
import { packSummary, type Pack, type PackGoal, type PackLevel } from '../lib/pack';
import { downloadPack, importPlan, packFrom } from '../lib/packs';
import { cloudEnabled, useSync } from '../lib/sync';
import { PlanView, usePackPlan } from './ImportPack';

/* ---------------- stars ---------------- */

export function Stars({ value, count, size = 14 }: { value: number | null; count?: number; size?: number }) {
  if (count === 0 || value == null) return <span className="stars faint">No ratings</span>;
  return (
    <span className="stars" aria-label={`${value.toFixed(1)} out of 5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Icon key={i} name={value >= i - 0.25 ? 'starFilled' : 'star'} size={size} stroke={1.8} className={value >= i - 0.25 ? 'on' : ''} />
      ))}
      <span className="n">
        {Number(value).toFixed(1)}
        {count != null ? ` (${count})` : ''}
      </span>
    </span>
  );
}

function StarInput({ value, onChange, disabled }: { value: number | null; onChange: (v: number | null) => void; disabled?: boolean }) {
  return (
    <div className="star-input" role="radiogroup" aria-label="Your rating">
      {[1, 2, 3, 4, 5].map((i) => (
        <button key={i} role="radio" aria-checked={value === i} aria-label={`${i} star${i > 1 ? 's' : ''}`} disabled={disabled} onClick={() => onChange(value === i ? null : i)}>
          <Icon name={value != null && value >= i ? 'starFilled' : 'star'} size={30} stroke={1.6} className={value != null && value >= i ? 'on' : ''} />
        </button>
      ))}
    </div>
  );
}

/* ---------------- browse ---------------- */

function PackCard({ p, onClick }: { p: PackRow; onClick: () => void }) {
  return (
    <button className="pack-card" onClick={onClick}>
      <div className="grow">
        <div className="t">{p.title}</div>
        <div className="by">
          {p.official ? (
            <span className="official">
              <Icon name="check" size={13} stroke={2.6} /> Ironwood Official
            </span>
          ) : (
            p.author_name
          )}
          {p.hidden_at && <span className="hidden-tag">Hidden</span>}
        </div>
        <div className="s">{packSummary({ daysPerWeek: p.days_per_week ?? undefined, routines: Array.from({ length: p.routine_count }), level: p.level ?? undefined, goal: p.goal ?? undefined, weeks: p.weeks ?? undefined } as Pick<Pack, 'daysPerWeek' | 'routines' | 'level' | 'goal' | 'weeks'>)}</div>
        <div className="meta">
          <Stars value={p.rating_avg} count={p.rating_count} />
          {p.add_count > 0 && <span className="faint">{p.add_count.toLocaleString()} added</span>}
        </div>
      </div>
      <Icon name="right" size={18} className="chev" />
    </button>
  );
}

const DAYS = [2, 3, 4, 5, 6];

export function Discover() {
  const nav = useNavigate();
  const session = useSync((s) => s.session);
  const [f, setF] = useState<PackQuery>({ sort: 'top' });
  const [q, setQ] = useState('');
  const [data, setData] = useState<Awaited<ReturnType<typeof listPacks>> | null>(null);
  const [admin, setAdmin] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setF((x) => (x.q === q ? x : { ...x, q })), 250);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    let live = true;
    void listPacks(f).then((d) => live && setData(d));
    return () => {
      live = false;
    };
  }, [f]);
  useEffect(() => {
    if (session) void isAdmin().then(setAdmin);
  }, [session]);

  const filterSheet = () =>
    actionSheet(
      [
        ...(['beginner', 'intermediate', 'advanced'] as PackLevel[]).map((l) => ({ label: LEVEL_LABELS[l] + (f.level === l ? ' ✓' : ''), onClick: () => setF({ ...f, level: f.level === l ? null : l }) })),
        { label: 'Any level', onClick: () => setF({ ...f, level: null }) },
      ],
      'Experience',
    );
  const goalSheet = () =>
    actionSheet(
      [
        ...(Object.keys(GOAL_LABELS) as PackGoal[]).map((g) => ({ label: GOAL_LABELS[g] + (f.goal === g ? ' ✓' : ''), onClick: () => setF({ ...f, goal: f.goal === g ? null : g }) })),
        { label: 'Any goal', onClick: () => setF({ ...f, goal: null }) },
      ],
      'Goal',
    );
  const sortSheet = () =>
    actionSheet(
      ([['top', 'Top Rated'], ['added', 'Most Added'], ['new', 'Newest']] as [PackSort, string][]).map(([s, label]) => ({ label: label + (f.sort === s ? ' ✓' : ''), onClick: () => setF({ ...f, sort: s }) })),
      'Sort community packs',
    );
  const share = () => shareSheet(nav);

  return (
    <div className="page" style={{ paddingTop: 'calc(var(--safe-top) + 8px)' }}>
      <h1 className="big-title">Discover</h1>

      <div className="quick-grid">
        <button className="btn secondary" onClick={() => nav('/discover/builder')}>
          <Icon name="sparkles" /> Build My Split
        </button>
        <button className="btn secondary" onClick={() => nav('/discover/ai')}>
          <Icon name="fileImport" /> Import from AI
        </button>
      </div>

      <div className="search">
        <Icon name="search" size={19} />
        <input type="search" placeholder="Search routines and splits" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="chips">
        <button className={'chip' + (f.level ? ' on' : '')} onClick={filterSheet}>
          {f.level ? LEVEL_LABELS[f.level] : 'Level'} <Icon name="down" size={15} />
        </button>
        <button className={'chip' + (f.goal ? ' on' : '')} onClick={goalSheet}>
          {f.goal ? GOAL_LABELS[f.goal] : 'Goal'} <Icon name="down" size={15} />
        </button>
        {DAYS.map((d) => (
          <button key={d} className={'chip' + (f.days === d ? ' on' : '')} onClick={() => setF({ ...f, days: f.days === d ? null : d })}>
            {d} days
          </button>
        ))}
      </div>

      {data?.offline && <div className="tip">You're offline, so only the Ironwood Official packs are showing.</div>}

      {data && data.official.length > 0 && (
        <>
          <div className="section-label">Ironwood Official</div>
          {data.official.map((p) => (
            <PackCard key={p.id} p={p} onClick={() => nav('/discover/' + p.id)} />
          ))}
        </>
      )}

      {cloudEnabled && (
        <>
          <div className="section-head">
            <h2>Community</h2>
            <button className="nav-btn" onClick={sortSheet} aria-label="Sort">
              <Icon name="sort" />
            </button>
          </div>
          {data && data.community.length === 0 && (
            <div className="tip">{f.q || f.level || f.goal || f.days ? 'No community packs match.' : 'No community packs yet. Share yours and be the first.'}</div>
          )}
          {data?.community.map((p) => (
            <PackCard key={p.id} p={p} onClick={() => nav('/discover/' + p.id)} />
          ))}
          <div className="pad" style={{ margin: '18px 0 8px', display: 'grid', gap: 10 }}>
            <button className="btn secondary" onClick={share}>
              <Icon name="upload" /> Share Your Routines
            </button>
            {session && (
              <button className="btn secondary" onClick={() => nav('/discover/mine')}>
                <Icon name="user" /> My Shared Packs
              </button>
            )}
            {admin && (
              <button className="btn secondary" onClick={() => nav('/discover/reports')}>
                <Icon name="flag" /> Reported & Hidden Packs
              </button>
            )}
          </div>
        </>
      )}
      {!data && <p className="pad muted">Loading…</p>}
    </div>
  );
}

/** Pick a folder whose routines replace a pack's (the details stay; you review before saving). */
async function replaceSheet(nav: (to: string) => void, packId: string) {
  const folders = (await db.folders.orderBy('order').toArray()).filter((f) => !f.archivedAt);
  const routines = await db.routines.toArray();
  const withRoutines = folders.filter((f) => routines.some((r) => r.folderId === f.id));
  if (!withRoutines.length) return toast('Put the new routines in a folder first.');
  actionSheet(
    withRoutines.map((f) => ({ label: f.name, icon: 'folder' as const, onClick: () => nav(`/discover/publish?edit=${packId}&folder=${f.id}`) })),
    'Replace routines with…',
    "The pack's routines become this folder's. Its title, description and ratings stay.",
  );
}

/** Pick a folder (or a single routine) to share. */
async function shareSheet(nav: (to: string) => void) {
  const folders = (await db.folders.orderBy('order').toArray()).filter((f) => !f.archivedAt);
  const routines = await db.routines.toArray();
  const withRoutines = folders.filter((f) => routines.some((r) => r.folderId === f.id));
  if (!withRoutines.length && !routines.length) return toast('Make a routine first, then share it here.');
  actionSheet(
    [
      ...withRoutines.map((f) => ({ label: f.name, icon: 'folder' as const, onClick: () => nav('/discover/publish?folder=' + f.id) })),
      ...(routines.length ? [{ label: 'A single routine…', icon: 'list' as const, onClick: () => actionSheet(routines.slice(0, 40).map((r) => ({ label: r.name, onClick: () => nav('/discover/publish?routine=' + r.id) })), 'Which routine?') }] : []),
    ],
    'Share to Discover',
    'Pick a folder to share as a split.',
  );
}

/* ---------------- one pack ---------------- */

export function PackPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const session = useSync((s) => s.session);
  const me = session?.user.id;
  const [row, setRow] = useState<PackDetail | null | undefined>(undefined);
  const [rating, setRating] = useState<number | null>(null);
  const [admin, setAdmin] = useState(false);
  const [ratingBusy, setRatingBusy] = useState(false);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    try {
      setRow(await getPack(id!));
    } catch (e) {
      toast((e as Error).message);
      setRow(null);
    }
  }, [id]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    void myRating(id!, me).then(setRating);
    if (me) void isAdmin().then(setAdmin);
  }, [id, me]);

  const read = useMemo(() => {
    if (!row) return null;
    try {
      return packOf(row);
    } catch {
      return null;
    }
  }, [row]);
  const plan = usePackPlan(read?.pack ?? null);

  if (row === undefined) return <div className="page no-tabs"><Nav back title="" /><p className="pad muted">Loading…</p></div>;
  if (!row || !read)
    return (
      <div className="page no-tabs">
        <Nav back title="" />
        <p className="pad muted">{row ? "This pack couldn't be read." : 'This pack is gone or hidden.'}</p>
      </div>
    );

  const mine = !!me && row.author_id === me;
  const canEdit = mine || (admin && row.official);
  const add = async () => {
    if (!plan || adding) return;
    setAdding(true);
    try {
      const folder = await importPlan(plan);
      packAdded(row.id);
      toast(`Added to “${folder.name}”`);
      nav('/workout');
    } catch (e) {
      toast((e as Error).message);
      setAdding(false);
    }
  };

  const rate = async (stars: number | null) => {
    if (!me) {
      const r = await ask('Sign in to rate', 'Ratings are tied to your account so each person counts once.', [
        { label: 'Sign In', kind: 'primary', value: 'y' },
        { label: 'Not Now', kind: 'secondary', value: 'n' },
      ]);
      if (r === 'y') nav('/account');
      return;
    }
    const before = rating;
    setRating(stars);
    setRatingBusy(true);
    try {
      await ratePack(row.id, stars);
      void load();
    } catch (e) {
      setRating(before);
      toast((e as Error).message);
    } finally {
      setRatingBusy(false);
    }
  };

  const menu = () =>
    actionSheet([
      ...(canEdit
        ? [
            { label: 'Edit Details', icon: 'edit' as const, onClick: () => nav('/discover/publish?edit=' + row.id) },
            { label: 'Replace Routines…', icon: 'folder' as const, onClick: () => replaceSheet(nav, row.id) },
          ]
        : []),
      ...(mine
        ? [
            {
              label: 'Take Down',
              icon: 'trash' as const,
              danger: true,
              onClick: async () => {
                if (!(await confirmDanger(`Take down “${row.title}”?`, "It's removed from Discover, with its ratings. Routines people already added stay with them.", 'Take Down'))) return;
                try {
                  await deletePack(row.id);
                  toast('Taken down');
                  nav('/discover', { replace: true });
                } catch (e) {
                  toast((e as Error).message);
                }
              },
            },
          ]
        : []),
      ...(!mine && !row.official && me
        ? [
            {
              label: 'Report',
              icon: 'flag' as const,
              onClick: async () => {
                const reason = prompt('What’s wrong with this pack? (optional)\n\nSpam, offensive text, or something unsafe.');
                if (reason === null) return;
                try {
                  await reportPack(row.id, reason);
                  toast('Thanks. We’ll take a look.');
                } catch (e) {
                  toast((e as Error).message);
                }
              },
            },
          ]
        : []),
      ...(admin
        ? [
            {
              label: row.hidden_at ? 'Unhide (clears reports)' : 'Hide',
              icon: (row.hidden_at ? 'eye' : 'eyeOff') as 'eye' | 'eyeOff',
              onClick: async () => {
                try {
                  await setPackHidden(row.id, !row.hidden_at);
                  toast(row.hidden_at ? 'Visible again' : 'Hidden');
                  void load();
                } catch (e) {
                  toast((e as Error).message);
                }
              },
            },
            ...(!mine
              ? [
                  {
                    label: 'Delete',
                    icon: 'trash' as const,
                    danger: true,
                    onClick: async () => {
                      if (!(await confirmDanger(`Delete “${row.title}”?`, `Removes it from Discover for good.${row.official ? ' Hiding it can be undone; this can’t.' : ''}`, 'Delete'))) return;
                      await deletePack(row.id).catch((e) => toast((e as Error).message));
                      nav('/discover', { replace: true });
                    },
                  },
                ]
              : []),
          ]
        : []),
      {
        label: 'Download Pack File',
        icon: 'download' as const,
        onClick: () => downloadPack(read.pack),
      },
    ]);

  return (
    <div className="page no-tabs">
      <Nav
        back
        title=""
        right={
          <button className="nav-btn" onClick={menu} aria-label="Pack options">
            <Icon name="more" />
          </button>
        }
      />
      <div className="pad pack-head">
        <h1>{row.title}</h1>
        <div className="by">
          {row.official ? (
            <span className="official">
              <Icon name="check" size={14} stroke={2.6} /> Ironwood Official
            </span>
          ) : (
            <>by {row.author_name}</>
          )}
          {row.hidden_at && <span className="hidden-tag">Hidden{mine && row.report_count ? ' after reports' : ''}</span>}
        </div>
        <div className="muted">{packSummary(read.pack)}</div>
        <div className="meta">
          <Stars value={row.rating_avg} count={row.rating_count} />
          {row.add_count > 0 && <span className="faint">{row.add_count.toLocaleString()} added</span>}
        </div>
        {row.description && <p className="pack-desc">{row.description}</p>}
      </div>

      <div className="pad" style={{ margin: '4px 0 10px' }}>
        <button className="btn primary" onClick={add} disabled={!plan || adding}>
          <Icon name="plus" size={20} /> Add to My Routines
        </button>
      </div>

      {plan && <PlanView plan={plan} warnings={read.warnings} />}

      {cloudEnabled && !mine && !row.hidden_at && (
        <div className="rate-box">
          <div className="muted">{rating ? 'Your rating' : 'Rate this pack'}</div>
          <StarInput value={rating} onChange={rate} disabled={ratingBusy} />
        </div>
      )}
      {!row.official && <p className="faint pad" style={{ fontSize: 12, margin: '10px 0 28px', textAlign: 'center' }}>Shared {fmtRelative(new Date(row.created_at).getTime())}. Community packs aren't checked by Ironwood.</p>}
    </div>
  );
}

/* ---------------- publish ---------------- */

export function PublishPack() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const folderId = params.get('folder');
  const routineId = params.get('routine');
  const editId = params.get('edit');
  const session = useSync((s) => s.session);
  const folder = useLiveQuery(() => (folderId ? db.folders.get(folderId) : undefined), [folderId]);
  const routineIds = useLiveQuery(async () => {
    if (folderId) return (await db.routines.where('folderId').equals(folderId).sortBy('order')).map((r) => r.id);
    if (routineId) return [routineId];
    return [];
  }, [folderId, routineId]);
  const [pack, setPack] = useState<Pack | null>(null);
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [goal, setGoal] = useState<PackGoal | null>(null);
  const [level, setLevel] = useState<PackLevel | null>(null);
  const [days, setDays] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const [official, setOfficial] = useState(false);
  const [editingOfficial, setEditingOfficial] = useState(false);
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    if (session) void isAdmin().then(setAdmin);
  }, [session]);

  // Editing: the pack's details (and its routines, unless a folder is replacing them).
  useEffect(() => {
    if (!editId) return;
    void getPack(editId).then((row) => {
      if (!row) return toast('That pack is gone.');
      if (!folderId) setPack(packOf(row).pack);
      setTitle(row.title);
      setDesc(row.description);
      setGoal(row.goal);
      setLevel(row.level);
      setDays(row.days_per_week);
      setEditingOfficial(row.official);
    });
  }, [editId, folderId]);
  // Sharing, or replacing a pack's routines: from a folder or a routine.
  useEffect(() => {
    if (!routineIds?.length) return;
    void (async () => {
      const name = folder?.name ?? (await db.routines.get(routineIds[0]))?.name ?? 'My Routines';
      const p = await packFrom(routineIds, { title: name, weeks: folder?.weeks ?? null, progression: !!folder?.progression });
      setPack(p);
      if (!editId) {
        setTitle((t) => t || name);
        setDays((d) => d ?? Math.min(7, Math.max(1, p.routines.length)));
      }
    })();
  }, [editId, routineIds, folder]);

  const plan = usePackPlan(pack);

  if (!cloudEnabled || !session)
    return (
      <div className="page no-tabs">
        <Nav back title="Share" />
        <div className="tip">
          <b>Sign in to share.</b> Packs you share show your display name, and you can edit or take them down later.
        </div>
        {cloudEnabled && (
          <div className="pad">
            <button className="btn primary" onClick={() => nav('/account')}>
              Sign In
            </button>
          </div>
        )}
      </div>
    );

  const publish = async () => {
    if (!pack || !title.trim()) return toast('Give it a title.');
    setBusy(true);
    try {
      const id = await publishPack({ id: editId ?? undefined, title, description: desc, goal, level, daysPerWeek: days, pack, official: !editId && admin && official });
      toast(editId ? 'Updated' : official ? 'Published as Ironwood Official' : 'Shared to Discover');
      nav('/discover/' + id, { replace: true });
    } catch (e) {
      toast((e as Error).message);
      setBusy(false);
    }
  };

  const chips = <T extends string | number>(value: T | null, set: (v: T | null) => void, options: [T, string][]) => (
    <div className="chips wrap">
      {options.map(([v, label]) => (
        <button key={String(v)} className={'chip' + (value === v ? ' on' : '')} onClick={() => set(value === v ? null : v)}>
          {label}
        </button>
      ))}
    </div>
  );

  return (
    <div className="page no-tabs">
      <Nav back title={editId ? (folderId ? 'Replace Routines' : 'Edit Pack') : 'Share to Discover'} />
      <input className="title-input" placeholder="Title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
      <textarea
        className="notes-input"
        rows={4}
        maxLength={2000}
        placeholder="Who is it for, how to run it, how to progress…"
        value={desc}
        onChange={(e) => setDesc(e.target.value)}
      />
      <div className="group-label">Goal</div>
      {chips(goal, setGoal, Object.entries(GOAL_LABELS) as [PackGoal, string][])}
      <div className="group-label">Level</div>
      {chips(level, setLevel, Object.entries(LEVEL_LABELS) as [PackLevel, string][])}
      <div className="group-label">Days a week</div>
      {chips(days, setDays, [1, 2, 3, 4, 5, 6, 7].map((d) => [d, String(d)] as [number, string]))}

      {admin && !editId && (
        <label className="list-row" style={{ marginTop: 12, borderTop: '0.5px solid var(--line)' }}>
          <div className="grow">
            <div className="t">Publish as Ironwood Official</div>
            <div className="s">Shows with the official packs, by Ironwood. Admins only.</div>
          </div>
          <Toggle on={official} onChange={setOfficial} />
        </label>
      )}

      <div className="tip" style={{ marginTop: 16 }}>
        {editId && folderId
          ? `Saving replaces the pack's routines with the ${pack?.routines.length ?? ''} below. Its ratings and adds stay.`
          : editId
            ? "Saving changes the details. To change the routines, use Replace Routines in the pack's ••• menu."
            : 'Shared: routine names, exercises, sets, reps and rest. Not shared: your weights, workouts or history.'}
        {(!editId || folderId) && pack?.customExercises?.length ? ` Custom exercises (${pack.customExercises.map((c) => c.name).join(', ')}) are included so others can add them.` : ''}
        {editingOfficial || official ? ' It shows as by Ironwood.' : ' Your display name shows as the author.'}
      </div>

      <div className="pad" style={{ margin: '12px 0' }}>
        <button className="btn primary" onClick={publish} disabled={busy || !pack}>
          <Icon name="upload" size={20} /> {editId ? 'Save' : 'Share'}
        </button>
      </div>

      {plan && <PlanView plan={plan} />}
      <div style={{ height: 28 }} />
    </div>
  );
}

/* ---------------- mine / reported ---------------- */

export function MyPacks() {
  const nav = useNavigate();
  const me = useSync((s) => s.session?.user.id);
  const [rows, setRows] = useState<PackRow[] | null>(null);
  useEffect(() => {
    if (me) void listPacks({ mine: me, sort: 'new' }).then((d) => setRows(d.community), (e) => toast((e as Error).message));
  }, [me]);
  return (
    <div className="page no-tabs">
      <Nav back title="My Shared Packs" />
      {rows?.length === 0 && <div className="tip">You haven't shared anything yet.</div>}
      {rows?.map((p) => (
        <PackCard key={p.id} p={p} onClick={() => nav('/discover/' + p.id)} />
      ))}
    </div>
  );
}

export function ReportedPacks() {
  const nav = useNavigate();
  const [rows, setRows] = useState<ReportedPack[] | null>(null);
  useEffect(() => {
    void reportedPacks().then(setRows, (e) => toast((e as Error).message));
  }, []);
  return (
    <div className="page no-tabs">
      <Nav back title="Reported & Hidden Packs" />
      {rows?.length === 0 && <div className="tip">Nothing reported or hidden.</div>}
      <div className="list">
        {rows?.map((p) => (
          <button key={p.id} className="list-row" onClick={() => nav('/discover/' + p.id)}>
            <div className="grow">
              <div className="t">
                {p.title} {p.hidden_at && <span className="hidden-tag">Hidden</span>}
              </div>
              <div className="s">
                {p.author_name}
                {p.report_count ? ` · ${p.report_count} report${p.report_count === 1 ? '' : 's'}` : ''}
                {p.reasons.length ? ` · “${p.reasons.slice(0, 3).join('”, “')}”` : ''}
              </div>
            </div>
            <Icon name="right" size={18} className="chev" />
          </button>
        ))}
      </div>
    </div>
  );
}
