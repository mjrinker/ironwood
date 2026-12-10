import { useLiveQuery } from 'dexie-react-hooks';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { actionSheet, ask, confirmDanger, toast } from '../components/ui';
import { db, uid } from '../db';
import { useExerciseMap } from '../lib/hooks';
import { conversionChanges, planConversion } from '../lib/convert';
import { freshIds } from '../lib/ops';
import { changedWeeks, clampVariants, currentWeek, exercisesForWeek, fmtWeeks, isProgram, MAX_WEEKS } from '../lib/program';
import { startWorkout } from '../lib/start';
import { useActive } from '../store/active';
import type { Folder, Routine } from '../types';

export function WorkoutTab() {
  const nav = useNavigate();
  const active = useActive((s) => s.workout);
  const exMap = useExerciseMap();
  const routines = useLiveQuery(() => db.routines.orderBy('order').toArray(), []) ?? [];
  const folders = useLiveQuery(() => db.folders.orderBy('order').toArray(), []) ?? [];

  const newFolder = async () => {
    const name = prompt('Folder name');
    if (!name?.trim()) return;
    await db.folders.add({ id: uid(), name: name.trim(), order: folders.length });
  };

  const askWeeks = (current?: number | null) => {
    const v = prompt(`How many weeks? (1–${MAX_WEEKS})`, current ? String(current) : '8');
    if (v == null) return null;
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || n < 1 || n > MAX_WEEKS) {
      toast(`Enter a number of weeks from 1 to ${MAX_WEEKS}`);
      return null;
    }
    return n;
  };

  const setWeeks = async (f: Folder, weeks: number) => {
    const inside = routines.filter((r) => r.folderId === f.id);
    await db.transaction('rw', db.folders, db.routines, async () => {
      await db.folders.update(f.id, { weeks, currentWeek: Math.min(f.currentWeek ?? 1, weeks) });
      for (const r of inside) if (r.variants?.length) await db.routines.update(r.id, { ...clampVariants(r, weeks), updatedAt: Date.now() });
    });
  };

  const pickWeek = (f: Folder & { weeks: number }) =>
    actionSheet(
      Array.from({ length: f.weeks }, (_, i) => ({
        label: `Week ${i + 1}`,
        tag: i + 1 === currentWeek(f) ? <Icon name="check" size={18} /> : undefined,
        onClick: () => db.folders.update(f.id, { currentWeek: i + 1 }),
      })),
      'Current Week',
      'Starting a routine uses this week.',
    );

  // A folder of day-by-day routines ("Day 12 (Upper 2)") becomes one routine per day of the split,
  // with week changes. Either in place, or as a copy next to the original.
  const convert = async (f: Folder) => {
    const inside = routines.filter((r) => r.folderId === f.id);
    const workouts = await db.workouts.toArray();
    const plan = planConversion(inside, workouts);
    const kept = plan.groups.length + plan.unmatched.length;
    const names = plan.groups.map((g) => g.label).join(', ');
    const lines = [
      `${inside.length} routines become ${kept} over ${plan.weeks} weeks: ${names}${plan.unmatched.length ? `, plus ${plan.unmatched.map((r) => r.name).join(', ')} as is` : ''}.`,
      plan.duplicates.length ? `Left out as repeats: ${plan.duplicates.map((r) => r.name).join(', ')}.` : '',
      plan.currentWeek > 1 ? `Your history puts you in week ${plan.currentWeek}.` : '',
      'Replace swaps the folder for the program and moves your logged workouts to the new routines. Keep Original adds the program as a new folder.',
    ];
    const mode = await ask(`Convert ${f.name}?`, lines.filter(Boolean).join('\n\n'), [
      { label: 'Replace Folder', kind: 'danger', value: 'replace' },
      { label: 'Keep Original, Make Copy', kind: 'primary', value: 'copy' },
      { label: 'Cancel', kind: 'secondary', value: 'cancel' },
    ]);
    if (mode !== 'replace' && mode !== 'copy') return;
    const c = conversionChanges(f, inside, workouts, plan, mode, folders.length);
    await db.transaction('rw', db.folders, db.routines, db.workouts, async () => {
      if (mode === 'replace') {
        await db.folders.update(f.id, { weeks: c.program.weeks, currentWeek: c.program.currentWeek });
        await db.routines.bulkDelete(c.removed);
        for (const w of c.relinked) await db.workouts.update(w.id, { routineId: w.routineId, programWeek: w.programWeek });
      } else {
        await db.folders.add(c.program);
      }
      await db.routines.bulkAdd(c.routines);
    });
    toast(mode === 'replace' ? `${f.name} is now a ${plan.weeks}-week program` : `Made ${c.program.name}`);
  };

  const programItems = (f: Folder) =>
    isProgram(f)
      ? [
          { label: 'Current Week', icon: 'calendar' as const, onClick: () => pickWeek(f) },
          {
            label: `Program Length (${f.weeks} weeks)`,
            icon: 'clock' as const,
            onClick: async () => {
              const n = askWeeks(f.weeks);
              if (n) await setWeeks(f, n);
            },
          },
          {
            label: 'Make Normal Folder',
            icon: 'folder' as const,
            onClick: async () => {
              const inside = routines.filter((r) => r.folderId === f.id && r.variants?.length);
              if (
                inside.length &&
                !(await confirmDanger('Make a normal folder?', `Routines keep week 1's exercises. Changes for later weeks in ${inside.length} routine${inside.length > 1 ? 's' : ''} are removed.`, 'Make Normal Folder'))
              )
                return;
              await db.transaction('rw', db.folders, db.routines, async () => {
                await db.folders.update(f.id, { weeks: null, currentWeek: null });
                for (const r of inside) await db.routines.update(r.id, { variants: [], updatedAt: Date.now() });
              });
            },
          },
        ]
      : [
          ...(planConversion(routines.filter((r) => r.folderId === f.id), []).weeks > 1
            ? [{ label: 'Convert to Program', icon: 'calendar' as const, onClick: () => convert(f) }]
            : []),
          {
            label: 'Make Program',
            icon: 'calendar' as const,
            onClick: async () => {
              const n = askWeeks();
              if (!n) return;
              await db.folders.update(f.id, { weeks: n, currentWeek: 1 });
              toast(`${f.name} is now a ${n}-week program`);
            },
          },
        ];

  const folderMenu = (f: Folder) =>
    actionSheet(
      [
        ...programItems(f),
        {
          label: 'Rename Folder',
          icon: 'edit',
          onClick: async () => {
            const name = prompt('Folder name', f.name);
            if (name?.trim()) await db.folders.update(f.id, { name: name.trim() });
          },
        },
        {
          label: 'Delete Folder',
          icon: 'trash',
          danger: true,
          onClick: async () => {
            const inside = routines.filter((r) => r.folderId === f.id);
            if (inside.length) {
              const r = await ask(`Delete "${f.name}"?`, `It has ${inside.length} routine${inside.length > 1 ? 's' : ''}.`, [
                { label: 'Delete folder, keep routines', kind: 'secondary', value: 'keep' },
                { label: 'Delete folder and routines', kind: 'danger', value: 'all' },
                { label: 'Cancel', kind: 'secondary', value: 'cancel' },
              ]);
              if (r === 'keep') await db.routines.where('folderId').equals(f.id).modify({ folderId: null });
              else if (r === 'all') await db.routines.where('folderId').equals(f.id).delete();
              else return;
            }
            await db.folders.delete(f.id);
          },
        },
      ],
      f.name,
    );

  const routineMenu = (r: Routine) =>
    actionSheet(
      [
        { label: 'Edit Routine', icon: 'edit', onClick: () => nav(`/routine/${r.id}`) },
        {
          label: 'Duplicate Routine',
          icon: 'copy',
          onClick: async () => {
            await db.routines.add({
              ...r,
              id: uid(),
              name: r.name + ' (copy)',
              order: routines.length,
              exercises: freshIds(r.exercises),
              variants: r.variants?.map((v) => ({ ...v, exercises: freshIds(v.exercises) })),
              createdAt: Date.now(),
              updatedAt: Date.now(),
            });
            toast('Routine duplicated');
          },
        },
        {
          label: 'Move to Folder',
          icon: 'folder',
          onClick: () =>
            actionSheet(
              [
                { label: 'No folder', onClick: () => db.routines.update(r.id, { folderId: null }) },
                ...folders.map((f) => ({ label: f.name, onClick: () => db.routines.update(r.id, { folderId: f.id }) })),
              ],
              'Move to',
            ),
        },
        {
          label: 'Delete Routine',
          icon: 'trash',
          danger: true,
          onClick: async () => {
            if (await confirmDanger('Delete routine?', `"${r.name}" will be deleted. Your logged workouts stay.`)) await db.routines.delete(r.id);
          },
        },
      ],
      r.name,
    );

  const card = (r: Routine, program?: Folder & { weeks: number }) => {
    const week = program ? currentWeek(program) : null;
    const list = exercisesForWeek(r, week);
    const changed = program ? changedWeeks(r).filter((w) => w <= program.weeks) : [];
    return (
      <div className="routine-card" key={r.id}>
        <div className="top">
          <h3 onClick={() => nav(`/routine/${r.id}`)}>{r.name}</h3>
          <button className="nav-btn" style={{ margin: '-8px -8px 0 0' }} onClick={() => routineMenu(r)} aria-label="Routine options">
            <Icon name="more" />
          </button>
        </div>
        <div className="exs">{list.map((we) => exMap.get(we.exerciseId)?.name ?? 'Exercise').join(', ') || 'No exercises yet'}</div>
        {changed.length > 0 && <div className="week-note">
            Changes in week{changed.length > 1 ? 's' : ''} {fmtWeeks(changed)}
          </div>}
        <button className="btn primary sm" onClick={() => startWorkout(nav, { name: r.name, exercises: list, routineId: r.id, programWeek: week })}>
          {week ? `Start Week ${week}` : 'Start Routine'}
        </button>
      </div>
    );
  };

  const loose = routines.filter((r) => !r.folderId || !folders.some((f) => f.id === r.folderId));

  return (
    <div className={'page' + (active ? ' has-mini' : '')} style={{ paddingTop: 'calc(var(--safe-top) + 8px)' }}>
      <h1 className="big-title">Workout</h1>

      <div className="section-label" style={{ marginTop: 4 }}>
        Quick Start
      </div>
      <div className="pad">
        <button className="btn secondary" style={{ justifyContent: 'flex-start', padding: '0 14px' }} onClick={() => (active ? nav('/log') : startWorkout(nav))}>
          <Icon name="plus" /> {active ? 'Resume Workout' : 'Start Empty Workout'}
        </button>
      </div>

      <div className="section-head">
        <h2>Routines</h2>
        <button className="nav-btn" onClick={newFolder} aria-label="New folder">
          <Icon name="folder" />
        </button>
      </div>
      <div className="quick-grid">
        <button className="btn secondary" onClick={() => nav('/routine/new')}>
          <Icon name="list" /> New Routine
        </button>
        <button className="btn secondary" onClick={() => nav('/exercises')}>
          <Icon name="search" /> Exercises
        </button>
      </div>

      {routines.length === 0 && folders.length === 0 && (
        <div className="tip" style={{ marginTop: 20 }}>
          <b>No routines yet.</b> Build one for each day of your split — Push, Pull, Legs, whatever you run — and start it with one tap.
        </div>
      )}

      {(loose.length > 0 || folders.length > 0) && (
        <div className="folder-head" style={{ marginTop: 12 }}>
          <span className="grow">My Routines ({loose.length})</span>
        </div>
      )}
      {loose.map((r) => card(r))}

      {folders.map((f) => {
        const inside = routines.filter((r) => r.folderId === f.id);
        return (
          <div key={f.id}>
            <div className="folder-head">
              <button style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1 }} onClick={() => db.folders.update(f.id, { collapsed: !f.collapsed })}>
                <Icon name={f.collapsed ? 'right' : 'down'} size={18} />
                <span className="grow">
                  {f.name} ({inside.length})
                </span>
              </button>
              {isProgram(f) && (
                <button className="week-pill" onClick={() => pickWeek(f)} aria-label="Current week">
                  Week {currentWeek(f)} of {f.weeks}
                </button>
              )}
              <button className="nav-btn" onClick={() => folderMenu(f)} aria-label="Folder options">
                <Icon name="more" />
              </button>
            </div>
            {!f.collapsed && inside.map((r) => card(r, isProgram(f) ? f : undefined))}
            {!f.collapsed && inside.length === 0 && (
              <div className="muted" style={{ padding: '0 16px 10px', fontSize: 14 }}>
                Empty. Move a routine here from its ••• menu.
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
